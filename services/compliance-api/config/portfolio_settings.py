"""Hosted synthetic intake settings. The gateway is the sole public listener."""
from .settings import *
import dj_database_url

DEBUG = False
ALLOWED_HOSTS = ["127.0.0.1"]
SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
DATABASES = {"default": dj_database_url.parse(os.environ["DATABASE_URL"], conn_max_age=30)}
CELERY_BROKER_URL = os.environ["REDIS_URL"]
CELERY_RESULT_BACKEND = os.environ["REDIS_URL"]
CELERY_TASK_IGNORE_RESULT = True
CELERY_TASK_DEFAULT_QUEUE = "portfolio-intake"
CELERY_BROKER_TRANSPORT_OPTIONS = {"global_keyprefix": "intake:"}
STORAGES["default"] = {"BACKEND": "onboarding.portfolio_storage.TextStorage"}
PORTFOLIO_FANOUT = True
CELERY_BEAT_SCHEDULE["publish-opsbridge-outbox"].update(schedule=10.0, options={"expires": 9})
