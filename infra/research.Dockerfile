FROM node:22-bookworm-slim AS builder
WORKDIR /workspace
COPY package*.json ./
COPY apps ./apps
COPY packages ./packages
COPY services/api-gateway/research ./services/api-gateway/research
RUN npm ci --include=dev --no-audit --no-fund && node services/api-gateway/research/build.mjs
RUN cd services/api-gateway/research && npm ci --omit=dev --no-audit --no-fund

FROM mongo:7.0.24-jammy
COPY --from=builder /usr/local/bin/node /usr/local/bin/node
WORKDIR /srv
COPY --from=builder /workspace/services/api-gateway/research ./research
COPY --from=builder /workspace/.demo/research-web ./public
COPY infra/research.mjs ./server.mjs
ENV HOSTED_RESEARCH=true NODE_ENV=production MONGOMS_SYSTEM_BINARY=/usr/bin/mongod MONGOMS_RUNTIME_DOWNLOAD=false HOME=/tmp
USER 10001
ENTRYPOINT ["node","server.mjs"]
