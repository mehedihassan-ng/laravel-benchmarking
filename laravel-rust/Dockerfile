# syntax=docker/dockerfile:1.7
# Laravel Rust (beta) — release build, same profile Laravel used in its benchmark.
FROM rust:1.99-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY . .
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/build \
    CARGO_TARGET_DIR=/usr/local/cargo/build/target cargo build --release \
    && cp /usr/local/cargo/build/target/release/laravel-rust-skeleton /server

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /server /app/server
COPY public /app/public
COPY resources /app/resources
COPY storage /app/storage
ENV APP_ENV=production \
    APP_DEBUG=false \
    LOG_LEVEL=warning \
    SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8000 \
    DB_CONNECTION=postgres \
    SESSION_DRIVER=cookie \
    CACHE_STORE=memory \
    QUEUE_CONNECTION=sync
EXPOSE 8000
CMD ["/app/server"]
