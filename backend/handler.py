"""AWS Lambda HTTP API handler for ShaadiSync."""

from __future__ import annotations

import base64
import binascii
import json
import logging
import math
import os
from pathlib import Path
import re
from typing import Any
from urllib.parse import unquote

try:
    import boto3
    from botocore.exceptions import NoCredentialsError, NoRegionError
except ImportError:  # pragma: no cover - local fallback when boto3 is absent
    boto3 = None

    class NoCredentialsError(Exception):
        pass

    class NoRegionError(Exception):
        pass

try:
    from backend.store import list_plans, save_plan
except ImportError:
    from store import list_plans, save_plan

try:
    from solver.api import apply_chaos, solve
except ImportError:
    try:
        from backend.stub_solver import apply_chaos, solve
    except ImportError:
        from stub_solver import apply_chaos, solve

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

CORS_HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "*",
}

_PLANS_PATH_RE = re.compile(r"^/plans/([^/]+)$")

ALLOWED_EDGE_TYPES = {"feud", "friend", "family"}
ALLOWED_PLAN_STATUSES = {"OPTIMAL", "FEASIBLE", "INFEASIBLE"}
ALLOWED_EVENT_TYPES = {"baraat_early", "heater_dies", "extra_guests", "table_collapse"}


class ValidationError(ValueError):
    """Raised when an incoming HTTP request fails contract validation."""


def _response(status_code: int, payload: Any) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": dict(CORS_HEADERS),
        "body": json.dumps(payload),
    }


def _load_demo_wedding() -> dict[str, Any]:
    base_dir = Path(__file__).resolve().parent
    candidates = [
        base_dir / "data" / "demo_wedding.json",
        base_dir.parent / "data" / "demo_wedding.json",
        base_dir.parent / "contract" / "examples" / "wedding.json",
    ]
    for path in candidates:
        if path.is_file():
            with path.open("r", encoding="utf-8") as fh:
                return json.load(fh)
    raise FileNotFoundError("demo_wedding.json not found")


def _extract_method_and_path(event: dict[str, Any]) -> tuple[str, str]:
    request_ctx = event.get("requestContext") or {}
    http_ctx = request_ctx.get("http") or {}

    method = (http_ctx.get("method") or event.get("httpMethod") or "").upper()
    raw_path = event.get("rawPath") or http_ctx.get("path") or event.get("path") or "/"

    stage = request_ctx.get("stage")
    if stage and stage != "$default" and raw_path.startswith(f"/{stage}/"):
        raw_path = raw_path[len(stage) + 1 :]

    normalized_path = raw_path.rstrip("/") or "/"
    return method, normalized_path


def _parse_json_body(event: dict[str, Any]) -> dict[str, Any]:
    body = event.get("body")
    if body is None or body == "":
        raise ValidationError("Request body is required and must be a JSON object")
    if isinstance(body, dict):
        return body
    if not isinstance(body, str):
        raise ValidationError("Request body must be a JSON object")
    if event.get("isBase64Encoded"):
        try:
            body = base64.b64decode(body).decode("utf-8")
        except (binascii.Error, UnicodeDecodeError) as exc:
            raise ValidationError("Request body is not valid base64-encoded UTF-8") from exc
    try:
        parsed = json.loads(body)
    except json.JSONDecodeError as exc:
        raise ValidationError(f"Malformed JSON body: {exc.msg}") from exc
    if not isinstance(parsed, dict):
        raise ValidationError("Request body must be a JSON object")
    return parsed


