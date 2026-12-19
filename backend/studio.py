"""Additive planner actions and asynchronous work, separate from the public contract."""

from concurrent.futures import ThreadPoolExecutor
import json
import logging
from math import isfinite
import os
from threading import BoundedSemaphore
from time import perf_counter, time
from uuid import uuid4

from solver.api import explain, plan_diff, plan_from_assignments, prepare_chaos, solve_studio
from solver.config import PLAN_PROFILES
from solver.validation import together_group, validate_assignments
from solver.venue import venue_wedding

try:
    from backend.store import read_studio_record, save_plan, write_studio_record
except ImportError:
    from store import read_studio_record, save_plan, write_studio_record


_EXECUTOR = ThreadPoolExecutor(max_workers=2)
_LOCAL_LIMIT = BoundedSemaphore(4)
_JOB_TTL = 86400
_LOGGER = logging.getLogger(__name__)


def _number(value, low, high):
    return type(value) in (int, float) and isfinite(value) and low <= value <= high


def _settings(wedding, payload):
    guests = {guest["id"] for guest in wedding["guests"]}
    tables = {table["id"] for table in wedding["tables"]}
    rules, features = payload.get("rules", {}), payload.get("venue", [])
    allowed = {"together", "distance", "zones", "tableZones", "wheelchairSlots"}
    if not isinstance(rules, dict) or rules.keys() - allowed:
        raise ValueError("Unknown seating rule settings.")
    for key in ("together", "distance"):
        pairs = rules.get(key, [])
        if not isinstance(pairs, list) or len(pairs) > 20:
            raise ValueError(f"Use up to 20 {key} rules.")
        for pair in pairs:
            if not isinstance(pair, dict) or any(
                not isinstance(pair.get(name), str) or pair[name] not in guests for name in ("a", "b")
            ) or pair["a"] == pair["b"]:
                raise ValueError("Each pair rule needs two different guests.")
            if key == "distance" and not _number(pair.get("distance"), 1, 10000):
                raise ValueError("Minimum distance must be between 1 and 10000 layout units.")
    for key in ("zones", "tableZones", "wheelchairSlots"):
        mapping = rules.get(key, {})
        if not isinstance(mapping, dict) or mapping.keys() - (guests if key == "zones" else tables):
            raise ValueError(f"{key} references an unknown guest or table.")
        for value in mapping.values():
            valid = (type(value) is int and 0 <= value <= 100) if key == "wheelchairSlots" else (
                isinstance(value, str) and 0 < len(value.strip()) <= 50
            )
            if not valid:
                raise ValueError(f"Invalid value in {key}.")
    if not isinstance(features, list) or len(features) > 30:
        raise ValueError("Use up to 30 venue markers.")
    for marker in features:
        if not isinstance(marker, dict) or marker.get("kind") not in ("heater", "door"):
            raise ValueError("Venue markers must be heaters or doors.")
        if type(marker.get("enabled")) is not bool or not all(
            _number(marker.get(axis), -10000, 10000) for axis in ("x", "y")
        ) or not _number(marker.get("radius"), 1, 10000):
            raise ValueError("A venue marker needs valid coordinates, range, and on/off state.")
    rules = {**rules}
    for key in ("zones", "tableZones"):
        if key in rules:
            rules[key] = {item: value.strip() for item, value in rules[key].items()}
    return rules, features


def _metrics(wedding, plan, previous):
    assignments = plan["assignments"]
    tables = {table["id"]: table for table in wedding["tables"]}
    warmth = [tables[assignments[g["id"]]]["warmth"] for g in wedding["guests"] if g["coldSensitive"]]
    pairs = [edge for edge in wedding["edges"] if edge["type"] == "family"]
    return {
        "familyTogetherPct": round(100 * sum(
            assignments[e["a"]] == assignments[e["b"]] for e in pairs
        ) / len(pairs), 1) if pairs else None,
        "meanWarmth": round(sum(warmth) / len(warmth), 1) if warmth else None,
        "moved": len(plan_diff(previous, plan)["moved"]) if previous else None,
        "seated": len(assignments),
    }


