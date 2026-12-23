FROM node:24-bookworm-slim AS node
RUN mkdir /node-libs && cp -L /usr/lib/x86_64-linux-gnu/libstdc++.so.6 /usr/lib/x86_64-linux-gnu/libgcc_s.so.1 /node-libs/
FROM quay.io/keycloak/keycloak:26.8.4 AS keycloak
ENV KC_DB=dev-file KC_HEALTH_ENABLED=true KC_CACHE=local
RUN /opt/keycloak/bin/kc.sh build
FROM quay.io/keycloak/keycloak:26.8.4
COPY --from=keycloak /opt/keycloak/ /opt/keycloak/
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /node-libs/ /opt/node-libs/
ENV LD_LIBRARY_PATH=/opt/node-libs
COPY --chown=1000:0 infra/keycloak/hosted-realm.json /opt/keycloak/data/import/opsbridge-realm.json
COPY --chown=1000:0 infra/keycloak/hosted-proxy.mjs /opt/keycloak/hosted-proxy.mjs
ENV KC_DB=dev-file KC_HEALTH_ENABLED=true KC_CACHE=local KC_HTTP_ENABLED=true KC_HTTP_HOST=127.0.0.1 KC_HTTP_PORT=8080 KC_HTTP_MANAGEMENT_HOST=127.0.0.1 KC_HOSTNAME=https://opsbridge-auth.onrender.com KC_PROXY_HEADERS=xforwarded KC_PROXY_TRUSTED_ADDRESSES=127.0.0.1 JAVA_OPTS_KC_HEAP="-Xms96m -Xmx210m" JAVA_OPTS_APPEND="-XX:ActiveProcessorCount=1 -XX:+UseSerialGC -XX:MaxMetaspaceSize=180m -XX:ReservedCodeCacheSize=32m"
ENTRYPOINT ["/usr/local/bin/node","/opt/keycloak/hosted-proxy.mjs"]