def _require_dict(value: Any, field_name: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValidationError(f"'{field_name}' must be an object")
    return value


def _require_list(value: Any, field_name: str) -> list[Any]:
    if not isinstance(value, list):
        raise ValidationError(f"'{field_name}' must be an array")
    return value


def _require_str(value: Any, field_name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValidationError(f"'{field_name}' must be a non-empty string")
    return value


def _require_bool(value: Any, field_name: str) -> bool:
    if not isinstance(value, bool):
        raise ValidationError(f"'{field_name}' must be a boolean")
    return value


def _require_int(
    value: Any,
    field_name: str,
    *,
    min_val: int | None = None,
    max_val: int | None = None,
) -> int:
    if not isinstance(value, int) or isinstance(value, bool):
        raise ValidationError(f"'{field_name}' must be an integer")
    if min_val is not None and value < min_val:
        raise ValidationError(f"'{field_name}' must be >= {min_val}")
    if max_val is not None and value > max_val:
        raise ValidationError(f"'{field_name}' must be <= {max_val}")
    return value


def _require_number(
    value: Any,
    field_name: str,
    *,
    min_val: float | None = None,
    max_val: float | None = None,
) -> int | float:
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value):
        raise ValidationError(f"'{field_name}' must be a finite number")
    if min_val is not None and value < min_val:
        raise ValidationError(f"'{field_name}' must be >= {min_val}")
    if max_val is not None and value > max_val:
        raise ValidationError(f"'{field_name}' must be <= {max_val}")
    return value


def _require_keys(obj: dict[str, Any], keys: tuple[str, ...], prefix: str) -> None:
    for key in keys:
        if key not in obj:
            raise ValidationError(f"Missing required field '{prefix}.{key}'")


def _validate_guests(raw_guests: Any) -> set[str]:
    guests = _require_list(raw_guests, "wedding.guests")
    guest_ids: set[str] = set()
    for idx, item in enumerate(guests):
        field = f"wedding.guests[{idx}]"
        guest = _require_dict(item, field)
        _require_keys(guest, ("id", "name", "family", "accessible", "coldSensitive"), field)
        gid = _require_str(guest["id"], f"{field}.id")
        if gid in guest_ids:
            raise ValidationError(f"Duplicate guest id '{gid}' in wedding.guests")
        guest_ids.add(gid)
        _require_str(guest["name"], f"{field}.name")
        _require_str(guest["family"], f"{field}.family")
        _require_bool(guest["accessible"], f"{field}.accessible")
        _require_bool(guest["coldSensitive"], f"{field}.coldSensitive")
    return guest_ids


def _validate_tables(raw_tables: Any) -> set[str]:
    tables = _require_list(raw_tables, "wedding.tables")
    table_ids: set[str] = set()
    for idx, item in enumerate(tables):
        field = f"wedding.tables[{idx}]"
        table = _require_dict(item, field)
        _require_keys(
            table,
            ("id", "capacity", "warmth", "accessible", "available", "x", "y"),
            field,
        )
        tid = _require_str(table["id"], f"{field}.id")
        if tid in table_ids:
            raise ValidationError(f"Duplicate table id '{tid}' in wedding.tables")
        table_ids.add(tid)
        _require_int(table["capacity"], f"{field}.capacity", min_val=0)
        _require_number(table["warmth"], f"{field}.warmth", min_val=0, max_val=100)
        _require_bool(table["accessible"], f"{field}.accessible")
        _require_bool(table["available"], f"{field}.available")
        _require_int(table["x"], f"{field}.x")
        _require_int(table["y"], f"{field}.y")
    return table_ids


def _validate_edges(raw_edges: Any, guest_ids: set[str]) -> None:
    edges = _require_list(raw_edges, "wedding.edges")
    for idx, item in enumerate(edges):
        field = f"wedding.edges[{idx}]"
        edge = _require_dict(item, field)
        _require_keys(edge, ("a", "b", "type", "severity"), field)
        guest_a = _require_str(edge["a"], f"{field}.a")
        guest_b = _require_str(edge["b"], f"{field}.b")
        if guest_a not in guest_ids:
            raise ValidationError(f"{field}.a references unknown guest id '{guest_a}'")
        if guest_b not in guest_ids:
            raise ValidationError(f"{field}.b references unknown guest id '{guest_b}'")
        if guest_a == guest_b:
            raise ValidationError(f"{field} cannot connect guest '{guest_a}' to themselves")
        edge_type = _require_str(edge["type"], f"{field}.type")
        if edge_type not in ALLOWED_EDGE_TYPES:
            allowed = ", ".join(sorted(ALLOWED_EDGE_TYPES))
            raise ValidationError(f"{field}.type must be one of: {allowed}")
        _require_int(edge["severity"], f"{field}.severity", min_val=1, max_val=10)


def _validate_wedding(raw_wedding: Any) -> tuple[set[str], set[str]]:
    wedding = _require_dict(raw_wedding, "wedding")
    for key in ("weddingId", "guests", "tables", "edges"):
        if key not in wedding:
            raise ValidationError(f"Missing required field 'wedding.{key}'")
    _require_str(wedding["weddingId"], "wedding.weddingId")
    guest_ids = _validate_guests(wedding["guests"])
    table_ids = _validate_tables(wedding["tables"])
    _validate_edges(wedding["edges"], guest_ids)
    return guest_ids, table_ids


def _validate_locked(raw_locked: Any, guest_ids: set[str], table_ids: set[str]) -> None:
    if raw_locked is None:
        return
    locked = _require_dict(raw_locked, "locked")
    for raw_gid, raw_tid in locked.items():
        gid = _require_str(raw_gid, "locked key")
        tid = _require_str(raw_tid, f"locked['{gid}']")
        if gid not in guest_ids:
            raise ValidationError(f"locked references unknown guest id '{gid}'")
        if tid not in table_ids:
            raise ValidationError(f"locked['{gid}'] references unknown table id '{tid}'")


def _validate_plan(raw_plan: Any, guest_ids: set[str], table_ids: set[str]) -> None:
    plan = _require_dict(raw_plan, "plan")
    _require_keys(plan, ("version", "assignments", "peaceScore", "status", "violations"), "plan")
    _require_int(plan["version"], "plan.version", min_val=1)
    assignments = _require_dict(plan["assignments"], "plan.assignments")
    for raw_gid, raw_tid in assignments.items():
        gid = _require_str(raw_gid, "plan.assignments key")
        tid = _require_str(raw_tid, f"plan.assignments['{gid}']")
        if gid not in guest_ids:
            raise ValidationError(f"plan.assignments references unknown guest id '{gid}'")
        if tid not in table_ids:
            raise ValidationError(f"plan.assignments['{gid}'] references unknown table id '{tid}'")
    _require_number(plan["peaceScore"], "plan.peaceScore", min_val=0, max_val=100)
    status = _require_str(plan["status"], "plan.status")
    if status not in ALLOWED_PLAN_STATUSES:
        allowed = ", ".join(sorted(ALLOWED_PLAN_STATUSES))
        raise ValidationError(f"plan.status must be one of: {allowed}")
    violations = _require_list(plan["violations"], "plan.violations")
    for idx, msg in enumerate(violations):
        if not isinstance(msg, str):
            raise ValidationError(f"plan.violations[{idx}] must be a string")


def _validate_event(raw_event: Any, table_ids: set[str]) -> None:
    event = _require_dict(raw_event, "event")
    _require_keys(event, ("type", "params"), "event")
    event_type = _require_str(event["type"], "event.type")
    if event_type not in ALLOWED_EVENT_TYPES:
        allowed = ", ".join(sorted(ALLOWED_EVENT_TYPES))
        raise ValidationError(f"event.type must be one of: {allowed}")

    params = _require_dict(event["params"], "event.params")
    if event_type == "baraat_early":
        _require_keys(params, ("count",), "event.params")
        _require_int(params["count"], "event.params.count", min_val=0)
    elif event_type == "heater_dies":
        _require_keys(params, ("tableIds",), "event.params")
        raw_tids = _require_list(params["tableIds"], "event.params.tableIds")
        if not raw_tids:
            raise ValidationError("'event.params.tableIds' must not be empty")
        for idx, raw_tid in enumerate(raw_tids):
            tid = _require_str(raw_tid, f"event.params.tableIds[{idx}]")
            if tid not in table_ids:
                raise ValidationError(
                    f"event.params.tableIds[{idx}] references unknown table id '{tid}'"
                )
    elif event_type == "extra_guests":
        _require_keys(params, ("count", "family"), "event.params")
        _require_int(params["count"], "event.params.count", min_val=0)
        _require_str(params["family"], "event.params.family")
    elif event_type == "table_collapse":
        _require_keys(params, ("tableId",), "event.params")
        tid = _require_str(params["tableId"], "event.params.tableId")
        if tid not in table_ids:
            raise ValidationError(f"event.params.tableId references unknown table id '{tid}'")


def _validate_solve_payload(payload: dict[str, Any]) -> None:
    if "wedding" not in payload:
        raise ValidationError("Missing required field 'wedding'")
    guest_ids, table_ids = _validate_wedding(payload["wedding"])
    if "locked" in payload:
        _validate_locked(payload["locked"], guest_ids, table_ids)


def _validate_chaos_payload(payload: dict[str, Any]) -> None:
    for key in ("wedding", "plan", "event"):
        if key not in payload:
            raise ValidationError(f"Missing required field '{key}'")
    guest_ids, table_ids = _validate_wedding(payload["wedding"])
    _validate_plan(payload["plan"], guest_ids, table_ids)
    _validate_event(payload["event"], table_ids)


def _handle_solve(payload: dict[str, Any]) -> dict[str, Any]:
    _validate_solve_payload(payload)
    wedding = payload["wedding"]
    locked = payload.get("locked")

    plan = solve(wedding, locked=locked)
    saved_plan = save_plan(str(wedding["weddingId"]), plan)
    return _response(200, {"plan": saved_plan})


def _step_validate_input(payload: dict[str, Any]) -> dict[str, Any]:
    _validate_solve_payload(payload)
    return {
        "wedding": payload["wedding"],
        "locked": payload.get("locked"),
    }


def _step_optimize(payload: dict[str, Any]) -> dict[str, Any]:
    wedding = payload["wedding"]
    locked = payload.get("locked")
    plan = solve(wedding, locked=locked)
    return {
        "wedding": wedding,
        "locked": locked,
        "plan": plan,
    }


def _step_validate_plan(payload: dict[str, Any]) -> dict[str, Any]:
    wedding = payload["wedding"]
    plan = payload.get("plan")
    guest_ids, table_ids = _validate_wedding(wedding)
    _validate_plan(plan, guest_ids, table_ids)
    if plan["status"] in {"OPTIMAL", "FEASIBLE"}:
        missing = guest_ids - set(plan["assignments"])
        if missing:
            raise ValidationError(f"Generated plan missing assignments for guests: {sorted(missing)}")
    return {
        "wedding": wedding,
        "plan": plan,
    }


def _step_save_plan(payload: dict[str, Any]) -> dict[str, Any]:
    wedding = payload["wedding"]
    plan = payload["plan"]
    saved_plan = save_plan(str(wedding["weddingId"]), plan)
    return {"plan": saved_plan}


def _handle_workflow_step(step: str, payload: Any) -> dict[str, Any]:
    step_payload = _require_dict(payload, "payload")
    handlers = {
        "ValidateInput": _step_validate_input,
        "Optimize": _step_optimize,
        "ValidatePlan": _step_validate_plan,
        "SavePlan": _step_save_plan,
    }
    fn = handlers.get(step)
    if fn is None:
        raise ValidationError(f"Unknown workflow step '{step}'")
    return fn(step_payload)


def _safe_workflow_error_message(cause: Any) -> str:
    default_msg = "Seating optimization workflow failed after retries. Please verify inputs or try again."
    if not isinstance(cause, str) or not cause.strip():
        return default_msg
    stripped = cause.strip()
    if stripped.startswith("{"):
        return default_msg
    return stripped


def _run_solve_workflow_local(payload: dict[str, Any]) -> dict[str, Any]:
    """Local synchronous fallback mirroring ValidateInput -> Optimize -> ValidatePlan -> SavePlan."""
    state = _step_validate_input(payload)

    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            state = _step_optimize(state)
            last_exc = None
            break
        except Exception as exc:
            last_exc = exc
            logger.warning("Optimize attempt %d failed: %s", attempt + 1, exc)

    if last_exc is not None:
        logger.error("Optimize failed after retries", exc_info=last_exc)
        return _response(
            500,
            {"error": "Seating optimization workflow failed after retries. Please verify inputs or try again."},
        )

    state = _step_validate_plan(state)
    output = _step_save_plan(state)
    return _response(200, output)


def _get_sfn_client() -> Any:
    if boto3 is None:
        return None
    return boto3.client("stepfunctions")


def _handle_solve_workflow(payload: dict[str, Any]) -> dict[str, Any]:
    _validate_solve_payload(payload)
    state_machine_arn = os.environ.get("SOLVE_STATE_MACHINE_ARN", "").strip()
    is_sam_local = os.environ.get("AWS_SAM_LOCAL", "").lower() == "true"
    sfn_client = _get_sfn_client() if (state_machine_arn and not is_sam_local) else None
    if state_machine_arn and sfn_client is not None:
        try:
            resp = sfn_client.start_sync_execution(
                stateMachineArn=state_machine_arn,
                input=json.dumps(
                    {
                        "wedding": payload["wedding"],
                        "locked": payload.get("locked"),
                    }
                ),
            )
            status = resp.get("status")
            if status == "SUCCEEDED":
                output = json.loads(resp.get("output") or "{}")
                return _response(200, output)

            error_code = resp.get("error", "WorkflowFailed")
            cause = resp.get("cause", "")
            logger.error(
                "Solve workflow failed: status=%s error=%s cause=%s",
                status,
                error_code,
                cause,
            )
            if error_code == "ValidationFailed":
                return _response(400, {"error": _safe_workflow_error_message(cause)})
            return _response(500, {"error": _safe_workflow_error_message(cause)})
        except (NoCredentialsError, NoRegionError):
            logger.warning("AWS credentials/region missing; running solve workflow locally")

    return _run_solve_workflow_local(payload)


def _handle_chaos(payload: dict[str, Any]) -> dict[str, Any]:
    _validate_chaos_payload(payload)
    wedding = payload["wedding"]
    plan = payload["plan"]
    chaos_event = payload["event"]

    result = apply_chaos(wedding, plan, chaos_event)

    updated_wedding = result["wedding"]
    wedding_id = str(updated_wedding.get("weddingId") or wedding["weddingId"])
    saved_plan = save_plan(wedding_id, result["plan"])

    diff = dict(result["diff"])
    diff["peaceAfter"] = saved_plan["peaceScore"]

    return _response(
        200,
        {
            "wedding": updated_wedding,
            "plan": saved_plan,
            "diff": diff,
        },
    )


def _studio_actions(payload):
    try:
        from backend.studio import handle_studio
    except ImportError:
        from studio import handle_studio

    action = _require_str(payload.get("action"), "action")
    if action == "baseline":
        _require_str(payload.get("weddingId"), "weddingId")
    elif action == "status":
        job_id = _require_str(payload.get("jobId"), "jobId")
        if not re.fullmatch(r"[0-9a-f]{32}", job_id):
            raise ValidationError("Invalid planner run ID.")
    elif action in {"inspect", "publish", "save", "preview", "start"}:
        wedding = payload.get("wedding")
        guests, tables = _validate_wedding(wedding)
        if len(guests) > 600 or len(tables) > 80 or len(wedding["edges"]) > 5000:
            raise ValidationError("Studio supports up to 600 guests, 80 tables, and 5000 edges.")
        if payload.get("locked") is not None:
            _validate_locked(payload["locked"], guests, tables)
        if action in {"inspect", "save", "publish"} or payload.get("plan") is not None:
            _validate_plan(payload.get("plan"), guests, tables)
        if action == "inspect":
            guest_id = _require_str(payload.get("guestId"), "guestId")
            if guest_id not in guests:
                raise ValidationError("Unknown guest.")
            if payload.get("tableId") is not None and _require_str(payload["tableId"], "tableId") not in tables:
                raise ValidationError("Unknown destination table.")
        if "event" in payload:
            _validate_event(payload["event"], tables)
            if payload["event"]["type"] == "extra_guests" and len(guests) + payload["event"]["params"]["count"] > 600:
                raise ValidationError("The event would exceed 600 guests.")
        for option in ("compare", "usePublished"):
            if option in payload:
                _require_bool(payload[option], option)
    else:
        raise ValidationError("Unknown planner action.")

    cloud = os.environ.get("STUDIO_STATE_MACHINE_ARN") and os.environ.get("AWS_SAM_LOCAL") != "true"
    try:
        result = handle_studio(payload, _get_sfn_client() if cloud and action == "start" else None)
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc
    return _response(202 if action == "start" else 200, result)


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """AWS Lambda entrypoint routing HTTP API and Step Functions workflow tasks."""
    event = event or {}
    if isinstance(event, dict) and "step" in event and not any(
        k in event for k in ("requestContext", "httpMethod", "rawPath")
    ):
        if event["step"] == "StudioJob":
            try:
                from backend.studio import run_job
            except ImportError:
                from studio import run_job
            return run_job(event["jobId"], event["payload"])
        return _handle_workflow_step(str(event["step"]), event.get("payload"))

    try:
        method, path = _extract_method_and_path(event)

        if method == "OPTIONS":
            return _response(200, {"ok": True})

        if method == "GET" and path == "/demo-wedding":
            return _response(200, _load_demo_wedding())

        if method == "POST" and path == "/solve":
            payload = _parse_json_body(event)
            return _handle_solve(payload)

        if method == "POST" and path == "/solve-workflow":
            payload = _parse_json_body(event)
            return _handle_solve_workflow(payload)

        if method == "POST" and path == "/chaos":
            payload = _parse_json_body(event)
            return _handle_chaos(payload)

        if method == "POST" and path == "/studio":
            return _studio_actions(_parse_json_body(event))

        if method == "GET":
            match = _PLANS_PATH_RE.match(path)
            if match:
                path_params = event.get("pathParameters") or {}
                raw_wedding_id = path_params.get("weddingId") or match.group(1)
                wedding_id = unquote(str(raw_wedding_id)).strip()
                if not wedding_id:
                    raise ValidationError("weddingId path parameter must be non-empty")
                return _response(200, list_plans(wedding_id))

        return _response(404, {"error": f"Route not found: {method} {path}"})
    except ValidationError as exc:
        return _response(400, {"error": str(exc)})
    except Exception:
        logger.exception("Unhandled error processing request")
        return _response(500, {"error": "Internal server error"})
