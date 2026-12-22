FROM node:24-alpine AS frontend
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm ci --include=dev --no-audit --no-fund
ENV VITE_API_URL=/api/v1 VITE_HOSTED_WORKFLOWS=true
RUN npm run build --workspace apps/operations-dashboard

FROM python:3.12-slim-trixie
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 APP_ENV=production DEFAULT_LLM_PROVIDER=mock AGENT_MEMORY_BACKEND=postgres
COPY services/ai-runtime/requirements-portfolio.txt .
RUN --mount=type=cache,target=/root/.cache/pip pip install --timeout 120 -r requirements-portfolio.txt
COPY services/ai-runtime/app ./app
COPY --from=frontend /workspace/apps/operations-dashboard/dist /opt/portfolio
USER 10001
CMD ["sh", "-c", "export DATABASE_URL=\"${OPSBRIDGE_NEON_URL:?Neon connection required}\" && exec uvicorn app.portfolio:app --host 0.0.0.0 --port ${PORT:-10000}"]
