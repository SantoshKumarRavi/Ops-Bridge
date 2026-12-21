"""Small text fixtures survive host restarts in the same database as their case."""
from django.core.files.base import ContentFile
from django.core.files.storage import Storage
from django.db import connection


class TextStorage(Storage):
    def _save(self, name, content):
        data = content.read(65537)
        if len(data) > 65536 or not name.lower().endswith(".txt"):
            raise ValueError("Only small synthetic text examples are supported.")
        with connection.cursor() as cursor:
            cursor.execute("INSERT INTO portfolio_uploads (name, body) VALUES (%s,%s)", [name, data])
        return name

    def _open(self, name, mode="rb"):
        with connection.cursor() as cursor:
            cursor.execute("SELECT body FROM portfolio_uploads WHERE name=%s", [name])
            row = cursor.fetchone()
        if not row:
            raise FileNotFoundError(name)
        return ContentFile(bytes(row[0]), name=name)

    def exists(self, name):
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1 FROM portfolio_uploads WHERE name=%s", [name])
            return cursor.fetchone() is not None

    def delete(self, name):
        with connection.cursor() as cursor:
            cursor.execute("DELETE FROM portfolio_uploads WHERE name=%s", [name])
