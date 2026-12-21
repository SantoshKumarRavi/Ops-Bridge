FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip pip install --timeout 120 -r requirements.txt
COPY app.py ./
EXPOSE 8004
CMD ["uvicorn","app:app","--host","0.0.0.0","--port","8004"]
