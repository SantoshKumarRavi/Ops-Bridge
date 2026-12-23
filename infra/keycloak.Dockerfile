FROM golang:1.25-alpine AS proxy
COPY infra/keycloak/hosted-proxy.go /src/proxy.go
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /keycloak-proxy /src/proxy.go
FROM quay.io/keycloak/keycloak:26.8.4 AS keycloak
ENV KC_DB=postgres KC_HEALTH_ENABLED=true KC_CACHE=local
RUN /opt/keycloak/bin/kc.sh build
FROM quay.io/keycloak/keycloak:26.8.4
COPY --from=keycloak /opt/keycloak/ /opt/keycloak/
COPY --chown=1000:0 infra/keycloak/hosted-realm.json /opt/keycloak/data/import/opsbridge-realm.json
COPY --from=proxy /keycloak-proxy /opt/keycloak/keycloak-proxy
ENV KC_DB=postgres KC_DB_POOL_INITIAL_SIZE=1 KC_DB_POOL_MIN_SIZE=1 KC_DB_POOL_MAX_SIZE=5 KC_HEALTH_ENABLED=true KC_CACHE=local KC_HTTP_ENABLED=true KC_HTTP_HOST=127.0.0.1 KC_HTTP_PORT=8080 KC_HTTP_MANAGEMENT_HOST=127.0.0.1 KC_HOSTNAME=https://opsbridge-auth.onrender.com KC_PROXY_HEADERS=xforwarded KC_PROXY_TRUSTED_ADDRESSES=127.0.0.1 JAVA_OPTS_KC_HEAP="-Xms96m -Xmx210m" JAVA_OPTS_APPEND="-XX:ActiveProcessorCount=1 -XX:-UseG1GC -XX:+UseSerialGC -XX:MaxMetaspaceSize=180m -XX:ReservedCodeCacheSize=32m"
ENTRYPOINT ["/opt/keycloak/keycloak-proxy"]
