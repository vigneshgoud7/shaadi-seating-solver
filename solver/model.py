from collections import Counter
from collections.abc import Collection

from ortools.sat.python import cp_model

if __package__:
    from . import config
    from .validation import table_distance
else:
    import config
    from validation import table_distance


def soft_edge_weight(edge: dict) -> int | float | None:
    """Return the same-table objective weight, or None for a hard feud."""
    kind = edge["type"]
    if kind != "feud":
        return config.SAME_TABLE_REWARDS[kind]
    if edge["severity"] >= config.HARD_FEUD_SEVERITY:
        return None
    return -config.SOFT_FEUD_WEIGHT * edge["severity"]


def _relationship_terms(
    model: cp_model.CpModel,
    edges: list[dict],
    x: dict[tuple[str, str], cp_model.IntVar],
    table_ids: Collection[str], family_scale: int, hint: dict | None,
) -> list[cp_model.LinearExpr]:
    terms = []
    for index, edge in enumerate(edges):
        a, b = edge["a"], edge["b"]
        weight = soft_edge_weight(edge)
        if weight is None:
            for table_id in table_ids:
                model.add_at_most_one(x[a, table_id], x[b, table_id])
            continue

        for table_id in table_ids:
            a_at_table, b_at_table = x[a, table_id], x[b, table_id]
            same_table = model.new_bool_var(f"same_table[{index},{table_id}]")
            model.add_bool_and([a_at_table, b_at_table]).only_enforce_if(same_table)
            model.add_bool_or([~a_at_table, ~b_at_table]).only_enforce_if(~same_table)
            if hint is not None:
                model.add_hint(same_table, int(hint[a] == hint[b] == table_id))
            terms.append(weight * (family_scale if edge["type"] == "family" else 1) * same_table)
    return terms


def build_model(
    wedding: dict, locked: dict[str, str], previous: dict[str, str],
    *, rules=None, profile="balanced", hint=None,
) -> tuple[cp_model.CpModel, dict[tuple[str, str], cp_model.IntVar], list[str]]:
    """Build the seating constraints and report obvious conflicts."""
    model = cp_model.CpModel()
    guests = {guest["id"]: guest for guest in wedding["guests"]}
    tables = {table["id"]: table for table in wedding["tables"] if table["available"]}
    rules = rules or {}
    family_scale, warmth_scale, move_penalty = config.PLAN_PROFILES[profile]
    x = {
        (guest_id, table_id): model.new_bool_var(f"seat[{guest_id},{table_id}]")
        for guest_id in guests
        for table_id in tables
    }

    for guest_id, guest in guests.items():
        model.add_exactly_one(x[guest_id, table_id] for table_id in tables)
        if guest["accessible"]:
            for table_id, table in tables.items():
                if not table["accessible"]:
                    model.add(x[guest_id, table_id] == 0)
        zone = rules.get("zones", {}).get(guest_id)
        if zone is not None:
            for table_id in tables:
                if rules.get("tableZones", {}).get(table_id) != zone:
                    model.add(x[guest_id, table_id] == 0)

    for table_id, table in tables.items():
        model.add(sum(x[guest_id, table_id] for guest_id in guests) <= table["capacity"])
        slots = rules.get("wheelchairSlots", {}).get(table_id)
        if slots is not None:
            accessible_load = sum(x[g, table_id] for g, guest in guests.items() if guest["accessible"])
            model.add(accessible_load <= slots)

    for pair in rules.get("together", []):
        for table_id in tables:
            model.add(x[pair["a"], table_id] == x[pair["b"], table_id])
    for pair in rules.get("distance", []):
        for first, table in tables.items():
            for second, other_table in tables.items():
                if table_distance(table, other_table) < pair["distance"]:
                    model.add_at_most_one(x[pair["a"], first], x[pair["b"], second])

    violations = []
    locked_seats = Counter()
    accessible_seats_reserved = 0
    for guest_id, table_id in locked.items():
        if guest_id not in guests:
            violations.append(f"Cannot lock unknown guest {guest_id}.")
        elif table_id not in tables:
            violations.append(f"Cannot lock {guest_id} at unavailable table {table_id}.")
        elif guests[guest_id]["accessible"] and not tables[table_id]["accessible"]:
            violations.append(
                f"Guest {guest_id} needs an accessible table, but is locked at {table_id}."
            )
        else:
            model.add(x[guest_id, table_id] == 1)
            locked_seats[table_id] += 1
            if tables[table_id]["accessible"] and not guests[guest_id]["accessible"]:
                accessible_seats_reserved += 1

    for table_id, count in locked_seats.items():
        capacity = tables[table_id]["capacity"]
        if count > capacity:
            violations.append(
                f"Table {table_id} has {count} locked guests and {capacity} seats."
            )

    capacity = sum(table["capacity"] for table in tables.values())
    if len(guests) > capacity:
        violations.append(
            f"There are {len(guests)} guests and only {capacity} available seats."
        )

    accessible_guests = sum(guest["accessible"] for guest in guests.values())
    accessible_capacity = sum(
        table["capacity"] for table in tables.values() if table["accessible"]
    )
    accessible_seats = max(0, accessible_capacity - accessible_seats_reserved)
    if accessible_guests > accessible_seats:
        violations.append(
            f"{accessible_guests} guests need accessible seating, but only "
            f"{accessible_seats} accessible seats are available after locks for other guests."
        )

    terms = _relationship_terms(model, wedding["edges"], x, tables.keys(), family_scale, hint)
    cold_guests = [
        guest_id for guest_id, guest in guests.items() if guest["coldSensitive"]
    ]
    warmth_rewards = {
        table_id: table["warmth"] * config.WARMTH_REWARD_PER_POINT * warmth_scale
        for table_id, table in tables.items()
    }
    terms.extend(
        reward * x[guest_id, table_id]
        for guest_id in cold_guests
        for table_id, reward in warmth_rewards.items()
    )

    moved = []
    for guest_id, table_id in previous.items():
        if guest_id not in guests:
            continue
        prior_seat = x.get((guest_id, table_id))
        if prior_seat is None:
            # A previously seated guest must move if their table is unavailable.
            moved.append(1)
        else:
            if hint is None:
                model.add_hint(prior_seat, 1)
            moved.append(1 - prior_seat)
    if hint is not None:
        for (guest_id, table_id), variable in x.items():
            model.add_hint(variable, int(hint[guest_id] == table_id))
    if profile == "stability":
        # One retained seat outweighs the complete range of possible quality gains.
        quality_bound = len(cold_guests) * config.MAX_WARMTH * config.WARMTH_REWARD_PER_POINT * warmth_scale
        quality_bound += sum(abs(soft_edge_weight(edge) or 0) for edge in wedding["edges"]) * family_scale
        move_penalty = max(move_penalty, quality_bound + 1)
    model.maximize(sum(terms) - move_penalty * sum(moved))

    return model, x, violations
