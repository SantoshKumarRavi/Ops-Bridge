#!/bin/bash
set -euo pipefail
cd /opt/monitor
umask 077
test "${#PORTFOLIO_PASSWORD}" -ge 16
printf 'demo:%s\n' "$(printf '%s\n' "$PORTFOLIO_PASSWORD" | openssl passwd -apr1 -stdin)" > /tmp/viewers
unset PORTFOLIO_PASSWORD
export GF_SERVER_ROOT_URL="https://$RENDER_EXTERNAL_HOSTNAME/"
export GF_SECURITY_SECRET_KEY="$(openssl rand -hex 32)"
pids=()
trap 'kill -TERM "${pids[@]}" 2>/dev/null || true' EXIT
trap 'exit 0' INT TERM
mailpit --listen 127.0.0.1:8025 --smtp 127.0.0.1:1025 --max 20 &
pids+=("$!")
alertmanager --config.file=alerts.yml --web.listen-address=127.0.0.1:9093 --cluster.listen-address= --storage.path=/tmp/alerts &
pids+=("$!")
otelcol-contrib --config=otel.yml &
pids+=("$!")
prometheus --config.file=prom.yml --web.listen-address=127.0.0.1:9090 --storage.tsdb.path=/tmp/metrics --storage.tsdb.retention.time=2h --storage.tsdb.retention.size=64MB &
pids+=("$!")
(cd /usr/share/grafana && exec /run.sh) &
pids+=("$!")
nginx -c /opt/monitor/nginx.conf &
pids+=("$!")
curl --fail --retry 10 --retry-delay 2 --retry-connrefused -H "Content-Type: application/json" http://127.0.0.1:4318/v1/metrics -d '{"resourceMetrics":[{"scopeMetrics":[{"metrics":[{"name":"opsbridge_demo_check","gauge":{"dataPoints":[{"asDouble":1,"timeUnixNano":"'$(date +%s)'000000000"}]}}]}]}]}'
wait -n
exit 1
