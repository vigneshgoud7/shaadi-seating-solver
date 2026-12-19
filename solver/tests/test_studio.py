import json
from pathlib import Path
from time import monotonic, sleep
from uuid import uuid4

import pytest
from ortools.sat.python import cp_model

from backend.handler import lambda_handler
from solver.api import solve_studio
from solver.repair import recovery_hint
from solver.validation import validate_assignments
from solver.venue import venue_wedding


EXAMPLES = Path(__file__).resolve().parents[2] / "contract" / "examples"


@pytest.fixture
def sample(monkeypatch):
    monkeypatch.setenv("AWS_SAM_LOCAL", "true")
    monkeypatch.delenv("STUDIO_STATE_MACHINE_ARN", raising=False)
    monkeypatch.delenv("DYNAMODB_ENDPOINT_URL", raising=False)
    wedding = json.loads((EXAMPLES / "wedding.json").read_text(encoding="utf-8"))
    wedding["weddingId"] = f"test-{uuid4().hex}"
    plan = json.loads((EXAMPLES / "plan.json").read_text(encoding="utf-8"))
    return wedding, plan


def request(payload, path="/studio"):
    response = lambda_handler({"httpMethod": "POST", "path": path, "body": json.dumps(payload)}, None)
    return response["statusCode"], json.loads(response["body"])


def finish(**payload):
    status, result = request({"action": "start", **payload})
    assert status == 202, result
    deadline = monotonic() + 15
    while monotonic() < deadline:
        status, job = request({"action": "status", "jobId": result["jobId"]})
        assert status == 200 and job["status"] != "failed", job
        if job["status"] == "done":
            return job
        sleep(0.02)
    pytest.fail("Background run did not finish.")


def test_manual_move_checks_constraints_and_explains(sample):
    wedding, plan = sample
    common = {"wedding": wedding, "plan": plan, "guestId": "g1"}
    status, check = request({"action": "inspect", **common, "tableId": "t3"})
    assert status == 200
    assert any(issue["code"] == "ACCESSIBILITY" for issue in check["issues"])
    assert 2 <= len(check["reasons"]) <= 4
    invalid = {**plan, "assignments": {**plan["assignments"], "g1": "t3"}}
    assert request({"action": "save", "wedding": wedding, "plan": invalid})[1]["issues"]
    rules = {"together": [{"a": "g5", "b": "g6"}]}
    status, check = request({"action": "inspect", "wedding": wedding, "plan": plan,
                             "guestId": "g5", "tableId": "t2", "rules": rules})
    assert status == 200 and not check["issues"]


def test_published_plan_survives_other_runs_and_is_used_for_recovery(sample):
    wedding, plan = sample
    status, published = request({"action": "publish", "wedding": wedding, "plan": plan})
    assert status == 200
    baseline = published["baseline"]
    job = finish(wedding=wedding, plan=plan, usePublished=True,
                 event={"type": "table_collapse", "params": {"tableId": "t3"}})
    result = job["result"]
    assert result["plan"]["version"] > baseline["plan"]["version"]
    assert len(result["publishedDiff"]["moved"]) == 4
    assert result["publishedDiff"]["keptCount"] == 8
    assert all(step["durationMs"] >= 0 for step in job["trace"])
    assert request({"action": "baseline", "weddingId": wedding["weddingId"]})[1]["baseline"] == baseline
    history = lambda_handler({"httpMethod": "GET", "path": f"/plans/{wedding['weddingId']}"}, None)
    assert all(p["version"] > 0 for p in json.loads(history["body"]))


def test_alternatives_are_valid_and_save_as_a_contract_plan(sample):
    wedding, plan = sample
    job = finish(wedding=wedding, plan=plan, compare=True)
    options = job["result"]["options"]
    assert [item["profile"] for item in options] == ["balanced", "family", "comfort", "stability"]
    for item in options:
        assert item["metrics"]["seated"] == len(wedding["guests"])
        assert not validate_assignments(wedding, item["plan"]["assignments"])
    _, saved = request({"action": "save", "wedding": wedding, "plan": options[0]["plan"]})
    assert saved["issues"] == [] and saved["plan"].keys() == plan.keys()


