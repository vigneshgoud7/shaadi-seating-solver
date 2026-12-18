#!/usr/bin/env bash
set -u

API_URL="${1:-${API_URL:-}}"
if [ -z "$API_URL" ]; then
  echo "Usage: API_URL=https://<api-id>.execute-api.<region>.amazonaws.com $0" >&2
  exit 1
fi
API_URL="${API_URL%/}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
EXAMPLES_DIR="$REPO_ROOT/contract/examples"

WEDDING_FILE="$EXAMPLES_DIR/wedding.json"
PLAN_FILE="$EXAMPLES_DIR/plan.json"

if [ ! -f "$WEDDING_FILE" ] || [ ! -f "$PLAN_FILE" ]; then
  echo "FAIL: Missing example payloads in $EXAMPLES_DIR" >&2
  exit 1
fi

WEDDING_ID=$(grep -o '"weddingId"[[:space:]]*:[[:space:]]*"[^"]*"' "$WEDDING_FILE" | head -n 1 | sed 's/.*"weddingId"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/')
WEDDING_ID="${WEDDING_ID:-demo-wedding-01}"

PASS_COUNT=0
FAIL_COUNT=0

run_check() {
  local label="$1"
  local method="$2"
  local url="$3"
  local payload="$4"
  local expected_substring="$5"

  local raw_response
  if [ "$method" = "GET" ]; then
    raw_response=$(curl -sS -w "\n%{http_code}" "$url" 2>&1)
  else
    raw_response=$(curl -sS -w "\n%{http_code}" -X "$method" \
      -H "Content-Type: application/json" \
      -d "$payload" \
      "$url" 2>&1)
  fi
  local curl_exit=$?

  if [ $curl_exit -ne 0 ]; then
    echo "FAIL: $label (curl exit $curl_exit: $raw_response)"
    FAIL_COUNT=$((FAIL_COUNT + 1))
    return
  fi

  local http_code
  http_code=$(printf '%s\n' "$raw_response" | tail -n 1)
  local body
  body=$(printf '%s\n' "$raw_response" | sed '$d')

  if [ "$http_code" = "200" ] && printf '%s' "$body" | grep -q "$expected_substring"; then
    echo "PASS: $label (HTTP $http_code)"
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    echo "FAIL: $label (HTTP $http_code) -> $body"
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

WEDDING_JSON=$(cat "$WEDDING_FILE")
PLAN_JSON=$(cat "$PLAN_FILE")

SOLVE_PAYLOAD=$(printf '{"wedding": %s}' "$WEDDING_JSON")
CHAOS_PAYLOAD=$(printf '{"wedding": %s, "plan": %s, "event": {"type": "table_collapse", "params": {"tableId": "t3"}}}' "$WEDDING_JSON" "$PLAN_JSON")

run_check "GET /demo-wedding" "GET" "$API_URL/demo-wedding" "" '"guests"'
run_check "POST /solve" "POST" "$API_URL/solve" "$SOLVE_PAYLOAD" '"assignments"'
run_check "POST /chaos" "POST" "$API_URL/chaos" "$CHAOS_PAYLOAD" '"diff"'
run_check "GET /plans/$WEDDING_ID" "GET" "$API_URL/plans/$WEDDING_ID" "" '"peaceScore"'

echo "Summary: $PASS_COUNT passed, $FAIL_COUNT failed"
if [ "$FAIL_COUNT" -ne 0 ]; then
  exit 1
fi
