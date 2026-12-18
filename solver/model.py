from collections import Counter
from collections.abc import Collection

from ortools.sat.python import cp_model

if __package__:
    from . import config
else:
    import config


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
    table_ids: Collection[str],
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
            terms.append(weight * same_table)
    return terms


def build_model(
    wedding: dict, locked: dict[str, str], previous: dict[str, str]
) -> tuple[cp_model.CpModel, dict[tuple[str, str], cp_model.IntVar], list[str]]:
    """Build the seating constraints and report obvious conflicts."""
    model = cp_model.CpModel()
    guests = {guest["id"]: guest for guest in wedding["guests"]}
    tables = {table["id"]: table for table in wedding["tables"] if table["available"]}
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

    for table_id, table in tables.items():
        model.add(sum(x[guest_id, table_id] for guest_id in guests) <= table["capacity"])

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

    terms = _relationship_terms(model, wedding["edges"], x, tables.keys())
    cold_guests = [
        guest_id for guest_id, guest in guests.items() if guest["coldSensitive"]
    ]
    warmth_rewards = {
        table_id: table["warmth"] * config.WARMTH_REWARD_PER_POINT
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
            model.add_hint(prior_seat, 1)
            moved.append(1 - prior_seat)
    model.maximize(sum(terms) - config.MOVEMENT_PENALTY * sum(moved))

    return model, x, violations
