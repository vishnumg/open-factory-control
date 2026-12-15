#!/usr/bin/env bash
# Start a fresh ofrd and the control centre for the intent checks.
#
#   OFR_SRC=~/open-factory-runtime e2e/start.sh
#
# ofrd runs from OFR_SRC's debug build with the conformance suite's stub
# harness (`stub-claude`), so tasks run in Docker in seconds without a real
# Claude login. Its environment holds no secrets: every value the checks need
# is set through the UI. The ingress listens on 127.0.0.1:8099 behind a
# made-up public URL, and the checks deliver events to it directly.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
src="${OFR_SRC:?set OFR_SRC to an open-factory-runtime checkout}"
work="${E2E_DIR:-/tmp/ofr-e2e}"
port="${E2E_PORT:-5175}"

(cd "$src" && cargo build -q -p ofrd -p ofr-conformance --bin stub-claude)
pkill -f "ofrd --config $work/ofrd.toml" 2>/dev/null || true
rm -rf "$work" && mkdir -p "$work/factories"
cp -r "$here/fixture/demo" "$work/factories/demo"
cat > "$work/ofrd.toml" <<TOML
socket = "$work/ofrd.sock"
data_dir = "$work/data"
claude_path = "$src/target/debug/stub-claude"
default_image = "ubuntu:24.04"
ingress_listen = "127.0.0.1:8099"
ingress_url = "https://ofr-e2e.example.com"
TOML
env -u CLAUDE_CODE_OAUTH_TOKEN -u ANTHROPIC_API_KEY -u GITHUB_TOKEN \
  "$src/target/debug/ofrd" --config "$work/ofrd.toml" > "$work/ofrd.log" 2>&1 &
for _ in $(seq 50); do [ -S "$work/ofrd.sock" ] && break; sleep 0.2; done
cd "$here/.."
OFR_SOCKET="$work/ofrd.sock" npx vite --host 127.0.0.1 --port "$port" --strictPort > "$work/vite.log" 2>&1 &
for _ in $(seq 50); do curl -sf "http://127.0.0.1:$port/" >/dev/null && break; sleep 0.2; done
echo "ofrd: $work/ofrd.log · control centre: http://127.0.0.1:$port · factory: $work/factories/demo"
