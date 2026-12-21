from django.apps import AppConfig


class OnboardingConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'onboarding'

    def ready(self):
        from django.conf import settings
        if getattr(settings, 'PORTFOLIO_FANOUT', False):
            from . import portfolio_fanout  # noqa: F401
