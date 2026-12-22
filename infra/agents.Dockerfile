FROM python:3.12-slim
WORKDIR /app
COPY services/agent-framework-lab/requirements.txt agents.txt
COPY services/mcp-server/requirements.txt mcp.txt
RUN pip install --no-cache-dir -r agents.txt -r mcp.txt
COPY services/mcp-server/server.py services/agent-framework-lab/app.py infra/agents.py ./
ENV HOSTED_AGENT_FIXTURE=true OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1
USER 10001
CMD ["python","agents.py"]
