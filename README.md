# Laravel PHP vs Laravel Rust vs Laravel Go vs NestJS

Same API, same data, same hardware budget, four frameworks:

| App | Stack | Port |
|---|---|---|
| `laravel-php/` | Laravel 13, Eloquent, Octane + FrankenPHP, PHP 8.5, 4 workers | 8001 |
| `laravel-rust/` | Laravel Rust 0.1 (beta, released 2026-12-01), release build, thin LTO | 8002 |
| `laravel-go/` | Laravel Go 0.1 (beta, released 2026-12-02), `CGO_ENABLED=0` static build | 8003 |
| `nestjs/` | NestJS 11, Fastify adapter, TypeORM, Node 24 | 8004 |

The Rust and Go apps are the official skeletons (`github.com/laravel/rust`, `github.com/laravel/go`, branch `0.x`) with benchmark routes added. Everything runs in Docker, so you don't need Rust, Go, PHP 8.5 or Node installed locally (Node is only used for `report.mjs`).

## Endpoints (identical in every app)

| Endpoint | What it measures |
|---|---|
| `GET /up` | Health check |
| `GET /api/v1/ping` | Raw framework overhead: route + tiny JSON |
| `GET /api/v1/json` | Serialization: 50 in-memory objects, no DB |
| `GET /api/v1/chirps?page=N` | ORM: paginate 50 rows, eager-load author, count query |
| `GET /api/v1/chirps/{id}` | ORM: find by id + author, 404 when missing |

The chirps endpoints copy Laravel's own 2026 framework benchmark (10 authors, 200 chirps, 50 per page). Data lives in `db/init.sql` and loads into Postgres 17 when the container is first created.

## Run it

```bash
./bench.sh                              # all apps, all endpoints (~15 min)
./bench.sh laravel-rust laravel-go      # some apps
VUS=128 DURATION=60s ./bench.sh         # heavier run
ENDPOINTS="ping mixed" ./bench.sh       # some endpoints
```

For each app, `bench.sh`:

1. Starts that app alone, pinned to core 0 (1 GiB), next to Postgres on cores 1-2
2. Waits for `/up` and smoke-tests every endpoint
3. For each endpoint, runs a 10 s warm-up, then a k6 run (64 VUs, 30 s by default)
4. Records memory after load and image size, then stops the app

Results go to `results/raw/*.json` and `results/summary.md`.

## Watch it live

```bash
./dashboard.sh        # opens http://localhost:9999, already unlocked for you
```

Each browser gets a name automatically (Nagorik-01, Nagorik-02, …), and you can edit it. Pick frameworks and endpoints, then press **Start**. The frameworks run one at a time, in order. A run started from a terminal with `./bench.sh` shows up in the page too.

- **One run at a time.** While a run is going, Start is locked for everyone. A banner says who started it, when, and roughly how long is left. Everyone else watches it live.
- **Watching is open; controlling needs a key.** Anyone with the link can watch. Start and Stop need the access key, which `dashboard.sh` prints. After 10 wrong keys in a minute, the server refuses keys for a minute.
- **Progress**: a grid of frameworks against endpoints, showing waiting, warming up, measuring, or done with its req/s.
- **Now running**: live req/s, p50/p95 latency, errors, app CPU (out of 1 core) and memory, a req/s chart, and an app vs Postgres CPU chart.
- **Race**: each framework's req/s second by second on one endpoint, overlaid.
- **Results**: bars per endpoint with the multiple of Laravel PHP, plus a table. **Results PNG** saves a compact results image ready to share, with title, date, who ran it, settings and machine.
- **📸 Full screenshot**: appears in the header once a run has finished. It saves the whole report page as one PNG: run info (who, when, settings, machine), progress, race, results, history and tech stack. Controls, log and empty sections are left out. Works in Chrome, Edge and Firefox.
- **History**: the last 10 finished runs (including stopped or failed ones that measured something). Click **View** to see a past run's results, race and PNG while the live run continues.
- **Tech stack & method**: framework, server and ORM versions for each app, read from the lockfiles and Dockerfiles, plus the test machine and the method.

Live numbers come from k6's REST API, polled once a second, and `docker stats`. k6 doesn't log every request, so watching doesn't slow the benchmark down. Runs are saved in `results/history/` and the live charts in `results/live/series.json`, so both survive a restart.

## Host it for your team

Use a Linux server with Docker, Node 22+ and at least 4 CPUs (8+ is better). `bench.sh` pins cores automatically: the app gets core 0, Postgres gets cores 1–2, and k6 gets the rest.

```bash
# 1. Copy this folder to the server, e.g. /opt/laravel-bench, then build once
cd /opt/laravel-bench && docker compose build

# 2. Run the dashboard as a service (edit User, paths and DASHBOARD_KEY first)
sudo cp deploy/benchmark-dashboard.service /etc/systemd/system/
sudo systemctl enable --now benchmark-dashboard

# 3. Put HTTPS in front: Caddy (deploy/Caddyfile) or nginx (deploy/nginx.conf)
```

Share the URL with the team. Give the `DASHBOARD_KEY` only to people who should start runs.

Security notes:

- The dashboard listens on `127.0.0.1` by default. Expose it only through the reverse proxy.
- The four apps (ports 8001–8004) and the k6 control API (6565) bind to `127.0.0.1` only. k6's API can change a running test, so it must never be public.
- The page sends a strict Content-Security-Policy and refuses to be framed. The server only accepts fixed framework and endpoint names and caps VUs at 256 (fixed in code; `DASHBOARD_MAX_VUS` can only lower it) and durations (run ≤ 10 min, warm-up ≤ 2 min).
- Anyone with the key can tie up the server's CPU for the length of a run. That is the point of the tool, so share the key with care.

To poke an app by hand (run `./bench.sh` or `./dashboard.sh` once first; it creates `.env` with the app key):

```bash
docker compose up -d laravel-go
curl localhost:8003/api/v1/chirps?page=2
```

## Fairness notes

- Only one app runs at a time, so they never compete for CPU.
- Every app gets the same CPU and memory limits: 1 core and 1 GiB (`APP_CPUSET`, `APP_CPUS` and `APP_MEM` override them).
- Every app uses a database pool of 20 connections. PHP holds one connection per Octane worker.
- Each container is pinned to its own cores: app on core 0, Postgres on cores 1-2, k6 on the rest. `bench.sh` sizes this from Docker's CPU count, and needs at least 4. Override with `APP_CPUSET`, `DB_CPUSET` and `K6_CPUSET`. With 3 cores, k6 was the bottleneck: it hit 300% CPU while Laravel Rust sat at 78%.
- On a laptop, background apps and thermal throttling still add noise, so treat differences under 10% as noise. Run on a dedicated Linux box for numbers you publish.
- Laravel's published result (Laravel Rust about 18x Laravel PHP) came from Laravel Cloud, with 1 vCPU instances and MySQL 8.4. This repo uses Postgres and local Docker, so expect different absolute numbers.
- Laravel Rust and Laravel Go are 0.x betas, so their APIs and performance may change before 1.0.
