# OpsBridge hosted services

[Open the interview demo](https://santoshkumarravi.github.io/Ops-Bridge/) · [Source](https://github.com/SantoshKumarRavi/Ops-Bridge) · [Hosted browser evidence](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51020833312)

Checked 23 December 2026. This is a public, synthetic portfolio deployment with a shared login. Use only fictional records. The free deployment has no availability guarantee or production data protection commitment.

## Walkthrough

1. Open [worker intake](https://opsbridge-intake.onrender.com/). The presenter uses the login `demo` and retrieves `PORTFOLIO_PASSWORD` from the workflow service in Render. Never put credentials in a link or a presentation.
2. Enter a fictional worker and an email ending in `@example.invalid`. Upload the [sample text file](https://santoshkumarravi.github.io/Ops-Bridge/sample.txt) under 64 KiB.
3. Open the [review queue](https://opsbridge-intake.onrender.com/review/). Match the case ID, expand evidence and request changes with a written reason. The worker view reflects the recorded status.
4. In the [workflow builder](https://opsbridge-portfolio.onrender.com/), try Recruiting template or synthetic review outreach. All external communications, submissions and rewards are simulations.

5. In [case events](https://opsbridge-intake.onrender.com/events/), pick the same case ID. Refresh until every event is projected. Send one synthetic webhook and match its ID to the extra row.
6. Open [Research Studio](https://opsbridge-research.onrender.com/research.html) for the participant screening and mock credit flow. In [architecture labs](https://opsbridge-labs.onrender.com/) run each action, read the JSON and use Back.

### What to explain during an interview

Django commits business changes and outbox rows together. Celery Beat triggers the publisher every ten seconds while the host is awake. It waits for Kafka delivery before marking each row published. A crash in between can cause redelivery. The consumer commits its PostgreSQL transaction before the Kafka offset and deduplicates by event ID. The read endpoint matches tenant, case, type and event ID. Live WebSocket notifications use a separate best-effort Valkey channel.

The [hosted check](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51016988764) matched five case events and a separate webhook. The [combined run](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51020833312) also exercised workflow replay, research, Saga recovery, CQRS rebuild and broker delivery. Repeating these manual GitHub Actions checks requires temporarily setting the repository secret named in the [workflow](../.github/workflows/verify-hosted.yml).

## Hosted service map

[Render Blueprint](../render.yaml) tracks `codex/opsbridge-free-demo`. [Pages](../.github/workflows/pages.yml) builds from `main`. Each row names a host. Several application processes share a host and its resource limit.

| Host | Deployed components | Evidence or boundary |
|---|---|---|
| [Render intake](https://opsbridge-intake.onrender.com/health) | Next.js static export, Angular, Express API gateway, Django REST on Gunicorn, Celery worker, Beat and a private Python Kafka consumer | Chromium created a case, uploaded text, waited for correlated document and recommendation events, and persisted an Angular decision. Uses one synthetic workspace and a shared password. |
| [Render workflow service](https://opsbridge-portfolio.onrender.com/health) | React editor, FastAPI, LangGraph, retrieval and mock AI | [Hosted tests](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/50733292691) covered six recruiting decisions, a 15-node outreach graph and all six application operators with event replay. Intake calls the same authenticated model service. |
| [Render connectors](https://opsbridge-connectors.onrender.com/) | Vue and Spring Boot integration service | Browser displayed the ten-entry [catalog](https://opsbridge-connectors.onrender.com/api/v1/integrations). External provider actions are disabled. |
| [Render screening](https://opsbridge-screening.onrender.com/lab/v1/screenings) | Spring Data JPA and H2 | Three read-only fictional examples. H2 resets at restart. |
| [Render resilience](https://opsbridge-resilience.onrender.com/v1/resilience/call) | Spring Cloud and Resilience4j | The dependency returned available. This example uses an in-process simulator. |
| [Render telemetry](https://opsbridge-telemetry.onrender.com/health) | Go HTTP service | Gateway submission returned 202, direct anonymous submission returned 401. Events are counted in memory. |
| [Render live service](https://opsbridge-live.onrender.com/health) | FastAPI, ticketed WebSockets, Redis Pub/Sub and [read-only Strawberry GraphQL](https://opsbridge-live.onrender.com/graphql) | Health includes a Redis ping. Live notifications are best effort. |
| [Render Hono gateway](https://opsbridge-webhooks.onrender.com/health) | Node.js, KafkaJS, authenticated synthetic connector | Unsigned delivery returned 401. Use the case events screen to send the fixed fixture. |
| Aiven Kafka Free | Versioned domain topics, external integrations and consumer dead letters | Private credentials, SASL over TLS. The hosted case publisher uses v1. The consumer also subscribes to v2. |
| [Render research](https://opsbridge-research.onrender.com/research.html) | React, Express and MongoDB 7 | Interview, eligibility and simulated credit [verified](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51014219038). MongoDB Atlas Free in Oregon, with a database-scoped application user. [Managed storage and interview verified](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51318835984). |
| [Render labs](https://opsbridge-labs.onrender.com/) | FastAPI, Saga, CQRS, SQLite, RabbitMQ, Redis, NATS, MongoDB Atlas, DynamoDB Local, MySQL 8.4 and Neo4j AuraDB Free | [Hosted round trips passed](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51397750794). MySQL starts for the exercise and Neo4j uses managed TLS. DynamoDB Local is a hosted emulator with temporary records. The brokers listen on loopback. SQLite files are scoped to one exercise. |
| [Render agent frameworks](https://opsbridge-agents.onrender.com/) | AutoGen, Semantic Kernel and read-only MCP stdio | [Verified](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51020833312). Fixed synthetic model responses. |
| [Render monitoring](https://opsbridge-monitor.onrender.com/) | Grafana, Prometheus, OpenTelemetry Collector, Alertmanager and Mailpit | [Verified](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51266027041). Real Go telemetry scrape and internal test alert. |
| [Render Spring Cloud Config](https://opsbridge-discovery-config.onrender.com/health) | Config Server, provider A | [Verified](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51267425932). Centrally configured provider value. |
| [Render Spring Cloud discovery](https://opsbridge-discovery-runtime.onrender.com/) | Eureka, provider B and LoadBalancer caller | Two distinct hosted provider registrations and successful calls to both. |
| [Render Keycloak](https://opsbridge-intake.onrender.com/oidc/) | Keycloak OIDC with PKCE, tenant and reviewer role, dedicated Neon PostgreSQL | [Hosted login and case query passed](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51320304928). |
| [Neon Free PostgreSQL 18](https://neon.com/pricing) | Cases, document samples, audit events, outbox, workflow graphs, runs and checkpoints | The authenticated database uses TLS with certificate verification. Migration checked 28 tables, 260 rows and sequence values. |
| Render Key Value, Valkey 8 | Celery broker, Express rate limiting, ticket use and event fanout | Private. Volatile on Free. No public endpoint. |
| [GitHub Pages](https://santoshkumarravi.github.io/Ops-Bridge/) | Hub, [Next.js careers](https://santoshkumarravi.github.io/Ops-Bridge/careers/) and [React patterns](https://santoshkumarravi.github.io/Ops-Bridge/patterns/) | Checked role navigation and completed and undid a mock review. |

## Hosting limits and work still open

[Render Free](https://render.com/docs/free) shares 750 monthly service hours across the workspace. Sleeping services may take a minute to wake. The original Render database expires around January 7, 2027. Both hosts now use Neon. The old database is a pre-cutover snapshot only. No paid upgrade or automatic renewal is authorized. There is no demonstrated backup, disaster recovery, multi-zone failover, or production capacity guarantee.

The intake worker uses Valkey. RabbitMQ runs separately in the integration lab. The [React overview](https://opsbridge-portfolio.onrender.com/?view=operations) requests a limited set of fields from intake and refreshes on demand. Keycloak supports the separately hosted OIDC reviewer exercise. Additional adapters are being verified on the architecture lab. MuleSoft APIkit's existing Enterprise DataWeave transformation requires an Enterprise runtime license for production deployment. See [MuleSoft licensing documentation](https://docs.mulesoft.com/on-premises/4.9/installing-an-enterprise-license). External messaging, recruiting actions, payments and real provider calls remain disabled.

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
| [Research Studio](research-studio.md) | React, Express and MongoDB | [Hosted](https://opsbridge-research.onrender.com/research.html) |
| Field app | Expo and React Native | Local mobile build, no verified store link |
| Analytics app | Flutter | Local mobile build, no verified store link |
| MCP server | Python stdio | [Hosted agent exercise](https://opsbridge-agents.onrender.com/) |
| Saga lab | Python and SQLite | [Hosted recovery exercise](https://opsbridge-labs.onrender.com/) |
| CQRS lab | Python command and query stores | [Hosted projection exercise](https://opsbridge-labs.onrender.com/) |
| MuleSoft process API | Mule Runtime | Packaging recorded, runtime unverified |

## Checks on December 21

- `docker ps` and `docker compose -f infra/docker-compose.yml --profile "*" config -q` confirmed the running subset and validated the complete Compose file.
- `npm run build --workspace apps/operations-dashboard` produced the dashboard build.
- From `services/ai-runtime`, `python -m unittest discover -s tests -p 'test_application_agents.py'` passed nine tests.
- HTTP checks above cover endpoint reachability. The full end-to-end suite was not rerun.
