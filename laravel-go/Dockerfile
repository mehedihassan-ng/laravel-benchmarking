# syntax=docker/dockerfile:1.7
# Laravel Go (beta) — static production build.
FROM golang:1.27 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /server .

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /server /app/server
COPY public /app/public
COPY storage /app/storage
ENV APP_ENV=production \
    APP_DEBUG=false \
    LOG_LEVEL=warning \
    SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8000 \
    SESSION_DRIVER=cookie \
    CACHE_STORE=memory \
    QUEUE_CONNECTION=sync
EXPOSE 8000
CMD ["/app/server"]
