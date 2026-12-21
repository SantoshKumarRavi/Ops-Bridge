# Local development

For [Research studio](research-studio.md), install its dependencies with `npm ci --prefix services/api-gateway/research`. Run `npm run research` for the local web demo and `npm run research:check` for isolated browser, persistence and concurrency tests.

## Prerequisites

Install Docker Desktop with Compose v2, Node.js 22.22.3+ (or 24.15+; Compose uses Node 24), Python 3.12, Java 21, and Go 1.23 for native editing. For the mobile app, install Flutter 3.50 or newer; Android APK builds also need an Android SDK and Java 17 or newer. Docker runs the services and their pinned local infrastructure. Create an `.env` file from `.env.example` when you want to configure external providers; Compose permits starting without it.

## Start the product

For the Docker-free client walkthrough with live OpenRouter extraction, see the [client demo guide](interview-demo.md). Use Compose below for the full infrastructure stack.

From the repository root:

```powershell
docker compose -f infra/docker-compose.yml up --build
```

## Local integration verification

Use synthetic data in every environment below. On this Windows machine Docker Desktop was installed per user. If PowerShell cannot find the Docker CLI, add its bin directory to the current terminal's `PATH`. A Memurai service already owns host port 6379, so map Compose Redis to 16379. Internal services still use Redis at port 6379 on the Compose network.

```powershell
$env:Path = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin;$env:Path"
$env:OPSBRIDGE_REDIS_HOST_PORT = '16379'
npm ci --include=dev --no-audit --no-fund
npx playwright install chromium
docker compose -f infra/docker-compose.yml --profile apps --profile event-consumer-lab --profile identity --profile observability up -d --build
docker compose -f infra/docker-compose.yml ps
docker compose -f infra/docker-compose.yml exec worker-portal npm run build:frontends
python scripts/index-sample-policy.py
$env:DEMO_CASE_REPORT_PATH = 'artifacts/demo-case.json'
New-Item -ItemType Directory -Force artifacts | Out-Null
node scripts/verify_demo.mjs --compose
python scripts/verify_event_projection_e2e.py
```

The commands above were run locally on 2026-12-07. The synthetic browser case passed with live OpenRouter extraction and the exact case events projected to PostgreSQL; the workflow E2E report is `.demo/dynamic-workflow-e2e.json`. The RAG gate passed at Recall@5 1.00, MRR 1.00, p95 0.073s, with tenant isolation. Keep using synthetic records. LinkedIn events and messages use the simulator; no external message or payment is sent.

The browser check follows a single case through the Worker Portal, RabbitMQ/Celery, live model extraction, the Angular review queue, the operations audit trail, and the Spring connector catalog. It waits for the same case's decision on the operations WebSocket. The projection check looks up that exact case in PostgreSQL and checks the projected summaries for disallowed identifiers. Use `--offline` on the browser check only if the AI runtime is configured for `mock`.

The separate user-authored workflow exercise is documented in the [dynamic workflow guide](workflow-builder.md). Run `node scripts/verify_workflow_ui.mjs` to create a workflow, save UI-authored nodes and edges, run a draft campaign, evaluate a synthetic reply through OpenRouter, approve it through the human gate, and query the simulated ledger from the dashboard. It creates synthetic workflow test records in the local demo database. Run `python scripts/verify_workflow_runtime_e2e.py --wait-followup` with PostgreSQL, Kafka, the FastAPI runtime, Express gateway, and Hono webhook gateway running. It injects only synthetic events into a temporary tenant and waits for the simulator's follow-up scheduler.

