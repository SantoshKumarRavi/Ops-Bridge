---
name: opsbridge-e2e
description: Audit, repair, and verify OpsBridge local end-to-end integrations across Docker Compose services and web apps. Use for demo readiness or wiring checks; mobile builds and deployment are out of scope unless requested.
metadata:
  short-description: Verify OpsBridge end to end
---

# OpsBridge end-to-end verification

Use this skill when checking whether the local OpsBridge demo is connected across its web apps, APIs, asynchronous workers, AI runtime, storage, events, and integration boundaries.

## Project boundaries

- Read the repo `AGENTS.md`, `docs/project-decisions.md`, `docs/development.md`, and `docs/workflow-builder.md` before making architectural or verification claims.
- Use synthetic records only. Never read, print, copy, or commit `.env` values. Check whether a variable is set without revealing it.
- Deploy only when the current request authorizes deployment. For a zero-cost hosted workflow walkthrough, follow `docs/deployment-plan.md` and verify the published endpoint separately from the local build. Treat external providers as simulators unless a specific authorized test and appropriate credentials are present.
- This repo is an educational monorepo: distinguish the integrated OpsBridge product from optional technology labs. A configured lab or successful build is not a runtime integration pass.
- Do not spend time on Flutter or React Native mobile builds unless the user explicitly reopens mobile work. Core web/service E2E takes priority.
- Do not overwrite the user's uncommitted project changes. Inspect `git status` first and make narrow edits.

## Efficient verification order

1. Inspect the existing docs, scripts, worktree, and Compose topology. Reuse existing verification scripts before inventing new probes.
2. Check the Compose service states and their HTTP health endpoints. Start/rebuild only the missing services needed for the requested path.
3. Run static/unit/contract checks affected by a code change, then the main integration path:

   ```powershell
   npm run build:frontends
   npm run test:api-client
   npm run test:ai-runtime
   npm run test:compliance-api
   npm run test:correlation
   npm run test:gateway-contract
   node scripts/verify_demo.mjs --compose
   python scripts/verify_event_projection_e2e.py
   node scripts/verify_workflow_ui.mjs
   python scripts/verify_workflow_runtime_e2e.py --wait-followup
   ```

   Run only relevant suites when the user scopes the task more narrowly. The full product check requires Compose PostgreSQL/Kafka, the API gateway, compliance API, AI runtime, web apps, and webhook gateway.

4. Verify the user-authored workflow uses the saved UI nodes/edges at runtime. The product-review example must exercise signed synthetic webhook intake, tenant-scoped policy retrieval, model result or manual-review fallback, human approval before simulated ledger credit, balance/status lookup, duplicate/invalid-event handling, cross-tenant rejection, and scheduled simulator follow-up.
5. For optional adapters/labs, start only the requested Compose profiles and run the adapter-specific documented verifier. Record them as isolated labs, not dependencies of the main workflow.
6. Reconcile the exact commands and outcomes in `docs/development.md`, `docs/project-decisions.md`, and the relevant walkthrough. Run `git diff --check` and confirm secrets are absent from staged/tracked files.

## Known machine-specific findings (2026-12-07)

- Windows Docker Desktop Compose uses `OPSBRIDGE_REDIS_HOST_PORT=16379` because a host Redis-compatible service owns port 6379; containers still connect to Redis:6379 internally.
- Compose is in `infra/docker-compose.yml`. The `apps`, `event-consumer-lab`, `identity`, and `observability` profiles expose the web surfaces and infrastructure used in the documented full check. Some database, queue, and framework examples are separate optional labs.
- `node scripts/verify_workflow_ui.mjs` verifies saved UI-authored graph compilation. `python scripts/verify_workflow_runtime_e2e.py --wait-followup` is the longer webhook/RAG/ledger/follow-up scenario and records `.demo/dynamic-workflow-e2e.json`.
- `node scripts/verify_demo.mjs --compose` verifies the browser case path; `python scripts/verify_event_projection_e2e.py` verifies that same synthetic case reaches PostgreSQL projections.
- The OpenRouter key was valid, but the configured free model returned HTTP 429 (`free-models-per-day`) on 2026-12-07. The runtime's explicit reviewer fallback is expected and safe; do not reinterpret provider failure as successful model evaluation or credit a claim automatically. Paid model selection can incur charges.
- The LinkedIn-style adapter is signed local simulation only. No LinkedIn authorization or live messaging API is configured. A unified provider still requires account linking, credentials, billing, user consent, and supported API permissions.
- Windows native mobile builds can encounter path-length/Ninja errors in this repo path. Skip these for web/service readiness; if mobile returns to scope, diagnose independently and target the emulator ABI instead of blocking the core product verification.
- MCP stdio verification needs its Python dependencies; this Windows host did not have them, so a temporary Docker verifier was used. It checked cursor-paginated tenant reads, detail/policy queries, and workflow outline generation.
- Spring Cloud discovery/config runtime was verified by `scripts/verify-spring-cloud-discovery.ps1`. MuleSoft Maven packaging succeeded, but a Mule Runtime/Anypoint execution check still needs Studio/runtime.

## Reporting

For the Render profile, use `infra/portfolio.compose.yml` to verify the exact image against a clean PostgreSQL database. Run both browser verifiers with `PORTFOLIO_URL` and the local demo password. Keep Docker context exclusions focused on generated files and optional apps. The recruiting template's terminal task must validate without an outgoing edge. A published branch proves the source is available to Render. A reachable hosted HTTPS endpoint and both browser verifiers prove the deployment.

Report tested components and commands separately from unverified external capabilities. State what a client can demo, the expected manual-review behavior when OpenRouter is rate-limited, and which providers are simulated. Never describe an API contract, artifact build, or Compose `running` state alone as end-to-end proof.
