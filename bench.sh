#!/usr/bin/env bash
# Run the benchmark: one app at a time, same CPU/memory budget, same database.
#
#   ./bench.sh                         # all apps, all endpoints
#   ./bench.sh laravel-go nestjs       # only some apps
#   VUS=128 DURATION=60s ./bench.sh    # heavier run
#   ENDPOINTS="ping mixed" ./bench.sh  # only some endpoints
#
# Watch it live: ./dashboard.sh (opens http://localhost:9999).
set -euo pipefail
cd "$(dirname "$0")"

APPS=("${@:-laravel-php laravel-rust laravel-go nestjs}")
read -r -a APPS <<<"${APPS[*]}"
ENDPOINTS=(${ENDPOINTS:-ping json chirps chirp mixed})
VUS=${VUS:-64}
DURATION=${DURATION:-30s}
WARMUP=${WARMUP:-10s}
RUN_BY=${RUN_BY:-terminal (${USER:-?})}
STARTED=$(date +%s)

# Pin each container to its own cores, sized to this machine:
#   app -> core 0 · Postgres -> next 1-2 cores · k6 -> everything left.
NCPU=$(docker info --format '{{.NCPU}}')
if [ "$NCPU" -lt 4 ]; then
  echo "Need at least 4 CPUs for Docker (have $NCPU): 1 app, 1 Postgres, 2+ k6." >&2
  exit 1
fi
if [ "$NCPU" -ge 6 ]; then DB_DEFAULT="1,2"; K6_FIRST=3; else DB_DEFAULT="1"; K6_FIRST=2; fi
export APP_CPUSET=${APP_CPUSET:-0}
export DB_CPUSET=${DB_CPUSET:-$DB_DEFAULT}
export K6_CPUSET=${K6_CPUSET:-$K6_FIRST-$((NCPU - 1))}
K6_CORES=$((NCPU - K6_FIRST))

# Laravel Rust/Go need an APP_KEY. Keep it in a local, git-ignored .env.
grep -qs '^BENCH_APP_KEY=' .env || echo "BENCH_APP_KEY=base64:$(openssl rand -base64 32)" >> .env

mkdir -p results/raw results/live
STATUS=results/live/status.json

# Publish progress for the live dashboard: status <phase> [app] [endpoint]
status() {
  local apps eps
  apps=$(printf '"%s",' "${APPS[@]}")
  eps=$(printf '"%s",' "${ENDPOINTS[@]}")
  printf '{"phase":"%s","app":"%s","endpoint":"%s","apps":[%s],"endpoints":[%s],"vus":%s,"duration":"%s","warmup":"%s","since":%s,"started":%s,"pid":%s,"by":"%s","k6_cores":%s}\n' \
    "$1" "${2:-}" "${3:-}" "${apps%,}" "${eps%,}" "$VUS" "$DURATION" "$WARMUP" "$(date +%s)" "$STARTED" "$$" \
    "$(printf '%s' "$RUN_BY" | tr -d '"\\' | cut -c1-40)" "$K6_CORES" > "$STATUS.tmp"
  mv "$STATUS.tmp" "$STATUS"
}
FINAL=failed
trap 'FINAL=stopped; exit 130' INT TERM
trap '[ "$FINAL" = done ] || status "$FINAL"' EXIT

# k6 with its REST API on 127.0.0.1:6565 (host only — it can control the test),
# which the dashboard polls for live numbers.
k6() {
  docker compose run --rm --no-deps -T -p 127.0.0.1:6565:6565 k6 run -q --address 0.0.0.0:6565 "$@"
}

status building
docker compose build "${APPS[@]}"
docker compose up -d --wait postgres

for app in "${APPS[@]}"; do
  echo "=== $app ==="
  status starting "$app"
  docker compose stop laravel-php laravel-rust laravel-go nestjs >/dev/null 2>&1 || true
  docker compose up -d "$app"

  # Wait for the health check (all apps expose /up).
  for i in $(seq 1 60); do
    if docker compose run --rm --no-deps -T --entrypoint sh k6 -c "wget -qO- http://$app:8000/up" >/dev/null 2>&1; then break; fi
    [ "$i" = 60 ] && { echo "$app did not become healthy"; docker compose logs --tail 50 "$app"; exit 1; }
    sleep 1
  done

  # Smoke test: every endpoint must answer 200 before we measure anything.
  for url in /api/v1/ping /api/v1/json "/api/v1/chirps?page=2" /api/v1/chirps/7; do
    docker compose run --rm --no-deps -T --entrypoint sh k6 -c "wget -qO /dev/null http://$app:8000$url" \
      || { echo "$app failed smoke test on $url"; docker compose logs --tail 50 "$app"; exit 1; }
  done

  for ep in "${ENDPOINTS[@]}"; do
    # Warm-up (JIT, opcache, connection pools) — not recorded.
    status warmup "$app" "$ep"
    k6 --no-summary -e BASE_URL="http://$app:8000" -e ENDPOINT="$ep" -e NAME="warmup" -e VUS="$VUS" -e DURATION="$WARMUP" \
      /scripts/bench.js >/dev/null 2>&1 || true
    status run "$app" "$ep"
    k6 -e BASE_URL="http://$app:8000" -e ENDPOINT="$ep" -e NAME="$app" -e VUS="$VUS" -e DURATION="$DURATION" \
      /scripts/bench.js 2>/dev/null
  done

  # Memory after load.
  cid=$(docker compose ps -q "$app")
  docker stats --no-stream --format '{"app":"'"$app"'","mem":"{{.MemUsage}}"}' "$cid" > "results/raw/$app-memory.json"
  # Image size.
  docker image inspect "laravel-bench-$app" --format '{"app":"'"$app"'","image_bytes":{{.Size}}}' > "results/raw/$app-image.json"

  docker compose stop "$app" >/dev/null
done

rm -f results/raw/warmup-*.json
node report.mjs
FINAL=done
status done
