FROM node:24-alpine AS frontend
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm ci --include=dev --no-audit --no-fund
ENV VITE_API_URL=/api/v1 VITE_HOSTED_WORKFLOWS=true
RUN npm run build --workspace apps/operations-dashboard

FROM postgres:18-trixie AS tools
RUN mkdir /tools && cd /usr/lib/postgresql/18/bin && cp pg_dump pg_restore /tools && \
    ldd pg_dump pg_restore | awk '/=> \// {print $3}' | sort -u | xargs -I{} cp -L {} /tools/

FROM python:3.12-slim-trixie
COPY --from=tools /tools /tools
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 APP_ENV=production DEFAULT_LLM_PROVIDER=mock AGENT_MEMORY_BACKEND=postgres
COPY services/ai-runtime/requirements-portfolio.txt .
RUN --mount=type=cache,target=/root/.cache/pip pip install --timeout 120 -r requirements-portfolio.txt
COPY services/ai-runtime/app ./app
COPY --from=frontend /workspace/apps/operations-dashboard/dist /opt/portfolio
COPY infra/portfolio-copy.py /tools/copy_db.py
USER 10001
CMD ["sh", "-c", "python /tools/copy_db.py && exec uvicorn app.portfolio:app --host 0.0.0.0 --port ${PORT:-10000}"]
