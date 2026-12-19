"""Fallback stub solver matching solver/api.py signatures in CONTRACT.md."""

from __future__ import annotations

from copy import deepcopy
from typing import Any

WARMTH_THRESHOLD = 50


def _table_score(
    guest: dict[str, Any],
    table: dict[str, Any],
    occupants: list[str],
    edges_by_guest: dict[str, list[tuple[str, str, int]]],
    guests_by_id: dict[str, dict[str, Any]],
    prev_table_id: str | None,
) -> tuple[int, int]:
    """Return a (hard_penalty_negated, preference_score) tuple for ranking tables."""
    hard_ok = 0
    if guest.get("accessible") and not table.get("accessible"):
        hard_ok -= 1000

    occ_set = set(occupants)
    feud_hits = 0
    affinity_score = 0

    for other_id, edge_type, severity in edges_by_guest.get(guest["id"], []):
        if other_id not in occ_set:
            continue
        if edge_type == "feud":
            feud_hits += severity
        elif edge_type in {"friend", "family"}:
            affinity_score += severity * 4

    if feud_hits:
        hard_ok -= 500 * feud_hits

    if guest.get("coldSensitive"):
        warmth = int(table.get("warmth", 0))
        if warmth < WARMTH_THRESHOLD:
            affinity_score -= 30
        else:
            affinity_score += warmth // 10

    for other_id in occupants:
        if guests_by_id.get(other_id, {}).get("family") == guest.get("family"):
            affinity_score += 2

    if prev_table_id == table["id"]:
        affinity_score += 5

    # Slightly prefer tables with more remaining headroom when otherwise tied.
    affinity_score += int(table.get("capacity", 0)) - len(occupants)
    return (hard_ok, affinity_score)


def _evaluate_plan(
    wedding: dict[str, Any],
    assignments: dict[str, str],
) -> tuple[int, str, list[str]]:
    """Compute peaceScore (0-100), status, and violations for an assignment map."""
    guests = wedding.get("guests", [])
    tables = wedding.get("tables", [])
    edges = wedding.get("edges", [])

    guests_by_id = {g["id"]: g for g in guests}
    tables_by_id = {t["id"]: t for t in tables}
    counts: dict[str, int] = {t["id"]: 0 for t in tables}

    violations: list[str] = []
    hard_violation = False
    penalty = 0

    for guest in guests:
        gid = guest["id"]
        tid = assignments.get(gid)
        if tid is None or tid not in tables_by_id:
            hard_violation = True
            violations.append(f"Guest {gid} is unassigned")
            penalty += 25
            continue

        table = tables_by_id[tid]
        counts[tid] += 1

        if not table.get("available", True):
            hard_violation = True
            violations.append(f"Guest {gid} assigned to unavailable table {tid}")
            penalty += 25

        if guest.get("accessible") and not table.get("accessible", False):
            hard_violation = True
            violations.append(
                f"Accessible guest {gid} assigned to non-accessible table {tid}"
            )
            penalty += 20

        if guest.get("coldSensitive") and int(table.get("warmth", 0)) < WARMTH_THRESHOLD:
            violations.append(
                f"Cold-sensitive guest {gid} assigned to cold table {tid} (warmth {table.get('warmth')})"
            )
            penalty += 10

    for tid, count in counts.items():
        cap = int(tables_by_id[tid].get("capacity", 0))
        if count > cap:
            hard_violation = True
            violations.append(f"Table {tid} exceeds capacity ({count}/{cap})")
            penalty += 20 * (count - cap)

    for edge in edges:
        a, b = edge["a"], edge["b"]
        if a not in assignments or b not in assignments:
            continue
        same_table = assignments[a] == assignments[b]
        etype = edge["type"]
        severity = int(edge.get("severity", 5))
        if etype == "feud" and same_table:
            hard_violation = True
            violations.append(
                f"Feud violation between {a} and {b} at table {assignments[a]}"
            )
            penalty += severity * 5
        elif etype in {"friend", "family"} and not same_table:
            penalty += severity

    peace_score = max(0, min(100, 100 - penalty))
    if hard_violation:
        status = "INFEASIBLE"
    elif violations:
        status = "FEASIBLE"
    else:
        status = "OPTIMAL"

    return peace_score, status, violations


