#!/usr/bin/env bash
set -euo pipefail

# End-to-end verification script for the Shaadi API.
# Usage:
#   API_URL="https://<api-id>.execute-api.<region>.amazonaws.com" ./docs/e2e.sh
#   ./docs/e2e.sh http://127.0.0.1:3001

API_URL="${1:-${API_URL:-}}"
if [ -z "$API_URL" ]; then
  echo "Usage: API_URL=https://<api-id>.execute-api.<region>.amazonaws.com $0" >&2
  exit 1
fi
API_URL="${API_URL%/}"

if command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="python3"
elif command -v python >/dev/null 2>&1; then
  PYTHON_BIN="python"
else
  echo "Error: python3 or python is required to parse JSON and run assertions." >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

DEMO_JSON="$TMP_DIR/demo_wedding.json"
SOLVE_REQ="$TMP_DIR/solve_req.json"
SOLVE_RESP="$TMP_DIR/solve_resp.json"
CHAOS_REQ="$TMP_DIR/chaos_req.json"
CHAOS_RESP="$TMP_DIR/chaos_resp.json"
PLANS_RESP="$TMP_DIR/plans_resp.json"

now_ms() {
  "$PYTHON_BIN" -c "import time; print(int(time.perf_counter() * 1000))"
}

http_request() {
  local method="$1"
  local url="$2"
  local body_file="$3"
  local out_file="$4"
  local status

  if [ "$method" = "GET" ]; then
    status="$(curl -sS -o "$out_file" -w "%{http_code}" "$url")"
  else
    status="$(curl -sS -o "$out_file" -w "%{http_code}" -X "$method" \
      -H "Content-Type: application/json" \
      --data-binary "@$body_file" \
      "$url")"
  fi

  if [ "$status" != "200" ]; then
    echo "FAIL: $method $url returned HTTP $status" >&2
    cat "$out_file" >&2 || true
    exit 1
  fi
}

echo "Running Shaadi E2E test against: $API_URL"

# 1. GET /demo-wedding
T0="$(now_ms)"
http_request "GET" "$API_URL/demo-wedding" "" "$DEMO_JSON"
T1="$(now_ms)"
DEMO_MS="$((T1 - T0))"

# Build POST /solve payload
"$PYTHON_BIN" - "$DEMO_JSON" "$SOLVE_REQ" <<'PY'
import json, sys
wedding = json.load(open(sys.argv[1], encoding="utf-8"))
assert "weddingId" in wedding and "guests" in wedding and "tables" in wedding and "edges" in wedding
json.dump({"wedding": wedding}, open(sys.argv[2], "w", encoding="utf-8"))
PY

# 2. POST /solve
T0="$(now_ms)"
http_request "POST" "$API_URL/solve" "$SOLVE_REQ" "$SOLVE_RESP"
T1="$(now_ms)"
SOLVE_MS="$((T1 - T0))"

# Build POST /chaos payload (pick an available non-accessible occupied table to collapse)
COLLAPSE_TABLE_ID="$("$PYTHON_BIN" - "$DEMO_JSON" "$SOLVE_RESP" "$CHAOS_REQ" <<'PY'
import json, sys

wedding = json.load(open(sys.argv[1], encoding="utf-8"))
solve_data = json.load(open(sys.argv[2], encoding="utf-8"))
plan = solve_data["plan"]

assert plan["status"] != "INFEASIBLE", f"Initial /solve returned INFEASIBLE: {plan.get('violations')}"
assert plan["status"] in ("OPTIMAL", "FEASIBLE"), f"Unexpected solve status: {plan['status']}"

occupied = set(plan.get("assignments", {}).values())
tables = wedding["tables"]
candidates = [
    t["id"] for t in tables
    if t.get("available", True) and not t.get("accessible", False) and t["id"] in occupied
]
if not candidates:
    candidates = [t["id"] for t in tables if t.get("available", True) and t["id"] in occupied]
if not candidates:
    candidates = [t["id"] for t in tables if t.get("available", True)]

assert candidates, "No available table found to collapse"
table_id = candidates[0]

payload = {
    "wedding": wedding,
    "plan": plan,
    "event": {
        "type": "table_collapse",
        "params": {"tableId": table_id},
    },
}
json.dump(payload, open(sys.argv[3], "w", encoding="utf-8"))
print(table_id)
PY
)"