The [job application catalog](workflow-builder.md#job-application-agents) was verified on 2026-12-11 in the local portfolio workspace with PostgreSQL and the mock provider. Run the following from the repository root. Set `PORTFOLIO_URL` and the local `PORTFOLIO_PASSWORD` for browser checks against the portfolio workspace.

```powershell
$env:PYTHONPATH = 'services/ai-runtime'
python -m unittest discover -s services/ai-runtime/tests -p test_application_agents.py -v
python -m unittest discover -s services/ai-runtime/tests -p test_workflow_engine.py -v
npm run build:api-client
node scripts/verify_application_agents_ui.mjs
node scripts/verify_workflow_ui.mjs
node scripts/verify_recruiting_ui.mjs
```

All nine application-agent tests, seven workflow-engine tests, the API client build, and the three Playwright checks passed. The catalog browser check created a blank graph, manually added all six agents, saved and reloaded the graph, routed a qualifying listing and an excluded listing, resumed the qualifying listing from a simulated handoff, replayed the same event, and saw the history agent short-circuit another run. A direct API and PostgreSQL probe verified tenant and actor isolation and one history write from two concurrent tracking requests.

| Area | Procedure | Expected result |
|---|---|---|
| Browser apps and shared TypeScript client | `npm run build:frontends`, `npm run test:api-client`, `npm run test:e2e`, `npm run test:compliance-console` | Six web builds, and case, keyboard, accessibility, review, and voice policy tests pass. Cross-browser tests use one worker to avoid browser contention on the local Windows machine. The careers and frontend-patterns surfaces are on ports 3002 and 4301. |
| Django, Celery, Express, and OpenAPI | `npm run test:compliance-api`, `npm run test:correlation`, `npm run test:gateway-contract` | Tenant isolation, validation, job scheduling, audited decisions, outbox contracts, and API response schemas pass. |
| AI policy, usage, and agent boundaries | `npm run test:ai-runtime`; after indexing run `python scripts/evaluate_rag.py`, `python scripts/verify_ai_agent_memory.py`, and `python scripts/verify_agent_tool_runtime.py` | Retrieval meets its golden-set thresholds. Cross-tenant access fails. Memory survives restart where PostgreSQL is used. The agent's read tool returns only allowed fields. |
| Dynamic workflow runtime | `python -m unittest services.ai-runtime.tests.test_workflow_engine -v`; with Compose running, run `python scripts/verify_workflow_runtime_e2e.py --wait-followup` | A saved UI graph compiles to LangGraph; signed sandbox webhook events route through tenant policy RAG and OpenRouter evaluation. Eligible claims pause for reviewer approval; if the provider is unavailable, a distinct manual-review branch pauses with `eligible: false` and requires an explicit human evidence check plus a written note. The API rejects manual approval without that note. Both paths record the approval basis before a simulated $10 ledger credit. The run reads that credit for a later status question, rejects a bad webhook secret and another tenant, then dispatches a scheduled simulator reminder. The check records a JSON report in `.demo/`. |
| AutoGen and Semantic Kernel | Start the `agent-labs` profile. POST a synthetic `scenario` to `/lab/v1/autogen/review` and `/lab/v1/semantic-kernel/review` on port 8013. | With provider capacity, each returns advisory output with `humanDecisionRequired: true` and `toolsExecuted: false`. Provider failures return HTTP 503 with `status: provider_unavailable` and the same safety flags. The local lab accepts an OpenRouter or OpenAI key. |
| Keycloak and TOTP | `npm run verify:keycloak-realm`; with the identity profile running, set `DEV_IDENTITY_ENABLED=false`, `OIDC_ISSUER=http://localhost:8081/realms/opsbridge`, `VITE_KEYCLOAK_URL=http://localhost:8081`, and `KEYCLOAK_PUBLIC_URL=http://localhost:8081` as environment variables, recreate the gateway and UI containers, then run `node scripts/verify_local_oidc.mjs` | Synthetic first login enrolls TOTP, repeat login prompts for a fresh OTP, and the gateway uses the token's tenant claim. Anonymous access returns 401. |
| Metrics and notifications | Run the observability profile and `python scripts/verify_alert_delivery.py`, then open Grafana on port 3001 and Mailpit on port 8025 | Prometheus scrapes the configured targets. Alertmanager sends a synthetic alert to the local inbox. Grafana loads its gateway dashboard. |
| Java / Spring | Run `mvn -f services/spring-data-lab/pom.xml test`, `gradle -p services/integration-service test`, and the [discovery/config verifier](../services/spring-cloud-discovery-lab/README.md) | JUnit verifies advisory screening and voice policy/provider stubs. Eureka discovers two instances and the caller balances across them. |
| Go / telemetry | Run `go test -race ./...`, `go vet ./...`, and `go build ./...` in `services/telemetry-service` | Go handler, tenant validation, and metric checks pass. The Docker service responds on port 8090. |
| Strawberry GraphQL and Hono | The Compose browser rehearsal reads its finished case at port 8010. Configure a local `WEBHOOK_DEMO_SECRET` and POST a synthetic event to `http://localhost:8787/webhooks/generic/demo` with `X-OpsBridge-Webhook-Secret`. | GraphQL reports the same status as REST. Hono rejects a missing secret and routes an authenticated event to `opsbridge.external.v1`. |
| Expo and Flutter (deferred) | Mobile builds are excluded from the current web/service end-to-end pass at the user's request. Prior checks: Expo Doctor, Android bundle export, and Flutter analysis/widget tests passed; Flutter APK ran on an emulator and loaded GraphQL metrics. | Treat mobile as a separate follow-up. Device OIDC remains unverified. A React Native debug APK was also produced during the attempted Windows build, but its full emulator smoke check is not part of this pass. |
| MuleSoft and MCP | Package the [MuleSoft APIkit project](../services/mulesoft-process-api-lab/README.md) with `mvn -B package`. Install the [MCP server dependencies](../services/mcp-server/README.md) and run `python scripts/verify_mcp_runtime.py` with `DEMO_CASE_REPORT_PATH=artifacts/demo-case.json` and the API stack available. | Mule packaging succeeds and produces `target/opsbridge-process-api-1.0.0-mule-application.jar`; Mule Runtime execution still requires a local Anypoint Studio/Mule runtime check. MCP stdio tool discovery, cursor-paginated tenant case reads, single-case detail, and policy search pass against the gateway; outline generation is read-only. |
| Optional databases and brokers | Start the relevant `data-labs`, `messaging-labs`, `search-labs`, `graph-labs`, `oracle-lab`, or `aws-labs` profile with `integration-lab`, then run `python scripts/verify_adapter_labs.py <adapter>` | Each requested backend confirms a synthetic write or a broker publish through the adapter on port 8004. `all` checks every adapter after its profiles are running. |
| Standalone Python workflows | `npm run test:saga`, `npm run test:cqrs`, `npm run test:event-consumer`, `npm run test:dsa` | Compensation and restart recovery, projection replay, Kafka event contracts, and DSA exercises pass independently. |
| Load exercises | `npm run test:load:locust`, `npm run test:load:k6`, `npm run test:load:jmeter` | Smoke workloads report response counts and errors. The verifier uses its own SQLite environment. |
| Infrastructure definitions | Run `terraform fmt -check`, `terraform init -backend=false`, and `terraform validate` in each Terraform root. Run `terraform test` in roots with `mock_provider`. Run `kubectl kustomize infra/kubernetes` and CDK synthesis locally. | Manifests render and mocked Terraform tests exercise local configuration and IAM boundaries. These commands require no cloud deployment. |

## Verify the Go telemetry service

From the repository root, run the Go checks independently of Compose:

```powershell
Push-Location services/telemetry-service
go test ./...
go vet ./...
go build ./...
Pop-Location
```

On Linux or WSL with GCC installed, also run `go test -race ./...`. The handler tests cover trusted tenant context, malformed/oversized input, validation, metrics, and security headers. GitHub Actions runs the tests with race detection, `go vet`, and `go build` on pushes and pull requests.

## Verify the Flutter analytics app

From the repository root, run the Flutter analyzer and widget tests:

```powershell
Push-Location apps/flutter-analytics
flutter pub get
dart format --set-exit-if-changed lib test
flutter analyze --fatal-infos
flutter test
Pop-Location
```

GitHub Actions runs Flutter checks with Flutter 3.50.0. Android and iOS runner projects are generated. Flutter analysis and widget tests pass locally. A debug Android APK was built successfully in Docker on 2026-12-07; the first cold build took about 24 minutes while it downloaded the Linux NDK, Android SDK components, and Gradle dependencies. Rebuild it with `docker exec opsbridge-flutter-android-build bash -lc 'cd /workspace && flutter build apk --debug'`; the artifact is `apps/flutter-analytics/build/app/outputs/flutter-apk/app-debug.apk`. The build itself does not install or launch the app on a device. iOS build/signing still requires macOS/Xcode. The AppAuth redirect is `opsbridgeflutter://oauth2redirect`; register it on the `opsbridge-flutter` Keycloak client. The Expo field app has its own `opsbridge://auth` redirect. Device OIDC login and refresh remain unverified.

Add `--profile apps` for the web surfaces. The operations dashboard is on `http://localhost:5173`, worker portal at `http://localhost:3000`, compliance console at `http://localhost:4200`, and integration console at `http://localhost:4173`. API gateway is `http://localhost:8080`.

To enable browser OIDC, set `OIDC_ISSUER=http://localhost:8081/realms/opsbridge`, `VITE_KEYCLOAK_URL=http://localhost:8081`, and `KEYCLOAK_PUBLIC_URL=http://localhost:8081` in the repo `.env`, set `DEV_IDENTITY_ENABLED=false`, then start with both `--profile apps --profile identity`. Keycloak imports the OpsBridge realm. The realm uses a six-digit, 30-second TOTP policy and marks `Configure OTP` as a default required action, so a user enrolling at first login must scan the QR code with a TOTP authenticator and verify a code before continuing; the browser flow then requests the configured OTP on later logins. The realm config is covered by `npm run verify:keycloak-realm`, and the local Playwright OIDC verification covers first login, TOTP enrollment, repeat OTP login, worker tenant claims, and compliance review access. Create a local user in the admin console, set its `tenant_id` user attribute to `demo-tenant`, and assign a realm role such as `compliance-reviewer` before using the review console. The sample admin login comes from `KEYCLOAK_ADMIN` and `KEYCLOAK_ADMIN_PASSWORD`; change the local-only defaults. The Expo field app uses the `opsbridge://auth` redirect and needs `EXPO_PUBLIC_OIDC_ISSUER` set to a URL reachable from the device or emulator. The Flutter analytics app uses `OPSBRIDGE_OIDC_ISSUER` and the `opsbridgeflutter://oauth2redirect` callback; see its README for Android emulator URL examples. Without the respective issuer setting, each app uses the gateway's local-only demo identity.

Useful local endpoints are `/health` on each service, RabbitMQ management at `http://localhost:15672`, Kafka at `localhost:29092`, and the AI runtime at `http://localhost:8002/docs`.

The React operations dashboard also opens a 30-second, single-use WebSocket ticket through the gateway. The realtime service validates that ticket, consumes the tenant-specific Redis Pub/Sub channel, and sends minimal status events. Kafka remains the durable event stream; WebSocket updates are best-effort hints that prompt the dashboard to reload authoritative case data.

For a synthetic RAG exercise, run `python scripts/index-sample-policy.py` after starting the AI runtime and database, then `python scripts/evaluate_rag.py`. The harness reports retrieval quality, latency and a cross-tenant isolation probe; the CI job is configured but has not had a hosted run, and its small golden set needs human review.

The API gateway, Django compliance API, Celery worker, and FastAPI AI runtime export OpenTelemetry traces to the local Collector over OTLP/HTTP. Run `npm ci` and `npm run test:otel` from `services/api-gateway` to smoke-test the gateway: it sends a relay request to a local mock compliance service and verifies `traceparent` propagation, related spans, request counts, and latency metrics. The Python/container path still needs a Docker run. The collector uses a debug exporter, so inspect its container logs for spans; trace data is not retained or sent to a hosted tracing backend.

Use `--profile observability` to add Prometheus, Alertmanager, Mailpit, and Grafana. Grafana provisions the OpsBridge gateway SLO dashboard at `http://localhost:3001`; the sample demo targets are 99.5% 30-day API availability (5xx responses count as failures; 4xx responses are excluded) and 95% of API requests under one second. These are learning targets, not a service commitment. Prometheus retains 45 days of local metrics to evaluate the 30-day windows. Alertmanager sends email to the local Mailpit inbox at `http://localhost:8025`; messages are captured and are not delivered externally. Run `python scripts/verify_alert_delivery.py` to check the alert-to-email route. This local configuration is not a production notification receiver. The same validated correlation ID is also carried into audit records and asynchronous workflow events. See `docs/observability-runbook.md` for the local runbook.

## Optional technology labs

- `--profile data-labs`: MongoDB, MySQL, DynamoDB Local, and adapter service.
- `--profile oracle-lab`: Oracle Free and adapter service.
- `--profile search-labs`: Elasticsearch and adapter service.
- `--profile graph-labs`: Neo4j, Memgraph, and adapter service.
- `--profile messaging-labs`: NATS and adapter service.
- `--profile aws-labs`: LocalStack for S3, SQS, SNS, Lambda, and selected AWS APIs.
- The OpenTelemetry Collector starts with the core services. `--profile observability` adds Prometheus, Alertmanager, Mailpit, and Grafana.
- `--profile spring-cloud-labs`: Spring Cloud Circuit Breaker + Resilience4j failure/fallback lab at port 8014. Set `DEMO_SIMULATE_FAILURE=true` to exercise the synthetic dependency outage path.
- `--profile event-consumer-lab`: Kafka domain/external event consumer with an idempotent PostgreSQL projection and invalid-event DLQ. Inspect `/health` on port 8092; Kafka commits only after the projection transaction or DLQ publish succeeds.
- AWS serverless/CDN/ETL examples are in `infra/cdk` and require `INCLUDE_SERVERLESS_LAB=true` to add the opt-in stack. Review its cost notes and generated diff before any cloud deployment; it is not part of local Compose.

Example adapter path: `POST http://localhost:8004/v1/adapters/mongodb/upsert` with header `X-Tenant-Id: demo-tenant` and JSON `{"key":"case-1","data":{"status":"open"}}`. Compose publishes Redis on loopback port 16379 by default to avoid conflict with a host Redis service. Start adapter profiles with the Redis host port from `.env.example`, then run `python scripts/verify_adapter_labs.py all`; this performs isolated local writes and publishes across all configured lab adapters. `--profile agent-labs` exposes AutoGen/Semantic Kernel advisory endpoints at port 8013.

## External providers

Stripe uses a configured Price ID and hosted Checkout/Customer Portal. Stripe webhooks go to port 8787. Twilio WhatsApp, Meta WhatsApp Cloud API templates, SendGrid, S3, Google Drive, Microsoft Graph, DocuSign, Vapi, and Vodex are configured server-side. Vodex calls require `VODEX_API_KEY`, `VODEX_ACCOUNT_URL`, project/contact data, and explicit `consentForCalls: true`; the transcript route reads by call UUID. Use each provider's sandbox/test credentials; secrets belong only in `.env` locally or a deployment secret manager. Do not paste secrets into frontend environment variables, commits, issues, or screenshots.

The first external provider action should be a sandbox operation. Tenant context and return URLs are validated. The gateway enforces OIDC tokens when configured and permits a local demo identity only when `APP_ENV` is not production and `DEV_IDENTITY_ENABLED=true`.

## Production deployment

Terraform under `infra/terraform` describes an AWS baseline. Do not apply it without reviewing the region, cost, network, data retention, and secret values. Set production secrets in AWS Secrets Manager and switch storage to S3. Never deploy the local sample credentials, mock identities, debug settings, or unencrypted local databases.
