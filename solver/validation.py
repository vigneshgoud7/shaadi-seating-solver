"""Independent hard-constraint checks for generated plans and manual edits."""

from collections import defaultdict
from math import hypot

if __package__:
    from .config import HARD_FEUD_SEVERITY
else:
    from config import HARD_FEUD_SEVERITY


def table_distance(first: dict, second: dict) -> float:
    return hypot(first["x"] - second["x"], first["y"] - second["y"])


def together_group(guest_id, pairs):
    """Find the transitive set of guests that must move together."""
    adjacent = defaultdict(set)
    for pair in pairs:
        adjacent[pair["a"]].add(pair["b"])
        adjacent[pair["b"]].add(pair["a"])
    seen, pending = {guest_id}, [guest_id]
    while pending:
        new = adjacent[pending.pop()] - seen
        seen.update(new)
        pending.extend(new)
    return seen


def check_rule_conflicts(wedding, locked, rules):
    pairs = rules.get("together", [])
    if not pairs:
        return []
    names = {guest["id"]: guest["name"] for guest in wedding["guests"]}
    visited, messages = set(), []
    separated = [(e["a"], e["b"]) for e in wedding["edges"]
                 if e["type"] == "feud" and e["severity"] >= HARD_FEUD_SEVERITY]
    separated.extend((pair["a"], pair["b"]) for pair in rules.get("distance", []))
    for pair in pairs:
        if pair["a"] in visited:
            continue
        group = together_group(pair["a"], pairs)
        visited.update(group)
        for a, b in separated:
            if a in group and b in group:
                messages.append(f"{names[a]} and {names[b]} must sit together and apart.")
        pins = {locked[guest] for guest in group if guest in locked}
        if len(pins) > 1:
            table_names = ", ".join(sorted(pins))
            messages.append(f"A group that must sit together is locked at different tables: {table_names}.")
        capacity = max((table["capacity"] for table in wedding["tables"] if table["available"]), default=0)
        if len(group) > capacity:
            messages.append(f"A group of {len(group)} must sit together, but the largest table has {capacity} seats.")
    return messages


def validate_assignments(wedding, assignments, locked=None, rules=None):
    """Return structured conflicts without consulting the optimization model."""
    rules = rules or {}
    guests = {guest["id"]: guest for guest in wedding["guests"]}
    tables = {table["id"]: table for table in wedding["tables"]}
    occupants = defaultdict(list)
    issues = []

    def report(code, message, guest_ids=()):
        issues.append({"code": code, "message": message, "guestIds": list(guest_ids)})

    for guest_id, guest in guests.items():
        table_id = assignments.get(guest_id)
        table = tables.get(table_id)
        name = guest["name"]
        if table is None or not table["available"]:
            report("UNAVAILABLE_SEAT", f"{name} needs an assignment to an available table.", [guest_id])
            continue
        occupants[table_id].append(guest_id)
        if guest["accessible"] and not table["accessible"]:
            report("ACCESSIBILITY", f"{name} needs accessible seating at {table_id}.", [guest_id])
        zone = rules.get("zones", {}).get(guest_id)
        if zone is not None and rules.get("tableZones", {}).get(table_id) != zone:
            report("ZONE", f"{name} must sit in the {zone} zone.", [guest_id])

    for guest_id in assignments.keys() - guests.keys():
        report("UNKNOWN_GUEST", f"Unknown guest {guest_id}.", [guest_id])
    for guest_id, table_id in (locked or {}).items():
        if assignments.get(guest_id) != table_id:
            name = guests.get(guest_id, {}).get("name", guest_id)
            report("LOCK", f"{name} is locked at {table_id}.", [guest_id])
    for table_id, guest_ids in occupants.items():
        capacity = tables[table_id]["capacity"]
        if len(guest_ids) > capacity:
            report("CAPACITY", f"{table_id} has {len(guest_ids)} guests for {capacity} seats.", guest_ids)
        slots = rules.get("wheelchairSlots", {}).get(table_id)
        if slots is not None and sum(guests[g]["accessible"] for g in guest_ids) > slots:
            report("ACCESSIBLE_CAPACITY", f"{table_id} has only {slots} wheelchair spaces.", guest_ids)

    def pair_check(pair, code, description, violates):
        a, b = pair["a"], pair["b"]
        first, second = assignments.get(a), assignments.get(b)
        if first in tables and second in tables and violates(first, second):
            report(code, f"{guests[a]['name']} and {guests[b]['name']} {description}.", [a, b])

    for edge in wedding["edges"]:
        if edge["type"] == "feud" and edge["severity"] >= HARD_FEUD_SEVERITY:
            pair_check(edge, "HARD_FEUD", "must sit at different tables", lambda a, b: a == b)
    for pair in rules.get("together", []):
        pair_check(pair, "MUST_TOGETHER", "must share a table", lambda a, b: a != b)
    for pair in rules.get("distance", []):
        distance = pair["distance"]
        pair_check(
            pair, "DISTANCE", f"must sit at least {distance:g} layout units apart",
            lambda a, b: table_distance(tables[a], tables[b]) < distance,
        )
    return issues
