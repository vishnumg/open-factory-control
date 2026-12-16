#!/usr/bin/env bash
# Start a fresh ofrd and the control centre for the intent checks.
#
#   OFR_SRC=~/open-factory-runtime e2e/start.sh
#
# ofrd runs from OFR_SRC's debug build with the conformance suite's stub
# harness (`stub-claude`), so tasks run in Docker in seconds without a real
# Claude login. Its environment starts with no secrets; the checks add each
# one to $E2E_DIR/secrets.env with ofr's scripts/ofrd-service and restart
# ofrd (e2e/ofrd.sh), as a person
# would after the UI says it is missing. The ingress listens on 127.0.0.1:8099 behind a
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
# Nothing in its environment: the checks add secrets as a person would.
OFR_SRC="$src" E2E_DIR="$work" "$here/ofrd.sh"
cd "$here/.."
OFR_SOCKET="$work/ofrd.sock" npx vite --host 127.0.0.1 --port "$port" --strictPort > "$work/vite.log" 2>&1 &
for _ in $(seq 50); do curl -sf "http://127.0.0.1:$port/" >/dev/null && break; sleep 0.2; done
echo "ofrd: $work/ofrd.log · control centre: http://127.0.0.1:$port · factory: $work/factories/demo"
