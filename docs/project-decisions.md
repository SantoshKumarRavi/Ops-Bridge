# OpsBridge project decisions and status

## 2026-12-22 hosted interview environment

The [service map](service-deployments.md) records the public endpoints and remaining limits. GitHub Pages links the demos. Render hosts grouped application processes. Aiven Free carries filtered domain and webhook events. RabbitMQ and NATS are isolated lab brokers. The [hosted suite](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/51017466607) verified the case lifecycle, workflows, research and messaging exercises. Use only synthetic inputs and zero-cost hosting.


Last consolidated: 2026-12-07. This is the durable index for project decisions made during planning and follow-up conversations. Use the linked detailed documents for implementation evidence and full inventories. Keep this page concise and update it when a project-level decision changes.

## Goal

Build one educational, interview-ready product that demonstrates technologies found across the supplied job-description checklist. Keep the product explainable and demonstrable end to end. Treat personal skill, production experience, and repository examples as separate kinds of evidence.

## Product and architecture decisions

- The product is **OpsBridge**, a tenant-aware worker onboarding and compliance-review workflow.
- The main story is: worker intake and synthetic document upload → validation and persistence → asynchronous extraction and advisory policy recommendation → human review → audited decision → durable event/integration path.
- PostgreSQL owns canonical cases, document metadata, audit history, decisions, and the transactional outbox. AI suggestions never make the final employment or compliance decision.
- Give each frontend or service a distinct responsibility. Keep alternate frameworks, databases, and messaging systems in isolated labs or adapters; do not create duplicate primary stores or duplicate services just to list technologies.
- The named skills index is represented broadly in code, configuration, or labs. A technology entry is not proof of production experience or personal mastery. See [the detailed checklist comparison](job-description-skill-gap.md).
- **NestJS is intentionally excluded** because the user already has NestJS work experience. Keep Express and Hono as the Node examples.
- Use synthetic data only. Do not enter real identity, financial, health, or customer information.

The service ownership and complete architecture are in [the final plan](final-plan.md); the concise skills comparison is in [the gap summary](job-description-gap-summary.md).

## Source repository decision

- Keep one canonical **public GitHub monorepo** named `opsbridge`. Shared packages, contracts, local Compose, tests, CI, and deployment references are coupled across the existing tree.
- Do not create a separate source repository per microservice, frontend, framework, or database. Hosting providers can create multiple deployment projects from subdirectories in the same monorepo.
- The repository was published to `https://github.com/SantoshKumarRavi/OpsBridge` on 2026-11-25 on the `main` branch. The initial commit is `d93110e`; `origin` tracks `main`. The branch is currently unprotected, and GitHub Actions checks were queued after the push.
- The repo `.gitignore` excludes `.env` and build/dependency output. Never commit real provider credentials or personal data; review `.env.example` before publication.
- GitHub Actions standard hosted runners are free for public repositories. Keep public CI limited to standard runners and do not place secrets in build output or logs.

Detailed hosting and free-tier assessment: [GitHub and deployment plan](deployment-plan.md).

## User preferences to preserve

- Prefer a zero-cost, education-focused demo. Identify any provider or cloud feature that can exceed a free allowance before recommending it.
- For deployment alternatives, preserve the interview code as the reference; do not change application source unless the user explicitly asks. State where configuration or a small code fix is unavoidable.
- The user prefers AI-assisted implementation and automated verification, with results recorded in the repo.
- When answering project-level architecture, checklist, GitHub, CI, testing, or deployment questions, update the relevant canonical document before wrapping up. Do not record casual unrelated chat.
- Keep job-specific application drafts in `docs/`, grounded in verified repo evidence, and clearly distinguish portfolio work from production experience.

## Current evidence snapshot

Verified locally in the current worktree:

