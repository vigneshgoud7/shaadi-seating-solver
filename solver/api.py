from copy import deepcopy

from ortools.sat.python import cp_model

if __package__:
    from . import config
    from .model import build_model, soft_edge_weight
    from .repair import recovery_hint
    from .validation import check_rule_conflicts, validate_assignments
else:
    import config
    from model import build_model, soft_edge_weight
    from repair import recovery_hint
    from validation import check_rule_conflicts, validate_assignments


def _score_plan(
    wedding: dict, assignments: dict[str, str]
) -> tuple[int | float, list[str]]:
    """Return peaceScore = 100 * (1 - penalty / max_penalty), clamped to 0–100.

    Penalty sums costs for broken soft constraints. For this wedding, the
    worst-case budget sums each soft constraint's maximum cost independently:
    shared feuds, separated friends or family, and zero warmth for cold-sensitive
    guests. Cold-sensitive guests incur a weighted cost per warmth point below
    100. A zero budget yields 100.
    """
    guests = {guest["id"]: guest for guest in wedding["guests"]}
    tables = {table["id"]: table for table in wedding["tables"]}
    penalty = 0
    max_penalty = 0
    violations = []

    for edge in wedding["edges"]:
        weight = soft_edge_weight(edge)
        if weight is None:
            continue
        cost = abs(weight)
        max_penalty += cost
        a, b = edge["a"], edge["b"]
        table_a, table_b = assignments[a], assignments[b]
        kind = edge["type"]
        shared_table = table_a == table_b
        violated = shared_table if kind == "feud" else not shared_table
        if not violated:
            continue

        penalty += cost
        name_a, name_b = guests[a]["name"], guests[b]["name"]
        if kind == "feud":
            violations.append(
                f"Feud {name_a} vs {name_b} (severity {edge['severity']:g}) share table {table_a}"
            )
        else:
            violations.append(
                f"{name_a} and {name_b} sit apart at tables {table_a} and {table_b} ({kind})"
            )

    for guest_id, guest in guests.items():
        if not guest["coldSensitive"]:
            continue
        max_penalty += config.MAX_WARMTH * config.WARMTH_REWARD_PER_POINT
        table_id = assignments[guest_id]
        warmth = tables[table_id]["warmth"]
        if warmth < config.MAX_WARMTH:
            penalty += (config.MAX_WARMTH - warmth) * config.WARMTH_REWARD_PER_POINT
            violations.append(
                f"Cold-sensitive {guest['name']} has warmth "
                f"{warmth:g}/{config.MAX_WARMTH} at {table_id}"
            )

    score = 100 * (1 - penalty / max_penalty) if max_penalty else 100
    return max(0, min(100, score)), violations


def solve(
    wedding: dict, locked: dict | None = None, previous: dict | None = None
) -> dict:
    """Find a seating plan and penalize changes to any previous assignments."""
    plan, _ = solve_studio(wedding, locked, previous)
    return plan


def plan_from_assignments(wedding, assignments, *, status="FEASIBLE", version=1):
    score, violations = _score_plan(wedding, assignments)
    return {"version": version, "assignments": assignments, "peaceScore": score,
            "status": status, "violations": violations}


def solve_studio(wedding, locked=None, previous=None, *, rules=None, profile="balanced", seconds=10):
    """Solve the contract model with optional studio rules and separate diagnostics."""
    locked, previous, rules = locked or {}, previous or {}, rules or {}
    # Preserve callers that pass a complete Plan instead of its assignment map.
    if isinstance(previous.get("assignments"), dict):
        previous = previous["assignments"]
    hint = recovery_hint(wedding, locked, previous, rules)
    model, x, violations = build_model(
        wedding, locked, previous, rules=rules, profile=profile, hint=hint
    )
    violations.extend(check_rule_conflicts(wedding, locked, rules))
    plan = {
        "version": 1,
        "assignments": {},
        "peaceScore": 0,
        "status": "INFEASIBLE",
        "violations": violations,
    }
    details = {"outcome": "INFEASIBLE", "objective": None, "bestBound": None,
               "feasibleHint": hint is not None, "recoveryHint": bool(previous) and hint is not None}
    if violations:
        return plan, details

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = seconds
    solver.parameters.num_workers = 4
    status = solver.solve(model)

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        assignments = {
            guest_id: table_id
            for (guest_id, table_id), seat in x.items()
            if solver.boolean_value(seat)
        }
        if validate_assignments(wedding, assignments, locked, rules):
            raise RuntimeError("Generated plan failed independent constraint checks.")
        plan = plan_from_assignments(wedding, assignments, status=solver.status_name(status))
        details.update(outcome=plan["status"], objective=solver.objective_value,
                       bestBound=solver.best_objective_bound)
    elif status == cp_model.INFEASIBLE:
        violations.append(
            "No seating plan satisfies the hard seating and venue rules."
            if any(rules.values()) else
            "No seating plan satisfies capacity, accessibility, seat locks, and hard feuds."
        )
    elif status == cp_model.MODEL_INVALID:
        details["outcome"] = "MODEL_INVALID"
        violations.append(f"CP-SAT rejected the seating model: {model.validate()}")
    else:
        # The contract has no separate status for a search that times out.
        details["outcome"] = "TIME_LIMIT"
        if hint is not None:
            plan = plan_from_assignments(wedding, hint)
        else:
            violations.append(f"No seating plan found before the {seconds:g}-second solve limit.")
    return plan, details


