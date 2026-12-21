FROM node:24-bookworm-slim AS frontend
WORKDIR /ui
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm ci --include=dev --no-audit --no-fund
ENV VITE_API_URL=/api/v1 VITE_OPERATIONS_DASHBOARD_URL=https://santoshkumarravi.github.io/Ops-Bridge/
RUN npm run build --workspace apps/integration-console

FROM gradle:8.12-jdk21 AS server
WORKDIR /workspace
COPY services/integration-service/settings.gradle services/integration-service/build.gradle ./
COPY services/integration-service/src ./src
COPY --from=frontend /ui/apps/integration-console/dist ./src/main/resources/static
RUN gradle --no-daemon bootJar

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=server /workspace/build/libs/*.jar app.jar
ENV APP_ENV=production PUBLIC_CONNECTOR_CATALOG=true MANAGEMENT_ENDPOINTS_WEB_EXPOSURE_INCLUDE=health
USER 10001
ENTRYPOINT ["java","-Xmx220m","-XX:+UseSerialGC","-XX:ActiveProcessorCount=1","-XX:TieredStopAtLevel=1","-jar","/app/app.jar"]
