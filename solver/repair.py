"""Try to build a legal starting plan before running CP-SAT."""

from collections import defaultdict

if __package__:
    from .config import HARD_FEUD_SEVERITY
    from .validation import validate_assignments
else:
    from config import HARD_FEUD_SEVERITY
    from validation import validate_assignments


def recovery_hint(wedding, locked, previous, rules):
    guests = {guest["id"]: guest for guest in wedding["guests"]}
    tables = {table["id"]: table for table in wedding["tables"] if table["available"]}
    foes = defaultdict(set)
    for edge in wedding["edges"]:
        if edge["type"] == "feud" and edge["severity"] >= HARD_FEUD_SEVERITY:
            foes[edge["a"]].add(edge["b"])
            foes[edge["b"]].add(edge["a"])
    occupants = {table_id: set() for table_id in tables}
    assignments = {}

    def fits(guest_id, table_id):
        table = tables[table_id]
        accessible = guests[guest_id]["accessible"]
        zone = rules.get("zones", {}).get(guest_id)
        bays = rules.get("wheelchairSlots", {}).get(table_id, table["capacity"])
        occupied_bays = sum(guests[other]["accessible"] for other in occupants[table_id])
        return (
            len(occupants[table_id]) < table["capacity"]
            and (not accessible or (table["accessible"] and occupied_bays < bays))
            and (zone is None or rules.get("tableZones", {}).get(table_id) == zone)
            and not foes[guest_id].intersection(occupants[table_id])
        )

    def place(guest_id, table_id):
        assignments[guest_id] = table_id
        occupants[table_id].add(guest_id)

    for guest_id, table_id in locked.items():
        if guest_id not in guests or table_id not in tables or not fits(guest_id, table_id):
            return None
        place(guest_id, table_id)

    order = sorted(guests, key=lambda gid: (not guests[gid]["accessible"], -len(foes[gid])))
    for guest_id in order:
        table_id = previous.get(guest_id)
        if guest_id not in assignments and table_id in tables and fits(guest_id, table_id):
            place(guest_id, table_id)

    checks_left = 3000

    def room_for(guest_id, candidates, depth):
        """Look for a vacancy, then try freeing one along a bounded chain."""
        nonlocal checks_left
        direct = next((tid for tid in candidates if fits(guest_id, tid)), None)
        if direct is not None:
            return [(guest_id, direct)]
        if depth == 0:
            return None
        for table_id in candidates:
            if guests[guest_id]["accessible"] and not tables[table_id]["accessible"]:
                continue
            for other in sorted(occupants[table_id] - locked.keys()):
                checks_left -= 1
                if checks_left < 0:
                    return None
                occupants[table_id].remove(other)
                try:
                    if fits(guest_id, table_id):
                        elsewhere = [tid for tid in candidates if tid != table_id]
                        chain = room_for(other, elsewhere, depth - 1)
                        if chain is not None:
                            return [(guest_id, table_id), *chain]
                finally:
                    occupants[table_id].add(other)
        return None

    for guest_id in order:
        if guest_id in assignments:
            continue
        # Keep spare accessible seats for guests who need them and prefer warmth when relevant.
        candidates = sorted(tables, key=lambda tid: (
            tables[tid]["accessible"] and not guests[guest_id]["accessible"],
            -tables[tid]["warmth"] if guests[guest_id]["coldSensitive"] else 0,
        ))
        chain = room_for(guest_id, candidates, depth=2)
        if chain is None:
            return None
        for other, destination in reversed(chain):
            if other in assignments:
                occupants[assignments[other]].remove(other)
            place(other, destination)

    # Use CP-SAT directly if a greedy placement splits a group or misses a distance rule.
    return assignments if not validate_assignments(wedding, assignments, locked, rules) else None