def explain(wedding: dict, plan: dict, guestId: str) -> list[str]:
    """Describe a guest's recorded seating. Return [] without a known assignment."""
    guests = {guest["id"]: guest for guest in wedding["guests"]}
    tables = {table["id"]: table for table in wedding["tables"]}
    assignments = plan["assignments"]
    guest = guests.get(guestId)
    table_id = assignments.get(guestId)
    table = tables.get(table_id)
    if guest is None or table is None:
        return []

    tablemates = {
        other_id
        for other_id, seat in assignments.items()
        if seat == table_id and other_id != guestId and other_id in guests
    }
    family = {
        other_id
        for other_id in tablemates
        if guest["family"] and guests[other_id]["family"] == guest["family"]
    }
    friends = set()
    separated_feuds = set()
    for edge in wedding["edges"]:
        if guestId not in (edge["a"], edge["b"]):
            continue
        other_id = edge["b"] if guestId == edge["a"] else edge["a"]
        kind = edge["type"]
        if other_id in tablemates:
            if kind == "family":
                family.add(other_id)
            elif kind == "friend":
                friends.add(other_id)
        elif kind == "feud" and other_id in guests:
            other_table = assignments.get(other_id)
            if other_table in tables and other_table != table_id:
                separated_feuds.add(other_id)

    reasons = []
    if guest["accessible"] and table["accessible"]:
        reasons.append("Accessible table for a guest who needs accessible seating")
    if family:
        member = "member" if len(family) == 1 else "members"
        reasons.append(f"Seated with {len(family)} family {member}")
    if guest["coldSensitive"]:
        reasons.append(f"Table warmth is {table['warmth']:g}/100 for a cold-sensitive guest")
    if separated_feuds:
        noun = "guest" if len(separated_feuds) == 1 else "guests"
        reasons.append(f"Seated apart from {len(separated_feuds)} {noun} with a recorded feud")
    if friends:
        noun = "friend" if len(friends) == 1 else "friends"
        reasons.append(f"Seated with {len(friends)} {noun}")

    # Sparse records still support facts about capacity and availability.
    if len(reasons) < 2:
        reasons.append(
            f"{len(tablemates) + 1} of {table['capacity']} seats are assigned at {table_id}"
        )
    if len(reasons) < 2:
        availability = "available" if table["available"] else "unavailable"
        reasons.append(f"The assigned table is marked {availability}")
    return reasons[:4]


def _add_guests(wedding: dict, count: int, family: str) -> None:
    guests = wedding["guests"]
    used_ids = {guest["id"] for guest in guests}
    # Connect each new guest to the family members present before this event.
    existing_relatives = [guest["id"] for guest in guests if guest["family"] == family]
    number = len(guests) + 1

    for _ in range(count):
        while f"guest-{number}" in used_ids:
            number += 1
        guest_id = f"guest-{number}"
        # The event supplies no accessibility or temperature preferences.
        guests.append(
            {
                "id": guest_id,
                "name": f"Guest {number}",
                "family": family,
                "accessible": False,
                "coldSensitive": False,
            }
        )
        # Use the minimum severity when the event does not specify a weight.
        wedding["edges"].extend(
            {"a": relative, "b": guest_id, "type": "family", "severity": 1}
            for relative in existing_relatives
        )
        number += 1


def prepare_chaos(wedding, plan, event):
    """Apply a contract event and return the seats it locks."""
    updated_wedding = deepcopy(wedding)
    previous = plan["assignments"]
    params = event["params"]
    locked = {}

    match event["type"]:
        case "baraat_early":
            # Use wedding order and lock only guests in the prefix who have a seat.
            first_guests = wedding["guests"][: max(0, params["count"])]
            locked = {
                guest["id"]: previous[guest["id"]]
                for guest in first_guests
                if guest["id"] in previous
            }
        case "heater_dies":
            affected_tables = set(params["tableIds"])
            for table in updated_wedding["tables"]:
                if table["id"] in affected_tables:
                    table["warmth"] = max(0, table["warmth"] - 50)
        case "extra_guests":
            _add_guests(updated_wedding, params["count"], params["family"])
        case "table_collapse":
            matched = False
            for table in updated_wedding["tables"]:
                if table["id"] == params["tableId"]:
                    table["available"] = False
                    matched = True
            if not matched:
                raise ValueError(f"Unknown tableId: {params['tableId']}")
        case _:
            raise ValueError(f"Unknown event type: {event['type']}")

    return updated_wedding, locked


def plan_diff(plan, recovered, added_count=0):
    assignments = recovered["assignments"]
    moved = []
    kept_count = 0
    for guest_id, old_table in plan["assignments"].items():
        new_table = assignments.get(guest_id)
        # A move has two table IDs. The plan reports any guests left unseated.
        if new_table is None:
            continue
        if old_table == new_table:
            kept_count += 1
        else:
            moved.append({"guestId": guest_id, "from": old_table, "to": new_table})

    return {
        "moved": moved,
        "keptCount": kept_count,
        # Count guests added to the wedding, including any who could not be seated.
        "addedCount": added_count,
        "peaceBefore": plan["peaceScore"],
        "peaceAfter": recovered["peaceScore"],
    }


def apply_chaos(wedding: dict, plan: dict, event: dict) -> dict:
    """Apply an event and recover seating with a penalty for each seat change."""
    updated_wedding, locked = prepare_chaos(wedding, plan, event)
    recovered = solve(updated_wedding, locked=locked, previous=plan["assignments"])
    recovered["version"] = plan["version"] + 1
    diff = plan_diff(plan, recovered, len(updated_wedding["guests"]) - len(wedding["guests"]))
    return {"wedding": updated_wedding, "plan": recovered, "diff": diff}