- Mobile is explicitly deferred from the current web/service E2E focus. Flutter analysis/widget tests and an emulator run have passed; Expo checks/export and an x86_64 Android debug package were also produced. Device OIDC is unverified. Do not block the web/service demo pass on another mobile build unless requested.
- Spring synthetic-screening JUnit test (1 test); a GitHub Actions job is configured for it.
- Worker-to-reviewer browser flow: 6 Playwright tests passed in Chromium, Firefox, and WebKit using the no-Docker SQLite/eager-Celery/deterministic-AI harness.
- Docker Compose core and apps/identity/event-consumer/observability profiles run locally. The Compose-backed browser case passed with live OpenRouter extraction; the exact case's five outbox events were projected to PostgreSQL with no disallowed identity fields.
- The user-authored synthetic review workflow passed end to end: runtime graph validation, draft campaign, signed/idempotent webhook, RAG and OpenRouter review, human approval before simulated $10 credit, ledger-based status answer, cross-tenant 404, and scheduled simulator follow-up. External LinkedIn messages and external payments remained disabled.
- RAG golden set: Recall@5 1.00 (gate 0.85), MRR 1.00 (gate 0.70), p95 0.073s (limit 2s), tenant isolation passed.
- Six web app production builds, 47 AI runtime tests, 34 Django API tests, 2 compliance-console Playwright tests, 5 API-client tests, 17 event-consumer tests, 6 Saga tests, 5 CQRS tests, 5 correlation tests, 13 DSA tests, Keycloak realm validation, gateway contract, browser E2E typecheck, and Mailpit alert delivery passed.
- Local Keycloak OIDC browser flow passed: synthetic user tenant attribute, PKCE login, first-login TOTP enrollment, repeat-login OTP, worker case creation with tenant claim, and Angular review access.
- All optional adapter labs passed actual writes/publishes for MongoDB, MySQL, DynamoDB Local, Elasticsearch, Neo4j, Memgraph, Oracle, Redis, Kafka, RabbitMQ, NATS, SQS, and SNS. AutoGen and Semantic Kernel advisory endpoints both ran through OpenRouter with tools disabled and human decision required.
- Spring Cloud circuit-breaker fallback, Config Server, Eureka discovery/load-balancing, MCP stdio/runtime, Expo Android bundle export, Go 1.23.12 race tests/vet/build, and MuleSoft Maven package checks passed locally.
- Other selected frontend, service, and infrastructure checks are recorded in [the verification checklist](job-description-checklist-status.md) and [detailed skill inventory](job-description-skill-gap.md).

Still unverified or constrained:

- Cloud deployments have not been verified. The first GitHub Actions runs have completed but are not green; failures are recorded below. The `main` branch has no protection rules yet.
- Hosted CI results, iOS build/signing and mobile device OIDC, Mule Runtime execution in Anypoint Studio, credentialed external-provider operations, and AWS/GCP runtime deployment remain unverified. Browser checks used local Playwright Chromium.
- Some business-domain checklist topics are intentionally only synthetic examples or remain gaps; do not call them regulated or production capabilities.

The initial public push included source, configuration, tests, and documentation. Generated build/cache directories, local performance run output, Go binaries, Terraform provider caches/state, and `.env` files were excluded. The commit uses a GitHub-associated noreply author email.

## Conversation record

### 2026-12-21 - Hosted rollout

