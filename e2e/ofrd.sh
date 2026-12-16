#!/usr/bin/env bash
# (Re)start the intent checks' ofrd with the secrets in $E2E_DIR/secrets.env in
# its environment: what `ofrd-service restart` does after `ofrd-service secret set`.
set -euo pipefail
src="${OFR_SRC:?set OFR_SRC to an open-factory-runtime checkout}"
work="${E2E_DIR:-/tmp/ofr-e2e}"
pkill -f "ofrd --config $work/ofrd.toml" 2>/dev/null || true
for _ in $(seq 50); do pgrep -f "ofrd --config $work/ofrd.toml" >/dev/null || break; sleep 0.2; done
touch "$work/secrets.env"
(
  # Only what secrets.env holds, never the caller's own credentials.
  unset CLAUDE_CODE_OAUTH_TOKEN ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN GITHUB_TOKEN
  set -a
  # shellcheck disable=SC1091
  . "$work/secrets.env"
  set +a
  exec "$src/target/debug/ofrd" --config "$work/ofrd.toml"
) >> "$work/ofrd.log" 2>&1 &
for _ in $(seq 100); do
  curl -sf --unix-socket "$work/ofrd.sock" http://ofrd/v1/version >/dev/null 2>&1 && exit 0
  sleep 0.2
done
echo "ofrd did not start; see $work/ofrd.log" >&2
exit 1
