# OpsBridge client demo

For the CleverX walkthrough, use [Research studio](research-studio.md). Start it separately with `npm run research`.

## Start the demo

Run `npm run demo` from the repository root. Wait for `OpsBridge demo ready`, then open [Operations overview](http://localhost:5173). Keep the terminal running and use Ctrl+C to stop the demo. Local state, uploaded fixtures, and service logs persist under `.demo/`.

For first-time setup, install Python 3.12+, Node/npm, Java 21+, Gradle, and Redis. Run the commands below from the repository root. The launcher selects Node 24 through npm so Angular runs even when the machine's default Node is older. Redis must be reachable at `127.0.0.1:6379`. On Windows with Redis installed in WSL Ubuntu, start it with `wsl -d Ubuntu -- sudo service redis-server start` if needed. Set `OPSBRIDGE_DEMO_REDIS_URL` to use a different Redis endpoint or database.

```powershell
npm ci
npm ci --prefix services/api-gateway
python -m pip install -r services/compliance-api/requirements.txt -r services/ai-runtime/requirements.txt python-dotenv
gradle -p services/integration-service bootJar
npx playwright install chromium
npm run demo
```

Set `OPENROUTER_API_KEY` in the repo `.env` for live extraction. If `DEFAULT_LLM_PROVIDER` is unset, the key selects OpenRouter. The default model is `liquid/lfm-3-1.7b:free`. It is rate-limited. A paid `OPENROUTER_MODEL` override can incur charges. The key is passed to the AI runtime. Use only synthetic documents. [OpenRouter model details](https://openrouter.ai/liquid/lfm-3-1.7b%3Afree)

`npm run demo -- --offline` starts the same workflow in manual-review mode with no outbound model request. A timeout or rate limit during a live demo also routes the document to manual review. To rehearse the full browser flow in a second terminal, run `npm run demo:check` for live extraction or `npm run demo:check -- --offline` against an offline run. Each check creates a synthetic case.

The launcher uses loopback services, SQLite, and a real Celery worker backed by Redis. Operations uses polling and the review uses the checked-in synthetic policy. Outbox records are persisted locally. Kafka delivery, pgvector retrieval, and interactive sandbox connectors belong to the Compose setup. Image and scanned-PDF OCR require the Tesseract executable on `PATH`. The walkthrough uses plain text so it can run without OCR dependencies.

## Walkthrough

1. In Operations, click **New worker**. Enter `Postman Example Worker`, `worker@example.invalid`, role `Operations Associate`, and country `India`. Save and copy the case reference so you can find the same record later.
2. Upload [synthetic-document.txt](../tests/postman/fixtures/synthetic-document.txt) as **Identity proof**. Show the queued status and the transition to human review.
3. Open **Review queue** from Operations. Find the case and expand **Review evidence**. Show the extracted document number, model, policy source, and missing work eligibility document. Choose **Request changes** and enter `Please provide a synthetic work eligibility document.`
4. Return to Operations, search by case reference, and open the row’s activity. Show the extraction, advisory recommendation, recorded reason, and **Changes Requested** status. The Worker Portal also shows the updated case status.
5. Open **Integrations** from Operations and show the catalog returned by Spring Boot. The local demo displays credential requirements without sending messages or opening checkouts.

## Dynamic workflow walkthrough

The workflow builder is part of the Docker Compose demo, not the Docker-free SQLite launcher. Start the Compose services described in [local development](development.md#local-integration-verification), open Operations, and scroll to **Workflow builder**. The first visit creates a tenant-scoped versioned graph and indexes its synthetic review policy. The canvas displays nodes and branch labels. Add nodes, create edges, edit settings and positions, and click **Save graph** to create the next database version. The creator field is editable; the initial author label comes from the repository account.

1. Click **Run campaign draft** with the synthetic participants. Confirm the run shows a draft, zero external delivery, and a follow-up due time.
2. Use **Inject product review reply** to test the authenticated local simulator, or run `python scripts/verify_workflow_runtime_e2e.py --wait-followup` to test the signed Hono inbound webhook. The event is appended to the same saved graph run and also reaches Kafka.
3. Inspect the tenant-policy retrieval source and the OpenRouter-backed evaluation. A vague reply should produce a clarification draft. A substantive eligible claim should stop at **awaiting human approval** with no ledger balance.
4. Click **Approve simulated reward**. The run records the reviewer and a `$10` simulated ledger entry. Then select **Ask “Was my reward credited?”** to run the balance lookup and draft a response from that ledger row.
5. The background scheduler marks a due reminder as `simulated_sent`; no message leaves the local simulator.

This is a synthetic provider adapter boundary, not a LinkedIn OAuth connection or live LinkedIn message integration. Do not claim real messages or reward payments were sent.

## Technical story

Explain service boundaries, tenant scoping, the transactional outbox, retries and idempotency, policy RAG with citations, model-provider routing, human escalation, and traceable audit events. Be precise about which modules have a working implementation and which connectors require credentials or a customer-specific OAuth configuration.

## Target-company mapping

- FirstWork: Python/SQL, document agents, async workflows, onboarding, integrations, tenant safety, and forward-deployed delivery.
- Rifa AI: voice agent evaluation, auditability, and human-safe workflow orchestration. Its careers page can be watched for a future India-eligible opening.
- Wand AI: enterprise agent workflows and customer implementation; verify the country and experience rules on each posting.
- Camunda: durable process orchestration and human tasks; its remote policy permits only selected APAC regions, so confirm India eligibility per role.

Do not claim professional use of a technology solely because this project contains it. Describe the implementation and what you learned honestly.
