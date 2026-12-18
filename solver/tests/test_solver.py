import json
from collections import Counter
from pathlib import Path
from time import perf_counter

import pytest

from solver.api import apply_chaos, solve


DEMO_PATH = Path(__file__).resolve().parents[2] / "data" / "demo_wedding.json"


def _guest(index, *, accessible=False, cold_sensitive=False):
    return {
        "id": f"g{index}",
        "name": f"Guest {index}",
        "family": f"Family {index // 4}",
        "accessible": accessible,
        "coldSensitive": cold_sensitive,
    }


def _table(index, capacity, *, accessible=False, available=True, warmth=100):
    return {
        "id": f"t{index}",
        "capacity": capacity,
        "warmth": warmth,
        "accessible": accessible,
        "available": available,
        "x": index % 6,
        "y": index // 6,
    }


def _synthetic_demo():
    # Keep the scale tests runnable in checkouts without the data team's demo.
    relationships = [(1, "feud", 8), (2, "feud", 6), (3, "family", 5), (4, "friend", 5)]
    edges = [
        {"a": f"g{start}", "b": f"g{start + offset}", "type": kind, "severity": severity}
        for start in range(0, 400, 20)
        for offset, kind, severity in relationships
    ]
    return {
        "weddingId": "solver-test-demo",
        "guests": [
            _guest(i, accessible=i % 10 == 0, cold_sensitive=i % 11 == 0)
            for i in range(400)
        ],
        "tables": [
            _table(
                i, 12, accessible=i % 4 == 0, available=i != 35, warmth=50 + 5 * (i % 11)
            )
            for i in range(36)
        ],
        "edges": edges,
    }


@pytest.fixture(scope="module")
def demo_solution():
    if DEMO_PATH.is_file():
        wedding = json.loads(DEMO_PATH.read_text(encoding="utf-8"))
    else:
        wedding = _synthetic_demo()
    assert len(wedding["guests"]) == 400

    start = perf_counter()
    plan = solve(wedding)
    return wedding, plan, perf_counter() - start


def _assert_hard_constraints(wedding, plan):
    assert plan["status"] in {"FEASIBLE", "OPTIMAL"}, plan["violations"]
    assignments = plan["assignments"]
    tables = {table["id"]: table for table in wedding["tables"]}
    assert assignments.keys() == {guest["id"] for guest in wedding["guests"]}
    for guest in wedding["guests"]:
        table = tables[assignments[guest["id"]]]
        assert table["available"], (guest["id"], table["id"])
        if guest["accessible"]:
            assert table["accessible"], (guest["id"], table["id"])
    for table_id, occupancy in Counter(assignments.values()).items():
        assert occupancy <= tables[table_id]["capacity"], table_id
    for edge in wedding["edges"]:
        if edge["type"] == "feud" and edge["severity"] >= 8:
            assert assignments[edge["a"]] != assignments[edge["b"]], edge


def test_hard_constraints_on_400_guests(demo_solution):
    wedding, plan, _ = demo_solution
    _assert_hard_constraints(wedding, plan)


@pytest.mark.parametrize("accessible_capacity", [1, 2])
def test_table_collapse_moves_only_guests_who_need_to_move(accessible_capacity):
    wedding = {
        "weddingId": "collapse",
        "guests": [_guest(0, accessible=True), _guest(1), _guest(2), _guest(3)],
        "tables": [
            _table(0, 1, accessible=True),
            _table(1, accessible_capacity, accessible=True),
            _table(2, 3),
        ],
        "edges": [],
    }
    previous = solve(wedding, locked={"g0": "t0", "g1": "t1", "g2": "t2", "g3": "t2"})
    _assert_hard_constraints(wedding, previous)
    result = apply_chaos(
        wedding, previous, {"type": "table_collapse", "params": {"tableId": "t0"}}
    )
    _assert_hard_constraints(result["wedding"], result["plan"])
    assert result["wedding"]["tables"][0]["available"] is False

    expected_moves = [{"guestId": "g0", "from": "t0", "to": "t1"}]
    if accessible_capacity == 1:
        # The only surviving accessible seat forces its regular guest to relocate.
        expected_moves.append({"guestId": "g1", "from": "t1", "to": "t2"})
    assert sorted(result["diff"]["moved"], key=lambda move: move["guestId"]) == expected_moves
    assert result["diff"]["keptCount"] == 4 - len(expected_moves)
    assert result["diff"]["addedCount"] == 0


def test_locked_guests_keep_their_seats():
    wedding = {
        "weddingId": "locks",
        "guests": [_guest(0, cold_sensitive=True), _guest(1)],
        "tables": [_table(0, 1, warmth=0), _table(1, 2)],
        "edges": [{"a": "g0", "b": "g1", "type": "friend", "severity": 5}],
    }
    warmer_plan = solve(wedding)
    assert warmer_plan["assignments"]["g0"] == "t1"
    previous = solve(wedding, locked={"g0": "t0"}, previous=warmer_plan["assignments"])
    assert previous["assignments"]["g0"] == "t0"
    _assert_hard_constraints(wedding, previous)

    result = apply_chaos(
        wedding, previous, {"type": "baraat_early", "params": {"count": 1}}
    )
    _assert_hard_constraints(result["wedding"], result["plan"])
    assert result["plan"]["assignments"]["g0"] == previous["assignments"]["g0"]
    assert result["diff"]["moved"] == []


def test_accessible_seat_shortage_is_infeasible():
    wedding = {
        "weddingId": "accessibility-shortage",
        "guests": [_guest(i, accessible=True) for i in range(3)],
        "tables": [_table(0, 2, accessible=True), _table(1, 3)],
        "edges": [],
    }
    plan = solve(wedding)
    assert plan["status"] == "INFEASIBLE"
    assert plan["assignments"] == {}
    assert any(
        "3 guests need accessible seating" in message and "2 accessible seats" in message
        for message in plan["violations"]
    ), plan["violations"]


def test_400_guest_solve_finishes_under_15_seconds(demo_solution):
    _, plan, elapsed = demo_solution
    assert plan["status"] in {"FEASIBLE", "OPTIMAL"}, plan["violations"]
    assert elapsed < 15, f"400-guest solve took {elapsed:.2f}s"
