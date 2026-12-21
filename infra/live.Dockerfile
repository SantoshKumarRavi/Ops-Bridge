FROM python:3.12-slim
WORKDIR /app
COPY services/realtime-service/requirements.txt realtime.txt
COPY services/graphql-bff/requirements.txt graphql.txt
RUN pip install --no-cache-dir -r realtime.txt -r graphql.txt
COPY services/realtime-service/app.py realtime.py
COPY services/graphql-bff/app.py queries.py
COPY infra/live.py .
ENV APP_ENV=production HOSTED_READ_ONLY=true PYTHONDONTWRITEBYTECODE=1
USER 10001
CMD ["uvicorn","live:public_app","--host","0.0.0.0","--port","10000"]