def _run(payload, record_step):
    started = perf_counter()
    wedding = payload["wedding"]
    rules, venue = _settings(wedding, payload)
    locks = dict(payload.get("locked") or {})
    current = payload.get("plan")
    baseline = read_studio_record(wedding["weddingId"]) if payload.get("usePublished") else None
    previous = baseline["plan"] if baseline else current
    if "event" in payload:
        if current is None:
            raise ValueError("Create a seating plan before applying an event.")
        wedding, event_locks = prepare_chaos(wedding, current, payload["event"])
        if any(locks.get(guest, table) != table for guest, table in event_locks.items()):
            raise ValueError("The event conflicts with a manual seat lock.")
        locks.update(event_locks)
    # Legacy heater events use a fixed 50-point drop. Marker changes are separate.
    if payload.get("event", {}).get("type") != "heater_dies":
        wedding = venue_wedding(wedding, venue)
    record_step("Prepare wedding", started)

    if payload.get("compare"):
        options = []
        for profile in PLAN_PROFILES:
            started = perf_counter()
            plan, diagnostics = solve_studio(
                wedding, locks, previous, rules=rules, profile=profile, seconds=4
            )
            options.append({"profile": profile, "plan": plan, "diagnostics": diagnostics,
                            "metrics": _metrics(wedding, plan, previous) if plan["status"] != "INFEASIBLE" else None})
            record_step(f"Solve {profile} plan", started)
        return {"wedding": wedding, "options": options}

    started = perf_counter()
    plan, diagnostics = solve_studio(wedding, locks, previous, rules=rules)
    record_step("Optimize and check constraints", started)
    result = {"wedding": wedding, "plan": plan, "diagnostics": diagnostics, "locked": locks}
    if plan["status"] == "INFEASIBLE":
        return result
    started = perf_counter()
    result["plan"] = save_plan(wedding["weddingId"], plan)
    if current is not None:
        added = len(wedding["guests"]) - len(payload["wedding"]["guests"])
        result["diff"] = plan_diff(current, result["plan"], added)
    if baseline:
        published = baseline["plan"]
        added_since_publish = sum(guest["id"] not in published["assignments"] for guest in wedding["guests"])
        result["publishedDiff"] = plan_diff(published, result["plan"], added_since_publish)
    record_step("Save plan version", started)
    return result


def run_job(job_id, payload):
    key, expires = f"studio-job:{job_id}", int(time()) + _JOB_TTL
    trace = []

    def save(status, **fields):
        record = {"status": status, "trace": list(trace), "expiresAt": expires,
                  "updatedAt": int(time()), **fields}
        write_studio_record(key, record, version=-1, expires_at=expires)

    def record_step(name, started):
        trace.append({"step": name, "durationMs": round((perf_counter() - started) * 1000, 1)})
        save("running")

    save("running")
    try:
        save("done", result=_run(payload, record_step))
    except ValueError as exc:
        save("failed", error=str(exc))
    except Exception:
        _LOGGER.exception("Studio run failed")
        save("failed", error="Planner run failed. Try again.")
    return {"jobId": job_id}


def _start(payload, sfn_client):
    job_id = uuid4().hex
    key, expires = f"studio-job:{job_id}", int(time()) + _JOB_TTL
    state = {"jobId": job_id, "payload": payload}
    encoded = json.dumps(state)
    if len(encoded.encode("utf-8")) > 240_000:
        raise ValueError("The wedding is too large for a background run.")
    arn = os.environ.get("STUDIO_STATE_MACHINE_ARN")
    initial = {"status": "queued", "trace": [], "expiresAt": expires, "updatedAt": int(time())}
    if arn and sfn_client:
        write_studio_record(key, initial, version=-1, expires_at=expires)
        sfn_client.start_execution(stateMachineArn=arn, name=job_id, input=encoded)
    else:
        if not _LOCAL_LIMIT.acquire(blocking=False):
            raise ValueError("The planner is busy. Wait for a run to finish.")
        try:
            write_studio_record(key, initial, version=-1, expires_at=expires)
            future = _EXECUTOR.submit(run_job, job_id, payload)
            future.add_done_callback(lambda _: _LOCAL_LIMIT.release())
        except Exception:
            _LOCAL_LIMIT.release()
            raise
    return {"jobId": job_id}


def handle_studio(payload, sfn_client=None):
    action = payload["action"]
    if action == "status":
        record = read_studio_record(f"studio-job:{payload['jobId']}", version=-1)
        if record is None or time() > record["expiresAt"]:
            raise ValueError("Planner run expired or was not found.")
        if record["status"] in {"queued", "running"} and time() - record.get("updatedAt", 0) > 65:
            return {**record, "status": "failed", "error": "The planner worker stopped before saving a result."}
        return record
    if action == "baseline":
        return {"baseline": read_studio_record(payload["weddingId"])}

    wedding = payload["wedding"]
    rules, venue = _settings(wedding, payload)
    locked = payload.get("locked") or {}
    if action == "start":
        return _start(payload, sfn_client)
    if action == "preview":
        return {"wedding": venue_wedding(wedding, venue)}

    prior = payload["plan"]
    assignments = dict(prior["assignments"])
    if action == "inspect":
        guest_id, table_id = payload["guestId"], payload.get("tableId")
        reasons = explain(wedding, prior, guest_id)
        if table_id:
            for member in together_group(guest_id, rules.get("together", [])):
                assignments[member] = table_id
        issues = validate_assignments(wedding, assignments, locked, rules)
        return {"reasons": reasons, "issues": issues}
    issues = validate_assignments(wedding, assignments, locked, rules)
    if issues:
        return {"issues": issues}
    plan = plan_from_assignments(wedding, assignments, version=prior["version"])
    plan = save_plan(wedding["weddingId"], plan)
    if action == "publish":
        baseline = {"plan": plan, "tables": wedding["tables"], "publishedAt": int(time())}
        write_studio_record(wedding["weddingId"], baseline)
        return {"plan": plan, "baseline": baseline, "issues": []}
    return {"plan": plan, "issues": []}
