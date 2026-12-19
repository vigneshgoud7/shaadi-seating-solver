"""DynamoDB persistence for ShaadiSync plans."""

from __future__ import annotations

from decimal import Decimal
import logging
import math
import os
from threading import Lock
from typing import Any

try:
    import boto3
    from boto3.dynamodb.conditions import Key
    from botocore.exceptions import ClientError, NoCredentialsError, NoRegionError
except ImportError:  # pragma: no cover - local fallback when boto3 is absent
    boto3 = None
    Key = None

    class NoCredentialsError(Exception):
        pass

    class NoRegionError(Exception):
        pass

    class ClientError(Exception):
        pass

logger = logging.getLogger(__name__)

DEFAULT_PLANS_TABLE_NAME = "ShaadiSyncPlans"

# Local fallback store used only when AWS credentials/boto3 are unavailable outside Lambda.
_MEMORY_PLANS: dict[str, dict[int, dict[str, Any]]] = {}
_MEMORY_STUDIO = {}
_MEMORY_LOCK = Lock()


def to_dynamodb(value: Any) -> Any:
    """Recursively convert Python floats into finite Decimals for DynamoDB writes."""
    if isinstance(value, bool):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("Cannot store non-finite float in DynamoDB")
        return Decimal(str(value))
    if isinstance(value, list):
        return [to_dynamodb(item) for item in value]
    if isinstance(value, dict):
        return {k: to_dynamodb(v) for k, v in value.items()}
    return value


def from_dynamodb(value: Any) -> Any:
    """Recursively convert DynamoDB Decimals back into int or float."""
    if isinstance(value, Decimal):
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, list):
        return [from_dynamodb(item) for item in value]
    if isinstance(value, dict):
        return {k: from_dynamodb(v) for k, v in value.items()}
    return value


def _get_table() -> Any:
    if boto3 is None:
        return None
    endpoint_url = os.environ.get("DYNAMODB_ENDPOINT_URL", "").strip() or None
    if os.environ.get("AWS_SAM_LOCAL", "").lower() == "true" and not endpoint_url:
        logger.info("AWS_SAM_LOCAL=true without DYNAMODB_ENDPOINT_URL; using in-memory store")
        return None
    table_name = os.environ.get("PLANS_TABLE_NAME", DEFAULT_PLANS_TABLE_NAME)
    resource = (
        boto3.resource("dynamodb", endpoint_url=endpoint_url)
        if endpoint_url
        else boto3.resource("dynamodb")
    )
    return resource.Table(table_name)


def _format_plan(item: dict[str, Any]) -> dict[str, Any]:
    plan = from_dynamodb(item)
    return {
        "version": int(plan["version"]),
        "assignments": dict(plan.get("assignments", {})),
        "peaceScore": plan.get("peaceScore", 0),
        "status": plan.get("status", "INFEASIBLE"),
        "violations": list(plan.get("violations", [])),
    }


def list_plans(weddingId: str) -> list[dict[str, Any]]:
    """Return all saved plans for weddingId sorted by ascending version."""
    table = _get_table()
    if table is not None and Key is not None:
        try:
            items: list[dict[str, Any]] = []
            query_kwargs: dict[str, Any] = {
                "KeyConditionExpression": Key("weddingId").eq(weddingId) & Key("version").gt(0),
                "ScanIndexForward": True,
            }
            while True:
                resp = table.query(**query_kwargs)
                items.extend(resp.get("Items", []))
                last_key = resp.get("LastEvaluatedKey")
                if not last_key:
                    break
                query_kwargs["ExclusiveStartKey"] = last_key

            plans = [_format_plan(item) for item in items]
            plans.sort(key=lambda plan: plan["version"])
            return plans
        except (NoCredentialsError, NoRegionError):
            logger.warning("AWS credentials/region missing; falling back to in-memory store")

    stored = _MEMORY_PLANS.get(weddingId, {})
    return [_format_plan(stored[ver]) for ver in sorted(stored)]


def _get_latest_version(weddingId: str) -> int:
    table = _get_table()
    if table is not None and Key is not None:
        try:
            resp = table.query(
                KeyConditionExpression=Key("weddingId").eq(weddingId),
                ScanIndexForward=False,
                ConsistentRead=True,
                Limit=1,
            )
            items = resp.get("Items", [])
            if not items:
                return 0
            return max(int(from_dynamodb(item["version"])) for item in items)
        except (NoCredentialsError, NoRegionError):
            logger.warning("AWS credentials/region missing; reading latest version from memory")

    stored = _MEMORY_PLANS.get(weddingId, {})
    return max(stored.keys(), default=0)


def save_plan(weddingId: str, plan: dict[str, Any]) -> dict[str, Any]:
    """Save a Plan for weddingId with monotonically increasing version and return it."""
    requested_version = int(plan.get("version", 1)) if isinstance(plan, dict) else 1

    saved_plan = {
        "version": requested_version,
        "assignments": dict(plan.get("assignments", {})),
        "peaceScore": from_dynamodb(plan.get("peaceScore", 0)),
        "status": plan.get("status", "INFEASIBLE"),
        "violations": list(plan.get("violations", [])),
    }

    table = _get_table()
    if table is not None:
        try:
            for _ in range(5):
                saved_plan["version"] = max(_get_latest_version(weddingId) + 1, requested_version)
                item = to_dynamodb({"weddingId": weddingId, **saved_plan})
                try:
                    table.put_item(Item=item, ConditionExpression="attribute_not_exists(#version)",
                                   ExpressionAttributeNames={"#version": "version"})
                    return saved_plan
                except ClientError as exc:
                    if exc.response["Error"]["Code"] != "ConditionalCheckFailedException":
                        raise
            raise RuntimeError("Could not allocate a plan version after concurrent writes.")
        except (NoCredentialsError, NoRegionError):
            logger.warning("AWS credentials/region missing; storing plan in memory")

    with _MEMORY_LOCK:
        plans = _MEMORY_PLANS.setdefault(weddingId, {})
        version = max(max(plans, default=0) + 1, requested_version)
        saved_plan["version"] = version
        plans[version] = saved_plan
    return saved_plan


def read_studio_record(key, version=0):
    table = _get_table()
    if table is not None:
        try:
            item = table.get_item(Key={"weddingId": key, "version": version}, ConsistentRead=True)
            return from_dynamodb(item.get("Item", {}).get("studio"))
        except (NoCredentialsError, NoRegionError):
            pass
    return _MEMORY_STUDIO.get((key, version))


def write_studio_record(key, record, *, version=0, expires_at=None):
    table = _get_table()
    if table is not None:
        try:
            item = {"weddingId": key, "version": version, "studio": record}
            if expires_at is not None:
                item["expiresAt"] = expires_at
            table.put_item(Item=to_dynamodb(item))
            return
        except (NoCredentialsError, NoRegionError):
            pass
    with _MEMORY_LOCK:
        _MEMORY_STUDIO[key, version] = record