def solve(
    wedding: dict[str, Any],
    locked: dict[str, str] | None = None,
    previous: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Solve seating plan greedily while respecting locked seats and contract schema."""
    guests: list[dict[str, Any]] = wedding.get("guests", [])
    tables: list[dict[str, Any]] = wedding.get("tables", [])
    edges: list[dict[str, Any]] = wedding.get("edges", [])

    guests_by_id = {g["id"]: g for g in guests}
    tables_by_id = {t["id"]: t for t in tables}
    available_tables = [t for t in tables if t.get("available", True) and int(t.get("capacity", 0)) > 0]

    edges_by_guest: dict[str, list[tuple[str, str, int]]] = {g["id"]: [] for g in guests}
    for edge in edges:
        a, b = edge["a"], edge["b"]
        etype = edge["type"]
        severity = int(edge.get("severity", 5))
        if a in edges_by_guest:
            edges_by_guest[a].append((b, etype, severity))
        if b in edges_by_guest:
            edges_by_guest[b].append((a, etype, severity))

    occupants: dict[str, list[str]] = {t["id"]: [] for t in tables}
    assignments: dict[str, str] = {}

    locked_map = locked or {}
    if isinstance(previous, dict) and "assignments" in previous:
        prev_assignments = previous.get("assignments", {})
        next_version = int(previous.get("version", 0)) + 1
    elif isinstance(previous, dict):
        prev_assignments = previous
        next_version = 1
    else:
        prev_assignments = {}
        next_version = 1

    # 1. Honor explicitly locked assignments first.
    for gid, tid in locked_map.items():
        if gid in guests_by_id and tid in tables_by_id:
            assignments[gid] = tid
            occupants[tid].append(gid)

    # 2. Keep previously seated guests at their previous table if still valid & open.
    for guest in guests:
        gid = guest["id"]
        if gid in assignments:
            continue
        prev_tid = prev_assignments.get(gid)
        if not prev_tid or prev_tid not in tables_by_id:
            continue
        table = tables_by_id[prev_tid]
        if not table.get("available", True):
            continue
        if len(occupants[prev_tid]) >= int(table.get("capacity", 0)):
            continue
        if guest.get("accessible") and not table.get("accessible", False):
            continue
        feud_conflict = any(
            other in occupants[prev_tid] and etype == "feud"
            for other, etype, _ in edges_by_guest.get(gid, [])
        )
        if not feud_conflict:
            assignments[gid] = prev_tid
            occupants[prev_tid].append(gid)

    # 3. Assign remaining guests, prioritizing constrained guests first.
    remaining = [g for g in guests if g["id"] not in assignments]
    remaining.sort(
        key=lambda g: (
            0 if g.get("accessible") else 1,
            0 if g.get("coldSensitive") else 1,
            -len(edges_by_guest.get(g["id"], [])),
        )
    )

    for guest in remaining:
        gid = guest["id"]
        candidate_tables = [
            t for t in available_tables if len(occupants[t["id"]]) < int(t.get("capacity", 0))
        ]
        if not candidate_tables:
            continue
        best_table = max(
            candidate_tables,
            key=lambda t: _table_score(
                guest,
                t,
                occupants[t["id"]],
                edges_by_guest,
                guests_by_id,
                prev_assignments.get(gid),
            ),
        )
        assignments[gid] = best_table["id"]
        occupants[best_table["id"]].append(gid)

    peace_score, status, violations = _evaluate_plan(wedding, assignments)

    return {
        "version": next_version,
        "assignments": assignments,
        "peaceScore": peace_score,
        "status": status,
        "violations": violations,
    }


def _next_guest_id(existing_ids: set[str], index: int) -> str:
    """Return a unique guest ID like g13, g14, ..."""
    candidate_num = len(existing_ids) + index + 1
    while f"g{candidate_num}" in existing_ids:
        candidate_num += 1
    return f"g{candidate_num}"


def apply_chaos(
    wedding: dict[str, Any],
    plan: dict[str, Any],
    event: dict[str, Any],
) -> dict[str, Any]:
    """Apply a chaos event to the wedding, re-solve, and return {wedding, plan, diff}."""
    updated_wedding = deepcopy(wedding)
    event_type = event.get("type")
    params = event.get("params")
    if params is None:
        params = {}
    if not isinstance(params, dict):
        raise ValueError("event.params must be an object")

    old_assignments: dict[str, str] = plan.get("assignments", {})
    locked: dict[str, str] | None = None

    if event_type == "baraat_early":
        count = int(params["count"])
        if count < 0:
            raise ValueError("baraat_early count must be non-negative")
        locked = {
            g["id"]: old_assignments[g["id"]]
            for g in updated_wedding.get("guests", [])[:count]
            if g["id"] in old_assignments
        }
    elif event_type == "heater_dies":
        table_ids = set(params.get("tableIds", []))
        if not table_ids:
            raise ValueError("heater_dies requires non-empty tableIds")
        for table in updated_wedding.get("tables", []):
            if table["id"] in table_ids:
                table["warmth"] = max(0, int(table.get("warmth", 0)) - 50)
    elif event_type == "extra_guests":
        count = int(params["count"])
        family = str(params["family"])
        if count < 0:
            raise ValueError("extra_guests count must be non-negative")
        guests = updated_wedding.setdefault("guests", [])
        edges = updated_wedding.setdefault("edges", [])
        existing_ids = {g["id"] for g in guests}
        same_family_ids = [g["id"] for g in guests if g.get("family") == family]

        for i in range(count):
            new_id = _next_guest_id(existing_ids, i)
            existing_ids.add(new_id)
            guests.append(
                {
                    "id": new_id,
                    "name": f"{family} Guest {i + 1}",
                    "family": family,
                    "accessible": False,
                    "coldSensitive": False,
                }
            )
            for peer_id in same_family_ids:
                edges.append(
                    {
                        "a": peer_id,
                        "b": new_id,
                        "type": "family",
                        "severity": 7,
                    }
                )
            same_family_ids.append(new_id)
    elif event_type == "table_collapse":
        table_id = params.get("tableId")
        if not table_id:
            raise ValueError("table_collapse requires tableId")
        matched = False
        for table in updated_wedding.get("tables", []):
            if table["id"] == table_id:
                table["available"] = False
                matched = True
        if not matched:
            raise ValueError(f"Unknown tableId: {table_id}")
    else:
        raise ValueError(f"Unsupported event type: {event_type}")

    new_plan = solve(updated_wedding, locked=locked, previous=plan)
    new_assignments = new_plan.get("assignments", {})

    moved = []
    kept_count = 0
    for gid, old_tid in old_assignments.items():
        new_tid = new_assignments.get(gid)
        if new_tid is None:
            continue
        if new_tid != old_tid:
            moved.append({"guestId": gid, "from": old_tid, "to": new_tid})
        else:
            kept_count += 1

    added_count = len(updated_wedding.get("guests", [])) - len(wedding.get("guests", []))

    diff = {
        "moved": moved,
        "keptCount": kept_count,
        "addedCount": added_count,
        "peaceBefore": plan.get("peaceScore", 0),
        "peaceAfter": new_plan.get("peaceScore", 0),
    }

    return {
        "wedding": updated_wedding,
        "plan": new_plan,
        "diff": diff,
    }
