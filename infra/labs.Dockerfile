FROM nats:2-alpine AS nats
USER root
RUN cp "$(command -v nats-server)" /nats-copy
FROM rabbitmq:4-alpine
USER root
COPY --from=nats /nats-copy /usr/local/bin/nats-server
RUN apk add --no-cache python3 py3-pip redis bash && python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir fastapi uvicorn pika redis nats-py
ENV PATH="/opt/venv/bin:$PATH" RABBITMQ_SERVER_ADDITIONAL_ERL_ARGS="+S 2:2 +A 4 -kernel inet_dist_use_interface {127,0,0,1}" ERL_EPMD_ADDRESS=127.0.0.1 RABBITMQ_NODENAME=rabbit@localhost
RUN printf '%s\n' 'listeners.tcp.1 = 127.0.0.1:5672' 'distribution.listener.interface = 127.0.0.1' 'vm_memory_high_watermark.absolute = 220MiB' 'disk_free_limit.absolute = 64MB' > /etc/rabbitmq/conf.d/99-lab.conf
WORKDIR /lab
COPY services/cqrs-lab/cqrs.py services/saga-lab/saga.py infra/hosted_labs.py infra/labs-start.sh ./
COPY services/integration-lab/app.py adapters.py
USER rabbitmq
ENTRYPOINT ["bash","labs-start.sh"]
