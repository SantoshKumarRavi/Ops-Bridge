# OpsBridge hosted services

[Open the interview demo](https://santoshkumarravi.github.io/Ops-Bridge/) · [Source](https://github.com/SantoshKumarRavi/Ops-Bridge) · [Hosted browser evidence](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/50734625250)

Checked 21 December 2026. This is a public, synthetic portfolio deployment with a shared login. Use only fictional records. The free deployment has no availability guarantee or production data protection commitment.

## Walkthrough

1. Open [worker intake](https://opsbridge-intake.onrender.com/). The presenter uses the login `demo` and retrieves `PORTFOLIO_PASSWORD` from the workflow service in Render. Never put credentials in a link or a presentation.
2. Enter a fictional worker and an email ending in `@example.invalid`. Upload the [sample text file](https://santoshkumarravi.github.io/Ops-Bridge/sample.txt) under 64 KiB.
3. Open the [review queue](https://opsbridge-intake.onrender.com/review/). Match the case ID, expand evidence and request changes with a written reason. The worker view reflects the recorded status.
4. In the [workflow builder](https://opsbridge-portfolio.onrender.com/), try Recruiting template or synthetic review outreach. All external communications, submissions and rewards are simulations.

## Hosted service map

[Render Blueprint](../render.yaml) tracks `codex/opsbridge-free-demo`. [Pages](../.github/workflows/pages.yml) builds from `main`. Each row names a host. Several application processes share a host and its resource limit.

| Host | Deployed components | Evidence or boundary |
|---|---|---|
| [Render intake](https://opsbridge-intake.onrender.com/health) | Next.js static export, Angular, Express API gateway, Django REST on Gunicorn, Celery worker | Chromium created a case, uploaded text, waited for correlated document and recommendation events, and persisted an Angular decision. Uses one synthetic workspace and a shared password. |
| [Render workflow service](https://opsbridge-portfolio.onrender.com/health) | React editor, FastAPI, LangGraph, retrieval and mock AI | [Hosted tests](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/50733292691) covered six recruiting decisions, a 15-node outreach graph and all six application operators with event replay. Intake calls the same authenticated model service. |
| [Render connectors](https://opsbridge-connectors.onrender.com/) | Vue and Spring Boot integration service | Browser displayed the ten-entry [catalog](https://opsbridge-connectors.onrender.com/api/v1/integrations). External provider actions are disabled. |
| [Render screening](https://opsbridge-screening.onrender.com/lab/v1/screenings) | Spring Data JPA and H2 | Three read-only fictional examples. H2 resets at restart. |
| [Render resilience](https://opsbridge-resilience.onrender.com/v1/resilience/call) | Spring Cloud and Resilience4j | The dependency returned available. This example uses an in-process simulator. |
| [Render telemetry](https://opsbridge-telemetry.onrender.com/health) | Go HTTP service | Gateway submission returned 202, direct anonymous submission returned 401. Events are counted in memory. |
| [Render live service](https://opsbridge-live.onrender.com/health) | FastAPI, ticketed WebSockets, Redis Pub/Sub and [read-only Strawberry GraphQL](https://opsbridge-live.onrender.com/graphql) | Health includes a Redis ping. Live notifications are best effort. |
| Render PostgreSQL 18 | Cases, document samples, audit events, outbox, workflow graphs, runs and checkpoints | Private database shared by the hosted services. Provisioned December 8. |
| Render Key Value, Valkey 8 | Celery broker, Express rate limiting, ticket use and event fanout | Private. Volatile on Free. No public endpoint. |
| [GitHub Pages](https://santoshkumarravi.github.io/Ops-Bridge/) | Hub, [Next.js careers](https://santoshkumarravi.github.io/Ops-Bridge/careers/) and [React patterns](https://santoshkumarravi.github.io/Ops-Bridge/patterns/) | Checked role navigation and completed and undid a mock review. |

## Hosting limits and work still open

[Render Free](https://render.com/docs/free) shares 750 monthly service hours across the workspace. Sleeping services may take a minute to wake. PostgreSQL expires after 30 days, around January 7, 2027 for this database. No paid upgrade or automatic renewal is authorized. There is no demonstrated backup, disaster recovery, multi-zone failover, or production capacity guarantee.

The hosted intake uses Valkey and Celery. Kafka, the projection consumer, RabbitMQ, Celery Beat, Keycloak and full monitoring remain separate. The hosted database records outbox entries. Redis notifications do not mark them delivered to Kafka. The managed workflow login is for interview demonstrations only. No external recruiting, payments or provider credentials are active.

## Full Compose reference

The table below lists [Compose](../infra/docker-compose.yml) ports for comparison. Only the hosts above have verified public addresses. For setup see [development](development.md).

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
