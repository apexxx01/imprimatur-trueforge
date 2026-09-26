#!/usr/bin/env bash
# Start (or restart) the whole Imprimatur stack: TrueForge + the Imprimatur MCP server.
#   ./start-trueforge.sh [start|stop|status]      (default: start; safe to re-run at any time)
#
# TrueForge blocks outbound calls to loopback addresses (SSRF guard), which includes our own MCP
# server. OUTBOUND_URL_ALLOWED_HOSTS allow-lists exactly 127.0.0.1 and leaves the guard on for
# everything else (do NOT use NETWORK_POLICY_ENABLED=false).
set -euo pipefail
cd "$(dirname "$0")"

TF_PORT="${TRUEFORGE_PORT:-8790}"
MCP_PORT="${IMPRIMATUR_MCP_PORT:-8799}"
TF_URL="http://localhost:${TF_PORT}"
MCP_NAME="imprimatur-execution-env"
mkdir -p .run

stop_port() {
  local pids
  pids="$(lsof -ti "tcp:$1" -sTCP:LISTEN 2>/dev/null || true)"
  [ -z "$pids" ] && return 0
  # shellcheck disable=SC2086
  kill $pids 2>/dev/null || true
  for _ in $(seq 1 20); do
    [ -z "$(lsof -ti "tcp:$1" -sTCP:LISTEN 2>/dev/null || true)" ] && return 0
    sleep 0.5
  done
  echo "port $1 still busy after 10s" >&2
  return 1
}

wait_for() { # wait_for <label> <url>
  for _ in $(seq 1 60); do
    curl -sf -o /dev/null "$2" && { echo "  up: $1"; return 0; }
    sleep 1
  done
  echo "  FAILED: $1 did not come up within 60s (see .run/*.log)" >&2
  return 1
}

status() {
  local ok=0
  curl -sf -o /dev/null "${TF_URL}/api/v1/capabilities" && echo "TrueForge: up (${TF_URL})" || { echo "TrueForge: DOWN"; ok=1; }
  [ -n "$(lsof -ti "tcp:${MCP_PORT}" -sTCP:LISTEN 2>/dev/null || true)" ] && echo "MCP server: listening on 127.0.0.1:${MCP_PORT}" || { echo "MCP server: DOWN"; ok=1; }
  local tools
  tools="$(curl -s "${TF_URL}/api/v1/mcp-servers/${MCP_NAME}/tools" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{console.log(JSON.parse(d).data.map(t=>t.name).sort().join(","))}catch{console.log("")}})')"
  if [ "$tools" = "apply_fix,run_load_test" ]; then echo "TrueForge sees MCP tools: ${tools}"; else echo "TrueForge sees MCP tools: '${tools}' (expected apply_fix,run_load_test)"; ok=1; fi
  return $ok
}

start() {
  echo "stopping anything already running..."
  stop_port "$TF_PORT"
  stop_port "$MCP_PORT"

  echo "starting MCP server..."
  IMPRIMATUR_MCP_PORT="$MCP_PORT" nohup node engine/mcp-server.ts > .run/mcp.log 2>&1 &
  echo "starting TrueForge (127.0.0.1 allow-listed for outbound URLs)..."
  OUTBOUND_URL_ALLOWED_HOSTS='["127.0.0.1"]' nohup npx -y @truefoundry/trueforge --port "$TF_PORT" > .run/server.log 2>&1 &

  wait_for "TrueForge" "${TF_URL}/api/v1/capabilities"
  for _ in $(seq 1 20); do [ -n "$(lsof -ti "tcp:${MCP_PORT}" -sTCP:LISTEN 2>/dev/null || true)" ] && break; sleep 0.5; done

  echo "registering MCP server with TrueForge..."
  code="$(curl -s -o .run/register.out -w '%{http_code}' -X PUT "${TF_URL}/api/v1/settings/mcp-servers" \
    -H 'content-type: application/json' \
    -d "{\"manifest\":{\"type\":\"remote\",\"name\":\"${MCP_NAME}\",\"url\":\"http://127.0.0.1:${MCP_PORT}/mcp\",\"description\":\"Runs a target repo load test in an isolated worktree and gates changes to the real codebase behind evidence.\"}}")"
  if [ "$code" != "200" ] && [ "$code" != "201" ]; then echo "  registration failed (HTTP $code): $(cat .run/register.out)" >&2; exit 1; fi

  echo "verifying..."
  status
}

case "${1:-start}" in
  start) start ;;
  stop) stop_port "$TF_PORT"; stop_port "$MCP_PORT"; echo "stopped" ;;
  status) status ;;
  *) echo "usage: $0 [start|stop|status]" >&2; exit 2 ;;
esac
