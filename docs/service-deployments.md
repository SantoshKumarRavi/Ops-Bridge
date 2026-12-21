# OpsBridge service deployments

Checked 21 December 2026. **No working public application link was confirmed.** The [GitHub repository](https://github.com/SantoshKumarRavi/Ops-Bridge) hosts source. [Actions](https://github.com/SantoshKumarRavi/Ops-Bridge/actions) runs tests and scans. Neither is the application host.

## Render

The [Blueprint](../render.yaml) uses the Free plan and branch `codex/opsbridge-free-demo`. The [deployment records](https://api.github.com/repos/SantoshKumarRavi/Ops-Bridge/deployments) cover commit `1bf6519` on December 8. Updating main does not update that branch.

| Resource | Platform and scope | Last evidence | Address |
|---|---|---|---|
| opsbridge-portfolio | Render Docker web service serving a React editor and FastAPI/LangGraph workflow API together, with mock AI | [Deployment failed](https://api.github.com/repos/SantoshKumarRavi/Ops-Bridge/deployments/8377675973/statuses). Root and health requests timed out on December 21 | [Assigned URL](https://opsbridge-portfolio.onrender.com/) and [health](https://opsbridge-portfolio.onrender.com/health) |
| opsbridge-portfolio-db | Render PostgreSQL for workflow definitions and run history | [Provisioning succeeded](https://api.github.com/repos/SantoshKumarRavi/Ops-Bridge/deployments/8377659541/statuses). Current connectivity unverified | No public application link |

The hosted profile covers recruiting and outreach. No verified deployment was found for the complete onboarding stack, Research Studio, later application agents or mobile clients. AWS, GCP, Azure, OCI, Vercel, Cloudflare and Supabase appear in infrastructure examples or [hosting plans](deployment-plan.md).

## Running on the development computer

These links work only on the host computer while its Docker containers run. Use synthetic data. The local workflow image dates from December 8.

| Service | Platform | Checked endpoint or connection |
|---|---|---|
| Workflow dashboard and API | [Portfolio Compose](../infra/portfolio.compose.yml), React and Python | [Sign in](http://127.0.0.1:10000/) and [health](http://127.0.0.1:10000/health). Authenticated root, workflow list and node catalog returned 200 |
| Workflow database | Docker PostgreSQL with pgvector | Healthy, private container port 5432 |
| Eureka registry | Spring Cloud in Docker | [Dashboard](http://localhost:8761/) |
| Config Server | Spring Cloud in Docker | [Caller configuration](http://localhost:8888/discovery-caller/default). Use localhost here. The IPv4 loopback address returned 404 |
| Discovery caller | Spring Boot in Docker | [Instances](http://localhost:8094/v1/discovery/instances) and [test call](http://localhost:8094/v1/discovery/call) |
| Provider A and B | Two Spring Boot containers | Both registered, each uses internal port 8080 |

## Other application services

The following [Compose](../infra/docker-compose.yml) services were not running in Docker at the check. Ports are local defaults, not active deployment links. For setup see [development](development.md).

| Component | Technology and purpose | Local port |
|---|---|---|
| worker-portal | Next.js worker intake | 3000 |
| operations-dashboard | React full operations UI | 5173 |
| compliance-console | Angular reviewer UI | 4200 |
| integration-console | Vue connector UI | 4173 |
| careers-site | Next.js careers pages | 3002 |
| frontend-patterns | Frontend examples | 4301 |
| frontend-deps | Install shared dependencies | One-off job |
| api-gateway | Express REST gateway | 8080 |
| compliance-api | Django case management | 8001 |
| celery-worker | Asynchronous processing | Internal |
| celery-beat | Task scheduler | Internal |
| ai-runtime | FastAPI, LangGraph, retrieval and model routing | 8002 |
| ai-provider-evaluation | Provider evaluation | One-off job |
| integration-service | Spring Boot provider adapters | 8083 |
| realtime-service | FastAPI WebSocket updates | 8091 |
| webhook-gateway | Hono webhook intake | 8787 |
| graphql-bff | Strawberry GraphQL | 8010 |
| telemetry-service | Go telemetry | 8090 |
| event-consumer | Kafka to PostgreSQL projection | 8092 |
| integration-lab | Data and messaging adapters | 8004 |
| agent-framework-lab | AutoGen and Semantic Kernel | 8013 |
| spring-data-lab | Synthetic screening | 8012 |
| spring-cloud-lab | Circuit breaker and fallback | 8014 |

## Local infrastructure

These Compose services were stopped or absent at the check. The running workflow database above is separate.

| Purpose | Services and configured host ports |
|---|---|
| Core persistence and cache | PostgreSQL 5432, Redis 16379 |
| Messaging | RabbitMQ 5672 and management 15672, Kafka 29092, NATS 4222 and 8222 |
| Authentication | Keycloak 8081 |
| Optional databases | MongoDB 27017, MySQL 3306, DynamoDB Local 8000, Oracle 1521 |
| Search and graph | Elasticsearch 9200, Neo4j 7474 and 7687, Memgraph 7688 and 7444 |
| AWS emulation | LocalStack 4566 |
| Monitoring | Prometheus 9090, Alertmanager 9093, Grafana 3001, OpenTelemetry Collector 4317 and 4318 |
| Test email | Mailpit 8025 |

## Standalone clients and labs

| Component | Platform | Availability |
|---|---|---|
| [Research Studio](research-studio.md) | React, Express and local MongoDB | Stopped. Run `npm run research` for http://127.0.0.1:5186/research.html |
| Field app | Expo and React Native | Local mobile build, no verified store link |
| Analytics app | Flutter | Local mobile build, no verified store link |
| MCP server | Python stdio | Local process |
| Saga lab | Python and SQLite | Local recovery exercise |
| CQRS lab | Python command and query stores | Local projection exercise |
| MuleSoft process API | Mule Runtime | Packaging recorded, runtime unverified |

## Checks on December 21

- `docker ps` and `docker compose -f infra/docker-compose.yml --profile "*" config -q` confirmed the running subset and validated the complete Compose file.
- `npm run build --workspace apps/operations-dashboard` produced the dashboard build.
- From `services/ai-runtime`, `python -m unittest discover -s tests -p 'test_application_agents.py'` passed nine tests.
- HTTP checks above cover endpoint reachability. The full end-to-end suite was not rerun.
