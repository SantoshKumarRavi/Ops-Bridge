"""Best-effort notification after commit. Do not acknowledge the Kafka outbox."""
import json
import logging
import os

from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver
from redis import Redis
from redis.exceptions import RedisError

from .models import EventOutbox

client = Redis.from_url(os.environ["REDIS_URL"], socket_timeout=2, socket_connect_timeout=2)


@receiver(post_save, sender=EventOutbox, dispatch_uid="portfolio-refresh")
def notify_reviewer(sender, instance, created, **kwargs):
    if not created or instance.tenant_id != "portfolio":
        return
    message = json.dumps({
        "eventId": str(instance.id), "eventType": instance.event_type,
        "caseId": str(instance.aggregate_id), "tenantId": instance.tenant_id,
        "status": instance.payload.get("status"),
        "occurredAt": instance.created_at.isoformat(),
        "correlationId": instance.payload.get("correlationId"),
    })

    def send():
        try:
            client.publish("opsbridge:tenant:portfolio:cases", message)
        except RedisError:
            logging.getLogger(__name__).warning("Review notification unavailable. Polling remains active.")

    transaction.on_commit(send)
