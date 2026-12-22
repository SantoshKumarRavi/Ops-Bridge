#!/bin/bash
set -euo pipefail
export RABBITMQ_URL=amqp://guest:guest@127.0.0.1:5672/%2F
export NATS_URL=nats://127.0.0.1:4222
export REDIS_URL=redis://127.0.0.1:6379/2
cd /tmp
rabbitmq-server &
rabbit=$!
nats-server -a 127.0.0.1 &
nats=$!
redis-server --bind 127.0.0.1 --save "" --maxmemory 24mb --maxmemory-policy allkeys-lru &
cache=$!
uvicorn hosted_labs:app --app-dir /lab --host 0.0.0.0 --port "$PORT" --no-access-log &
web=$!
trap 'kill -TERM "$rabbit" "$cache" "$nats" "$web" 2>/dev/null || true' EXIT
trap 'exit 0' TERM INT
wait -n
exit 1