def test_venue_rules_and_distance_are_enforced(sample):
    wedding, _ = sample
    rules = {
        "together": [{"a": "g1", "b": "g2"}],
        "distance": [{"a": "g3", "b": "g4", "distance": 100}],
        "zones": {"g1": "Quiet"},
        "tableZones": {"t1": "Quiet"},
        "wheelchairSlots": {"t1": 1},
    }
    plan, _ = solve_studio(wedding, rules=rules)
    assert plan["status"] in {"OPTIMAL", "FEASIBLE"}
    assert plan["assignments"]["g1"] == plan["assignments"]["g2"] == "t1"
    assert plan["assignments"]["g11"] != "t1"
    assert not validate_assignments(wedding, plan["assignments"], rules=rules)
    rules["distance"].append({"a": "g1", "b": "g2", "distance": 100})
    plan, _ = solve_studio(wedding, rules=rules)
    assert plan["status"] == "INFEASIBLE"
    assert any("Dadi Indira Kapoor and Rohan Kapoor must sit together and apart" in v for v in plan["violations"])


def test_repair_hint_is_safe_to_return_on_timeout(sample, monkeypatch):
    wedding, prior = sample
    wedding["tables"][2]["available"] = False
    hint = recovery_hint(wedding, {"g1": "t1"}, prior["assignments"], {})
    assert hint and not validate_assignments(wedding, hint, {"g1": "t1"})
    monkeypatch.setattr(cp_model.CpSolver, "solve", lambda *_: cp_model.UNKNOWN)
    plan, diagnostics = solve_studio(wedding, {"g1": "t1"}, prior)
    assert plan["status"] == "FEASIBLE" and plan["assignments"] == hint
    assert diagnostics["outcome"] == "TIME_LIMIT" and diagnostics["recoveryHint"]


def test_initial_solve_has_valid_fallback_on_timeout(sample, monkeypatch):
    wedding, _ = sample
    monkeypatch.setattr(cp_model.CpSolver, "solve", lambda *_: cp_model.UNKNOWN)
    plan, diagnostics = solve_studio(wedding)
    assert diagnostics["outcome"] == "TIME_LIMIT" and diagnostics["feasibleHint"]
    assert plan["status"] == "FEASIBLE"
    assert not validate_assignments(wedding, plan["assignments"])


def test_repair_finds_two_relocation_chain(sample):
    wedding, _ = sample
    wedding["guests"] = [
        {**guest, "accessible": guest["id"] == "g1"}
        for guest in wedding["guests"][:4]
    ]
    wedding["tables"] = [
        {**table, "capacity": 2 if table["id"] == "t3" else 1, "accessible": table["id"] == "t1"}
        for table in wedding["tables"]
    ]
    wedding["edges"] = [{"a": "g2", "b": "g4", "severity": 8, "type": "feud"}]
    previous = {"g1": "collapsed", "g2": "t1", "g3": "t2", "g4": "t3"}
    hint = recovery_hint(wedding, {}, previous, {})
    assert hint == {"g1": "t1", "g2": "t2", "g3": "t3", "g4": "t3"}
    assert not validate_assignments(wedding, hint)


def test_heat_markers_and_legacy_chaos_stay_separate(sample):
    wedding, plan = sample
    source = wedding["tables"][0]
    heater = {"kind": "heater", "x": source["x"], "y": source["y"], "radius": 200, "enabled": True}
    with_heat = venue_wedding(wedding, [heater])
    without_heat = venue_wedding(wedding, [{**heater, "enabled": False}])
    assert with_heat["tables"][0]["warmth"] == 100
    assert without_heat["tables"][0]["warmth"] == 60
    assert wedding["tables"][0]["warmth"] == 85
    status, legacy = request({"wedding": wedding, "plan": plan, "event": {
        "type": "heater_dies", "params": {"tableIds": ["t1"]},
    }}, path="/chaos")
    assert status == 200 and legacy["wedding"]["tables"][0]["warmth"] == 35
    assert legacy.keys() == {"wedding", "plan", "diff"}