[Open the hosted demo](https://santoshkumarravi.github.io/Ops-Bridge/) and see the [verified service map](service-deployments.md). Use synthetic data only. The missing Render password was set and rotated. The hosted intake, review, telemetry and workflow browser checks passed on [GitHub Actions](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/50734625250). Earlier deployment failures below are historical. Keep hosting at zero cost.

### 2026-12-21 - Publication scope

Consolidate the portfolio code on main. Keep the Render source branch separate. The [service map](service-deployments.md) records the deployment checks, local endpoints and focused test results. Local signing keys, private interview notes and generated build output stay outside the public repo.

**2026-12-21 deployment check.** GitHub recorded a successful Render database deployment and a failed web deployment on December 8. Public requests to https://opsbridge-portfolio.onrender.com/ and /health timed out after 30 and 65 seconds respectively. The cached December 8 local Docker image passed HTTP checks for /health, authenticated /, /api/v1/workflows and /api/v1/workflows/nodes on port 10000.

### 2026-12-21 - Hosted status review

GitHub Actions API review of the December 8 demo branch (1bf6519) showed 10 of 16 [integration jobs](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/48043795947) passed, including RAG and Go. Spring discovery, worker onboarding, gateway contract, Spring integration service, architecture labs and voice policy failed. [CodeQL](https://github.com/SantoshKumarRavi/Ops-Bridge/actions/runs/48043796199) failed during initialization. These results do not cover the later local application agents or Research Studio. No application tests were rerun during this review.

### 2026-12-19 — CleverX interview demo

Extend OpsBridge with a web-only [Research studio](research-studio.md). Use synthetic profiles, local moderation and human approval of simulated credits. Chromium, restart, screening and concurrency checks passed locally. A burst of 1,000 enrollments filled 50 seats without overbooking, and 100 approval attempts produced one credit. These measurements describe the local demo only.

### 2026-12-11 — Reusable job application agents

- Added a candidate-side catalog of six independent operators to the existing Operations editor and LangGraph runtime. Operators expose typed branch payloads and settings. Users draw and save the graph from a blank workflow. The public portfolio example uses synthetic inputs and ships without a prewired job-application graph.
- Discovery accepts normalized fixtures and CLI-format imports. Screening and preparation use supplied evidence. Portal steps and receipts are simulated. PostgreSQL scopes history to the tenant and applicant actor and commits handoff updates with their event receipts.
- Nine catalog tests and seven existing engine tests passed. The local Playwright checks passed for the new catalog, existing outreach, and recruiting. Direct API and database verification confirmed scoped history and idempotent concurrent tracking. See the [catalog guide](workflow-builder.md#job-application-agents) and [verification commands](development.md#local-integration-verification).

### 2026-12-08 — Hosted workflow and recruiting scope

- The user authorized a zero-cost hosted portfolio demo and kept mobile work deferred. The free Render Blueprint serves both workflow scenarios through the same editor and runtime. The main monorepo retains Compose, cloud examples, and the other product services.
- The recruiting template uses editable task nodes and recruiter checkpoints. The revision branch drafts and republishes a simulated listing before returning to applicant intake. The reviewer records interview and offer decisions. The hosted workspace uses synthetic records and defaults to deterministic templates.
- Browser tests passed against the local hosted entry point on PostgreSQL for both workflows. The recruiting run recorded six decisions and reached offer handoff. The outreach run passed its signed webhook and scheduled simulator tests against the full local Compose stack, including live OpenRouter review, vague-claim clarification, and human-approved simulated credit. Render account access and a public HTTPS smoke test remain pending.

### 2026-12-07 — Web/service E2E priority and reusable verification

- User asked to pause additional Flutter/React Native build work and focus end to end on all non-mobile components. Mobile is tracked separately; this does not change the earlier successful Flutter emulator run or Expo validation/package work.
- Added `.agents/skills/opsbridge-e2e/SKILL.md` as the reusable verification entry point and linked it from `AGENTS.md`, `README.md`, and the test matrix. It records the Compose/system test order, synthetic-only provider boundaries, OpenRouter rate-limit behavior, and known Windows/MCP build pitfalls.
- The core Compose stack and all listed optional lab services were running; app/API health probes returned HTTP 200. The browser case-to-PostgreSQL projection and dynamic user-authored workflow E2E had passed in this work session, as documented in `docs/development.md` and `docs/workflow-builder.md`.
- OpenRouter free-model quota exhaustion uses the explicit manual-review branch; reviewers still require evidence and a note before simulated ledger credit. No external message or payment was sent. Live LinkedIn authorization, credentialed provider operations, deployment, hosted CI, and Mule Runtime remain unverified.

### 2026-11-28 — Full local verification pass in progress

- Docker Desktop 29.9.3 and Compose 5.7.1 are installed and respond on this Windows machine. The Docker CLI is in the per-user Desktop installation. The local Redis-compatible service already owns host port 6379, so the Compose verification uses port 16379 for host Redis access.
- The six-application production build passed with Node 24. The TypeScript API client, DSA, CQRS, Saga, correlation, event-consumer, Keycloak realm static checks, browser typecheck, AI runtime, Django compliance API, and gateway contract commands passed before the additional Docker wiring changes. Maven passed the Spring Data test and built all Spring Cloud discovery modules. Kubernetes manifests rendered locally with `kubectl kustomize`.
- The first Docker build exposed a missing Spring Data Dockerfile and a monorepo-sized Kafka consumer build context. The first Keycloak import warned that profile, email, and role scopes were absent. Changes for those issues and the lab adapter configuration are ready for follow-up runtime checks. Cold container and dependency downloads are still in flight, and a host Gradle test executor timed out while the machine was heavily loaded. A build or static check alone does not establish a runtime pass.
- The [local integration procedures](development.md#local-integration-verification) trace a single browser case through the PostgreSQL event projection and WebSocket decision event. Record actual runtime outcomes as they finish.
- Confirmed the Spring Cloud Config Server, Eureka registrations, and alternating responses from both providers in Docker after a clean Java 21-targeted build and explicit instance IDs. Confirmed Go telemetry's trusted tenant header and counter in Docker, and ran `go test -race ./...`, `go vet ./...`, and `go build` in WSL. Read the Hono generic test event directly from Kafka. Valid synthetic Stripe and Twilio callback signatures returned 200, and invalid signatures returned 400 and 403, respectively.
- `promtool` validated the Prometheus config and passed the alert rule tests. `amtool` validated Alertmanager, and `python scripts/verify_alert_delivery.py` found the expected message in Mailpit. Terraform validated the AWS ECS, AWS optional services, and GCP GKE roots. Both AWS mocked workflow/network tests and both GCP mocked policy tests passed. CDK synthesized both stacks locally.
- `flutter analyze --fatal-infos` and two Flutter widget tests passed in WSL. `flutter build apk --debug` began downloading the 722 MB Android NDK and was stopped after about 14 minutes before APK packaging. Expo SDK dependency check and `expo export --platform android` passed. Device-level workflow verification still needs an emulator.

### 2026-11-28 — Local client demo and OpenRouter

- Added a loopback launcher for the four onboarding web screens, Express gateway, Django compliance API, Redis-backed Celery worker, FastAPI AI runtime, and Spring Boot connector catalog. SQLite and uploaded synthetic fixtures persist under `.demo/`. The browser polls for updates, and outbox rows stay pending in this profile. The Compose deployment retains PostgreSQL, RabbitMQ, Kafka, and realtime delivery.
- The AI runtime uses the server-side `OPENROUTER_API_KEY` when no provider is selected. It defaults to a free model and reports the actual model in the audit trail. A model timeout or rate limit leaves a reviewer a manual-review case. The local rules cite the checked-in synthetic demo policy. Live connector actions require the separate sandbox configuration.
- `npm run demo:check` passed in Chromium with a live OpenRouter response, asynchronous extraction, a policy citation, a recorded reviewer decision, worker-visible status, operations audit history, and the Spring connector catalog. `npm run test:ai-runtime` passed 37 tests and `npm run test:compliance-api` passed 33 tests. The Gradle `bootJar` build passed with the local Java 25 toolchain override. See the [client demo guide](interview-demo.md).
- `npm run test:gateway-contract` passed. `npm run test:compliance-console` passed both Chromium tests, and the targeted Chromium worker accessibility and keyboard tests both passed. A separate synthetic case named `Asha Demo` was left in the local review queue with a live extraction so the presentation can start from the review screen if needed.

### 2026-11-20 — Free deployment and GitHub plan

- Recommended a single public `opsbridge` monorepo; deploy apps from subdirectories as separate hosting projects where needed.
- A zero-cost portfolio demo is feasible. A no-cost, reliable production deployment for the entire stateful microservice stack is not established.
- Candidate public static/Next hosts: Cloudflare Pages for static builds and Vercel Hobby for personal/non-commercial Next.js demos. Supabase free Postgres and Render free services have limits that make them unsuitable for durable production data or the full worker stack.
- AWS Free Plan is temporary; GCP Cloud Run and Azure Container Apps have limited compute/request grants and separate billable dependencies. OCI Always Free is the closest single-VM candidate for a low-traffic Compose demo, subject to its CPU/RAM capacity, region availability, idle-reclamation rules, and security hardening.
- Current Compose settings are for development and must not be exposed publicly as-is. The Angular compliance console hardcodes `localhost` for its API and cannot work from an external browser without a source change or an unapproved workaround; deployment that preserves source code must omit that remote screen or keep it local.
- See [the detailed deployment plan](deployment-plan.md) for current official free-tier references, component mapping, and safe rollout order.

### 2026-11-21 — CI/CD and hosting clarification

- Keep one GitHub monorepo and create separate deployment projects/services per app root; this does not duplicate source or cause projects to overwrite one another.
- Baseline: GitHub Actions runs CI checks on pull requests and pushes; protect `main` with passing checks; Vercel Git integration deploys frontend previews and production from the configured branch.
- Cloudflare Pages is optional alternative static hosting with Git-triggered deploys and previews. It is not needed for CI/CD if Vercel is already used for the frontend demos.
- Render can deploy a backend service from the same monorepo with root/path filters, but the free tier is not a durable always-on backend for the full stack. Continue local Compose for full workflow verification; consider OCI only as a constrained, conditional single-VM demo.
- No hosting accounts, provider projects, source changes, GitHub remotes, or deployments were created. See [the detailed CI/CD and deployment guidance](deployment-plan.md#cicd-choice-one-monorepo-separate-deploy-targets).

### 2026-11-21 — Cloud and middleware placement

- Do not deploy every technology to each cloud. AWS is the full ECS/Fargate architecture/IaC reference; it is not selected for actual deployment under the strict $0 target. Its Terraform expects external private RabbitMQ, Redis/Valkey, and Kafka endpoints in addition to paid AWS infrastructure.
- GCP and Azure are focused Go telemetry portability labs (Cloud Run and Container Apps respectively). They do not currently deploy the business API, PostgreSQL, Kafka, RabbitMQ, or Redis. GKE is an optional billable GCP lab.
- Run the end-to-end middleware stack in local Compose: PostgreSQL/pgvector is canonical state; RabbitMQ/Celery handles background work; Kafka carries outbox domain events/projections; Redis handles transient state and rate-limit support. SQS/SNS are AWS adapter examples, not drop-in replacements.
- Vercel hosts frontend demos; Render can host only a limited optional backend experiment. For now the complete backend remains local. A restricted OCI VM is a future conditional public full-stack option, not deployed.
- See the detailed [cloud and middleware placement map](deployment-plan.md#cloud-by-cloud-deployment-map), including free-tier boundaries and staged rollout. No cloud resources were provisioned in this discussion.

### 2026-12-07 — User-authored workflow requirement

- Extended the demo acceptance criteria to include a graph editor whose saved UI nodes and edges compile into a runtime LangGraph. The authored graph, its version, creator metadata, and runs belong to the tenant-scoped PostgreSQL workflow store; operators come from an allow-listed catalog, not executable source supplied by the UI.
- Added the synthetic product-review outreach case as a repeatable example: signed LinkedIn-style webhook ingress through Hono and Kafka, tenant-policy RAG, OpenRouter-backed advisory review verification, clarification routing, required human approval, a simulated reward ledger, balance/status replies, and a scheduled simulator follow-up.
- This is not a LinkedIn account/OAuth integration. The local LinkedIn connector cannot send messages; the reward ledger cannot transfer money. Keep those boundaries explicit in UI and interview claims. Verification results follow.
- Current local verification passed: `python scripts/verify_workflow_ui.mjs` saved a graph edited in the dashboard, compiled that graph into LangGraph, and verified the reviewer approval plus simulated ledger status flow. The API test `python scripts/verify_workflow_runtime_e2e.py --wait-followup` passed with OpenRouter unavailable: signed webhooks, tenant RAG, explicit manual-review route, rejection of manual approval without a note, reviewer evidence note and approval basis, simulated $10 credit/status lookup, vague claim held without credit, tenant isolation, idempotent replay, and scheduled follow-up. No external messages or transfers occurred. `python scripts/evaluate_rag.py` passed at Recall@5 1.00 / MRR 1.00 / p95 0.073s with cross-tenant isolation. The Compose browser case plus exact-case Kafka/PostgreSQL projection passed and wrote `artifacts/demo-case.json` and `artifacts/event-projection-e2e.json`; projected summaries contained none of email, phone, SSN, or document ID. All six frontend production builds and the local unit, contract, Playwright, alert-delivery, and typecheck commands passed. Cloud deployment, hosted CI, real LinkedIn OAuth/delivery, and real payment transfer are outside this verification.
- Synthetic database, messaging, search, graph, Oracle, and AWS-local adapter writes/publishes passed. AutoGen and Semantic Kernel routes were rebuilt and tested against OpenRouter; current provider quota exhaustion returns HTTP 503 with `provider_unavailable`, `humanDecisionRequired: true`, and `toolsExecuted: false`. They need available provider quota for successful advisory completions. The workflow UI and API now route unavailable review evaluations to a distinct, recorded human-review basis; no AI eligibility is implied by provider failure.
- See the [dynamic workflow guide](workflow-builder.md) and [updated architecture plan](final-plan.md).

### 2026-11-25 — First hosted CI results

- [`Security analysis`](https://github.com/SantoshKumarRavi/OpsBridge/actions/runs/45648700131) failed: Gitleaks flagged a `curl -u` localhost Grafana check (`curl-auth-user`), and CodeQL initialization failed because the configured `autobuild` mode is unsupported for JavaScript/TypeScript. Trivy source/IaC and container image scan jobs succeeded. The Gitleaks finding still needs review; do not treat it as resolved just because it is a local test URL.
- [`Integration E2E`](https://github.com/SantoshKumarRavi/OpsBridge/actions/runs/45648699979) completed with failures in `rag-retrieval-evaluation`, `spring-cloud-discovery-e2e`, `gateway-compliance-contract-e2e`, `architecture-labs-unit-tests`, `worker-onboarding`, and `compliance-console-voice-policy`. Other jobs in the workflow passed. The failures have not been diagnosed in this publishing task.
- The repository push succeeded despite failed CI jobs. CI must be triaged before describing the hosted workflows as passing. No application tests were run manually for the push task.

### 2026-11-21 — Senior AI Agent Engineer application draft

- Added a tailored answer set for the Screenloop application in [the application draft](job-application-sr-ai-agent-engineer.md), linked from README.
- Answers describe OpsBridge as portfolio work, state that no agent framework has been operated in production, describe the bounded LangGraph path rather than claiming an autonomous planning loop, and flag which evaluation/hosted checks remain unverified.
- Personal information, compensation, years of work experience, join date, and recent-work selection must be supplied or confirmed by the user. The repo remote is `SantoshKumarRavi/OpsBridge`; preserve the distinction between portfolio evidence and production experience.