# 3. POST /chaos (table_collapse)
T0="$(now_ms)"
http_request "POST" "$API_URL/chaos" "$CHAOS_REQ" "$CHAOS_RESP"
T1="$(now_ms)"
CHAOS_MS="$((T1 - T0))"

# 4. GET /plans/{weddingId}
WEDDING_ID="$("$PYTHON_BIN" - "$DEMO_JSON" <<'PY'
import json, sys, urllib.parse
wedding = json.load(open(sys.argv[1], encoding="utf-8"))
print(urllib.parse.quote(str(wedding["weddingId"]), safe=""))
PY
)"

T0="$(now_ms)"
http_request "GET" "$API_URL/plans/$WEDDING_ID" "" "$PLANS_RESP"
T1="$(now_ms)"
PLANS_MS="$((T1 - T0))"

# 5. Validate assertions and print real measured numbers
"$PYTHON_BIN" - "$DEMO_JSON" "$SOLVE_RESP" "$CHAOS_RESP" "$PLANS_RESP" "$COLLAPSE_TABLE_ID" "$DEMO_MS" "$SOLVE_MS" "$CHAOS_MS" "$PLANS_MS" <<'PY'
import json, math, sys

wedding = json.load(open(sys.argv[1], encoding="utf-8"))
initial_plan = json.load(open(sys.argv[2], encoding="utf-8"))["plan"]
chaos = json.load(open(sys.argv[3], encoding="utf-8"))
plans = json.load(open(sys.argv[4], encoding="utf-8"))

collapse_table_id = sys.argv[5]
demo_ms, solve_ms, chaos_ms, plans_ms = map(int, sys.argv[6:10])

chaos_plan = chaos["plan"]
diff = chaos["diff"]

guest_count = len(wedding["guests"])
table_count = len(wedding["tables"])
edge_count = len(wedding["edges"])

# Assertion 1: Chaos plan status is not INFEASIBLE
assert chaos_plan["status"] != "INFEASIBLE", (
    f"Chaos plan status is INFEASIBLE: {chaos_plan.get('violations')}"
)
assert chaos_plan["status"] in ("OPTIMAL", "FEASIBLE"), (
    f"Unexpected chaos plan status: {chaos_plan['status']}"
)

# Assertion 2: Moved guests are a small fraction of 400 (<= 10%)
moved = diff["moved"]
moved_count = len(moved)
max_allowed_moves = max(20, int(0.10 * guest_count))
assert moved_count <= max_allowed_moves, (
    f"Too many guests moved ({moved_count}/{guest_count}, limit {max_allowed_moves})"
)

# Assertion 3: peaceAfter is a finite number between 0 and 100
peace_before = diff["peaceBefore"]
peace_after = diff["peaceAfter"]
assert (
    isinstance(peace_after, (int, float))
    and not isinstance(peace_after, bool)
    and math.isfinite(peace_after)
    and 0 <= peace_after <= 100
), f"Invalid peaceAfter value: {peace_after!r}"

moved_pct = (moved_count / guest_count * 100.0) if guest_count else 0.0
peace_delta = round(peace_after - peace_before, 2)
delta_str = f"+{peace_delta}" if peace_delta > 0 else str(peace_delta)

print("")
print("PASS: All E2E assertions succeeded.")
print("")
print("=== Measured Results (copy into docs/README.md & docs/DEMO_SCRIPT.md) ===")
print(f"Wedding ID              : {wedding['weddingId']}")
print(f"Dataset Size            : {guest_count} guests, {table_count} tables, {edge_count} edges")
print(f"GET /demo-wedding       : {demo_ms} ms")
print(f"POST /solve             : {solve_ms} ms (status={initial_plan['status']}, peaceScore={initial_plan['peaceScore']}, version={initial_plan['version']})")
print(f"POST /chaos             : {chaos_ms} ms (table_collapse={collapse_table_id}, status={chaos_plan['status']}, version={chaos_plan['version']})")
print(f"GET /plans/{{weddingId}}  : {plans_ms} ms (savedVersions={len(plans)})")
print(f"Diff Moved / Kept / Add : moved={moved_count} ({moved_pct:.1f}%), keptCount={diff['keptCount']}, addedCount={diff['addedCount']}")
print(f"Peace Score Change      : {peace_before} -> {peace_after} ({delta_str})")
print(f"Violations After Chaos  : {len(chaos_plan.get('violations', []))}")
PY
