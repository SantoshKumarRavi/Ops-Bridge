"""Shared SASL/TLS settings for the hosted outbox and projection processes."""
import json
import os
from functools import lru_cache


def connection():
    cfg = json.loads(os.environ["OPSBRIDGE_KAFKA_JSON"])
    return {
        "bootstrap.servers": cfg["servers"],
        "security.protocol": "SASL_SSL",
        "sasl.mechanism": "SCRAM-SHA-256",
        "sasl.username": cfg["username"],
        "sasl.password": cfg["password"],
        "ssl.ca.pem": cfg["ca"],
        "ssl.endpoint.identification.algorithm": "https",
        "enable.ssl.certificate.verification": True,
        "allow.auto.create.topics": False,
    }


@lru_cache(maxsize=1)
def outbox_producer():
    from confluent_kafka import Producer
    return Producer({**connection(), "enable.idempotence": True, "acks": "all",
                     "message.timeout.ms": 9000, "queue.buffering.max.kbytes": 2048})
