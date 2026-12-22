#!/usr/bin/env bash
set -euo pipefail
python manage.py migrate --noinput
python manage.py shell -c 'from django.db import connection; connection.cursor().execute("CREATE TABLE IF NOT EXISTS portfolio_uploads (name text PRIMARY KEY, body bytea NOT NULL CHECK (octet_length(body) <= 65536))")'
gunicorn config.wsgi:application --bind 127.0.0.1:8001 --workers 1 --threads 3 --timeout 90 &
api=$!
stream_pids=()
if [[ -n "${OPSBRIDGE_KAFKA_JSON:-}" ]]; then
  python -m uvicorn app:app --app-dir /stream/services/event-consumer --host 127.0.0.1 --port 8092 --no-access-log &
  stream_pids+=("$!")
  celery -A config beat --schedule /tmp/portfolio-schedule --loglevel=WARNING &
  stream_pids+=("$!")
fi
celery -A config worker --pool=solo --without-gossip --without-mingle --loglevel=WARNING &
worker=$!
node /gateway/src/server.js &
gateway=$!
trap 'kill -TERM "$api" "$worker" "$gateway" "${stream_pids[@]}" 2>/dev/null || true' EXIT
trap 'exit 0' TERM INT
wait -n
exit 1
