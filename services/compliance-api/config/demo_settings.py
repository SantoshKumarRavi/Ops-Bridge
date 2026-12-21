"""Loopback demo settings shared by the web API and the Celery worker."""

from .settings import *  # noqa: F403

ALLOWED_HOSTS = ['127.0.0.1', 'localhost']
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': os.environ['OPSBRIDGE_SQLITE_PATH'],
        'OPTIONS': {'timeout': 20, 'transaction_mode': 'IMMEDIATE'},
    },
}
CELERY_TASK_DEFAULT_QUEUE = 'opsbridge-native-demo'
