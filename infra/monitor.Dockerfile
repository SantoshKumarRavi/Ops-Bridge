FROM prom/prometheus:v3.2.1 AS prom
FROM prom/alertmanager:v0.35.0 AS alert
FROM axllent/mailpit:v1.27.4 AS mail
FROM otel/opentelemetry-collector-contrib:0.121.0 AS otel
FROM grafana/grafana:latest
USER root
RUN apk add --no-cache nginx openssl curl bash
COPY --from=prom /bin/prometheus /usr/local/bin/prometheus
COPY --from=alert /bin/alertmanager /usr/local/bin/alertmanager
COPY --from=mail /mailpit /usr/local/bin/mailpit
COPY --from=otel /otelcol-contrib /usr/local/bin/otelcol-contrib
COPY infra/observability/hosted/ /opt/monitor/
ENV GOMAXPROCS=1 GF_SERVER_HTTP_ADDR=127.0.0.1 GF_SERVER_HTTP_PORT=3000 GF_PATHS_PROVISIONING=/opt/monitor/provisioning GF_DASHBOARDS_DEFAULT_HOME_DASHBOARD_PATH=/opt/monitor/dashboards/host.json GF_AUTH_ANONYMOUS_ENABLED=true GF_AUTH_ANONYMOUS_ORG_ROLE=Viewer GF_AUTH_DISABLE_LOGIN_FORM=true GF_AUTH_BASIC_ENABLED=false GF_SECURITY_DISABLE_INITIAL_ADMIN_CREATION=true GF_ANALYTICS_REPORTING_ENABLED=false GF_ANALYTICS_CHECK_FOR_UPDATES=false GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES=false GF_PLUGINS_PREINSTALL_DISABLED=true GF_USERS_ALLOW_SIGN_UP=false GF_LOG_LEVEL=warn
USER 472
ENTRYPOINT ["bash","/opt/monitor/start.sh"]
