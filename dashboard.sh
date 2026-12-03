#!/usr/bin/env bash
# Open the live benchmark dashboard (default http://localhost:9999).
#
#   ./dashboard.sh                                   # local: random key, opens your browser unlocked
#   DASHBOARD_KEY=secret ./dashboard.sh              # fixed key (share it with people who may start runs)
#   DASHBOARD_HOST=0.0.0.0 DASHBOARD_KEY=… ./dashboard.sh   # listen on all interfaces (prefer a reverse proxy)
set -euo pipefail
cd "$(dirname "$0")"
# Laravel Rust/Go need an APP_KEY. Keep it in a local, git-ignored .env.
grep -qs '^BENCH_APP_KEY=' .env || echo "BENCH_APP_KEY=base64:$(openssl rand -base64 32)" >> .env
PORT=${DASHBOARD_PORT:-9999}
export DASHBOARD_KEY=${DASHBOARD_KEY:-$(openssl rand -base64 18 | tr '+/' '-_' | tr -d '=')}
if [ -t 1 ] && [ -z "${NO_BROWSER:-}" ]; then
  ( sleep 1; open "http://localhost:$PORT/#key=$DASHBOARD_KEY" 2>/dev/null || xdg-open "http://localhost:$PORT/#key=$DASHBOARD_KEY" 2>/dev/null || true ) &
fi
echo "Access key for Start/Stop: $DASHBOARD_KEY"
exec node dashboard/server.mjs
