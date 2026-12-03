# Benchmark results

Each app: 1 vCPU, 1 GiB, same Postgres 17. k6 closed loop, 64 VUs, 30s per endpoint after warm-up.

## Requests per second (higher is better)

| Endpoint | laravel-php | laravel-rust | laravel-go | nestjs |
|---|---:|---:|---:|---:|
| GET /api/v1/ping (hello-world JSON) | 3,296 | 145,936 (44.3x) | 56,498 (17.1x) | 114,915 (34.9x) |
| GET /api/v1/json (50 objects, no DB) | 3,086 | 61,188 (19.8x) | 22,549 (7.3x) | 44,502 (14.4x) |
| GET /api/v1/chirps?page=N (paginated + author) | 298 | 10,544 (35.4x) | 4,398 (14.8x) | 1,913 (6.4x) |
| GET /api/v1/chirps/{id} (single row + author) | 1,817 | 31,202 (17.2x) | 18,550 (10.2x) | 12,137 (6.7x) |
| Mixed (Laravel's official 50/20/10/20 mix) | 357 | 12,185 (34.2x) | 5,177 (14.5x) | 2,284 (6.4x) |

(Nx) = multiple of Laravel PHP on the same endpoint.

## Latency p50 / p99 in ms (lower is better)

| Endpoint | laravel-php | laravel-rust | laravel-go | nestjs |
|---|---:|---:|---:|---:|
| GET /api/v1/ping (hello-world JSON) | 17.7 / 41.0 | 0.4 / 1.6 | 0.9 / 2.7 | 0.5 / 1.7 |
| GET /api/v1/json (50 objects, no DB) | 19.7 / 40.7 | 1.0 / 1.8 | 2.8 / 5.1 | 1.4 / 2.8 |
| GET /api/v1/chirps?page=N (paginated + author) | 213.8 / 244.9 | 6.1 / 7.3 | 13.6 / 31.0 | 29.1 / 54.4 |
| GET /api/v1/chirps/{id} (single row + author) | 34.7 / 49.0 | 2.0 / 2.7 | 3.0 / 9.0 | 4.9 / 14.6 |
| Mixed (Laravel's official 50/20/10/20 mix) | 179.1 / 211.3 | 5.5 / 6.6 | 11.7 / 27.3 | 24.2 / 48.0 |

## Footprint

| | laravel-php | laravel-rust | laravel-go | nestjs |
|---|---:|---:|---:|---:|
| Memory after load | 102.7MiB | 27.77MiB | 25.67MiB | 102.5MiB |
| Docker image size | 935 MB | 186 MB | 191 MB | 436 MB |
