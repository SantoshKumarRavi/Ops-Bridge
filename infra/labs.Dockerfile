FROM nats:2-alpine AS nats
USER root
RUN cp "$(command -v nats-server)" /nats-copy
FROM amazon/dynamodb-local:latest AS dynamodb
FROM mysql:8.4 AS mysql
RUN mkdir -p /mysql-runtime/bin /mysql-runtime/lib /mysql-runtime/share /mysql-runtime/plugin && \
    cp "$(command -v mysqld)" /mysql-runtime/bin/ && \
    messages="$(find /usr -type f -path '*/english/errmsg.sys' -print -quit)" && \
    if [ -n "$messages" ]; then cp -a "$(dirname "$(dirname "$messages")")/." /mysql-runtime/share/; fi && \
    plugins="$(find /usr -type d -path '*/mysql/plugin' -print -quit)" && \
    if [ -n "$plugins" ]; then cp -a "$plugins/." /mysql-runtime/plugin/; fi && \
    ldd "$(command -v mysqld)" | awk '/=> \// {print $3}' | grep -vE '/(libc\.so|libm\.so|libpthread\.so|libdl\.so|librt\.so|ld-linux)' | xargs -I{} cp -L {} /mysql-runtime/lib/
FROM memgraph/memgraph:latest AS memgraph
USER root
RUN mkdir -p /memgraph-runtime/bin /memgraph-runtime/lib && \
    cp /usr/lib/memgraph/memgraph /memgraph-runtime/bin/ && \
    ldd /usr/lib/memgraph/memgraph | awk '/=> \// {print $3}' | grep -vE '/(libc\.so|libm\.so|libpthread\.so|libdl\.so|librt\.so|ld-linux)' | xargs -I{} cp -L {} /memgraph-runtime/lib/
FROM docker.elastic.co/elasticsearch/elasticsearch:8.17.2 AS elastic
FROM rabbitmq:4
USER root
COPY --from=nats /nats-copy /usr/local/bin/nats-server
COPY --from=dynamodb /home/dynamodblocal /opt/dynamodb
COPY --from=mysql /mysql-runtime /opt/mysql
COPY --from=memgraph /memgraph-runtime /opt/memgraph
COPY --from=elastic --chown=rabbitmq:rabbitmq /usr/share/elasticsearch /opt/elasticsearch
RUN LD_LIBRARY_PATH=/opt/memgraph/lib /opt/memgraph/bin/memgraph --version
RUN LD_LIBRARY_PATH=/opt/mysql/lib /opt/mysql/bin/mysqld --version
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv redis-server default-jre-headless ca-certificates && rm -rf /var/lib/apt/lists/* && python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir fastapi uvicorn pika redis nats-py pymongo boto3 "pymysql[rsa]" neo4j "elasticsearch>=8,<9"
ENV DYNAMODB_ENDPOINT=http://127.0.0.1:8000 AWS_REGION=ap-south-1 AWS_ACCESS_KEY_ID=local AWS_SECRET_ACCESS_KEY=local MONGODB_DATABASE=research MONGODB_COLLECTION=lab_records
ENV PATH="/opt/venv/bin:$PATH" RABBITMQ_SERVER_ADDITIONAL_ERL_ARGS="+S 2:2 +A 4 -kernel inet_dist_use_interface {127,0,0,1}" ERL_EPMD_ADDRESS=127.0.0.1 RABBITMQ_NODENAME=rabbit@localhost
RUN printf '%s\n' 'listeners.tcp.1 = 127.0.0.1:5672' 'distribution.listener.interface = 127.0.0.1' 'vm_memory_high_watermark.absolute = 220MiB' 'disk_free_limit.absolute = 64MB' > /etc/rabbitmq/conf.d/99-lab.conf
WORKDIR /lab
COPY services/cqrs-lab/cqrs.py services/saga-lab/saga.py infra/hosted_labs.py infra/labs-start.sh ./
COPY services/integration-lab/app.py adapters.py
RUN install -d -o rabbitmq -g rabbitmq /opt/mysql-template
USER rabbitmq
RUN LD_LIBRARY_PATH=/opt/mysql/lib /opt/mysql/bin/mysqld --no-defaults --basedir=/opt/mysql --datadir=/opt/mysql-template --lc-messages-dir=/opt/mysql/share --plugin-dir=/opt/mysql/plugin --initialize-insecure --performance-schema=OFF --innodb-buffer-pool-size=32M --innodb-redo-log-capacity=64M --mysqlx=OFF --skip-log-bin
ENTRYPOINT ["bash","labs-start.sh"]
