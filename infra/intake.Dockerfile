FROM node:24-bookworm-slim AS ui
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm ci --include=dev --no-audit --no-fund
ENV HOSTED_INTAKE=true NEXT_PUBLIC_API_URL=/api/v1 NEXT_TELEMETRY_DISABLED=1 NG_CLI_ANALYTICS=false
RUN npm run build --workspace apps/worker-portal
RUN npm run build --workspace apps/compliance-console -- --base-href /review/

FROM node:24-bookworm-slim AS gateway
WORKDIR /gateway
COPY services/api-gateway/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY services/api-gateway/src ./src

FROM python:3.12-slim-bookworm
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=gateway /usr/local/bin/node /usr/local/bin/node
COPY --from=gateway /gateway /gateway
COPY services/compliance-api/requirements-test.txt ./
RUN pip install --no-cache-dir -r requirements-test.txt gunicorn dj-database-url "psycopg[binary]"
COPY services/event-consumer/requirements.txt /tmp/consumer.txt
RUN pip install --no-cache-dir -r /tmp/consumer.txt
COPY services/event-consumer/*.py /stream/services/event-consumer/
COPY packages/contracts/events /stream/packages/contracts/events
COPY infra/hosted_kafka.py /app/hosted_kafka.py
COPY services/compliance-api/ ./
COPY --from=ui /workspace/apps/worker-portal/out /srv/worker
COPY --from=ui /workspace/apps/compliance-console/dist/compliance-console/browser /srv/review
COPY infra/intake-start.sh /start.sh
ENV APP_ENV=production NODE_ENV=production HOSTED_INTAKE=true DJANGO_SETTINGS_MODULE=config.portfolio_settings PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 COMPLIANCE_SERVICE_URL=http://127.0.0.1:8001
RUN install -d -o 10001 -m 700 /home/intake
ENV HOME=/home/intake PYTHONPATH=/app
USER 10001
CMD ["bash","/start.sh"]
