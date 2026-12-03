# Laravel 13 on Octane + FrankenPHP (PHP 8.5) — the setup Laravel used in its
# own 2026 framework benchmark.
FROM dunglas/frankenphp:php8.5

RUN install-php-extensions pdo_pgsql pcntl opcache zip

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

WORKDIR /app
COPY . .

RUN composer install --no-dev --optimize-autoloader --no-interaction --no-progress \
    && cp -n .env.example .env \
    && php artisan key:generate --force \
    && php artisan config:clear

ENV APP_ENV=production \
    APP_DEBUG=false \
    LOG_CHANNEL=stderr \
    LOG_LEVEL=warning \
    SESSION_DRIVER=array \
    CACHE_STORE=array \
    DB_CONNECTION=pgsql \
    OCTANE_SERVER=frankenphp \
    OCTANE_WORKERS=4

EXPOSE 8000

CMD php artisan config:cache && php artisan route:cache \
    && exec php artisan octane:frankenphp --host=0.0.0.0 --port=8000 --workers=${OCTANE_WORKERS} --max-requests=10000
