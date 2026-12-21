# Dynamic workflow builder and outreach demo

## Job application agents

Choose **Blank workflow** to start with a single event trigger. The **Job application agents** group in **Add node** lists the six operators below. Add the agents you need, edit their settings in the inspector, then connect the branches you want to run. The target selector filters connections by payload type. A saved graph can leave a branch unwired. The branch's output is still available in the run details.

| Agent ID | Input | Branches |
| --- | --- | --- |
| `job_discovery` | Run input with `listings` or `imported_listings` and optional `search_observations` | `discovered` → listings, plus search coverage |
| `job_history` | Listings | `new` → listings. `duplicate` and `previously_decided` → outcomes with the original record reference when available |
| `job_screen` | Listings and a run-level `profile` | `apply` → fit evidence. `skip` and `needs_review` → outcomes with reasons |
| `job_prepare` | Fit evidence and the run-level profile | `ready` → drafts with answer sources. `needs_review` → missing requirements |
| `job_portal` | Drafts and optional `portal_results` | `handoff`, `needs_review`, and `simulated_submission` → outcomes |
| `job_track` | Fit evidence or outcomes | `recorded` → outcomes with record references |

The catalog endpoint returns each agent's stable ID, settings schema, defaults, accepted payloads, and branch types. Each agent can also run independently with the matching data supplied as `listings`, `fits`, `drafts`, or `outcomes` in the run input. The editor's **Application input (JSON)** field takes that object directly. API callers pass it in `input.application`. Use synthetic records and opaque résumé and answer-source references throughout.

Discovery settings include `boards`, `keywords`, `max_age_hours`, `location`, and `work_modes`. For a CLI-format import, pass the JSON listing rows as `imported_listings`. These rows use `source`, `title`, `company`, `url`, and optional listing and evidence fields. URL data is used to derive an identifier when a source ID is missing. Coverage reports the supplied observations for each board, keyword, and work-mode pass. A pass with missing observation evidence is marked unverified. Screening settings support employer exclusions, recency, applicant limits, locations, modes, direct hiring, and compensation floors. Screening evaluates explicitly supplied skills and experience. It routes missing evidence for review. Preparation takes a `profile.resume_ref` and a `profile.answers` map whose values have `value` and `source` fields.

The portal simulator hands off a draft when it lacks a matching receipt and exposes the next action and the listing key. To resume the same run, enter a map keyed by `board/listing_id` in **Simulated portal results (JSON)**, for example `{"demo/fixture-job":{"status":"receipt_seen","receipt":"fixture-receipt"}}`. The runtime uses the saved draft and screening result when applying the update. Tracking records decisions in PostgreSQL by tenant, actor, job identity, and outcome, and the history agent checks both employer requisition and source listing identifiers. A successful resume commits its run, history records, and event receipt together. Replaying the same event ID returns the recorded response.

The job-application catalog runs from imported listings and synthetic portal results. The verified paths use the existing LangGraph runtime and local PostgreSQL. No job-application workflow is installed by default.

## Recruiting lifecycle

Choose **Recruiting template** in the workflow editor. Its graph includes job description drafting, simulated publishing, posting metrics, a revision branch, applicant intake, interview coordination, and offer handoff. Task nodes accept a draft template and an optional assistant mode. A recruiter advances each checkpoint with a note and can choose the revision branch when reviewing posting metrics. Interview selection and offer approval are recruiter decisions.

The run uses synthetic counts and draft artifacts. Run `node scripts/verify_recruiting_ui.mjs` to save a graph and step through the revision path from the job description to offer handoff. The original outreach template is still available from the workflow selector.

## What is implemented

The Operations dashboard saves a visual workflow definition through the Express API gateway. Definitions and runs are tenant-scoped in PostgreSQL. A saved definition has a version and creator metadata. The AI runtime validates the graph and compiles its nodes and edges into a fresh LangGraph for each execution; it does not select a hard-coded workflow by name.

The editor can select and add supported nodes, remove nodes, edit node labels/settings/positions, add branch-aware edges, and save a new graph version. The supported operators appear at `GET /api/v1/workflows/nodes`. They are a bounded catalog of business operations, not user-supplied Python, SQL, URLs, or shell commands. Graph validation checks IDs, types, settings size, edge targets, a single start, reachability, acyclic order, and the required branch outputs.

`POST /api/v1/workflows/{id}/runs` starts a run. `POST /api/v1/workflows/{id}/runs/{runId}/events` adds a synthetic event through the authenticated gateway. The signed local LinkedIn sandbox webhook (`POST /webhooks/generic/linkedin`) validates its demo secret, tenant/workflow/run identifiers, event type, and synthetic participant ID, runs the same saved graph, then publishes a minimized integration event to Kafka. Invalid signatures are rejected. `POST /api/v1/workflows/{id}/runs/{runId}/approve` requires the gateway reviewer/admin role and resumes a pending eligible run.

## The included product-review scenario

The starter graph is created in the UI if the workspace has no saved graph. Its synthetic tenant policy is indexed in the same PostgreSQL + pgvector/lexical RAG path used by the AI runtime. The workflow contains a campaign draft, incoming-reply router, tenant-policy retrieval, AI completion check, clarification branch, human approval gate, simulated ledger, ledger status lookup, and scheduled follow-up branch.

- The outreach node produces a draft and a simulated `$10` offer for synthetic participants. The LinkedIn sandbox is not an authorized LinkedIn connection and cannot send a message.
- The inbound Hono event carries only a synthetic reply into the saved graph. The AI compares concrete review detail against tenant policy and returns an advisory result. A vague claim routes to a clarification draft; provider unavailability routes to a distinct manual-review branch and pauses before any credit.
- A reviewer must approve an AI-eligible claim. When the provider is unavailable, the UI asks the reviewer to confirm they inspected the reply and policy evidence, then requires a written review note; the API rejects manual approval without one. That action is recorded with `approvalBasis: manual_review`, distinct from `ai_eligible_human_approval`. No model failure is interpreted as proof of completion. Approval writes a run-scoped demo ledger record; it never transfers funds. A later status question reads that record and prepares a reply draft.
- No-reply runs write a due time in PostgreSQL. The AI runtime's scheduler claims due rows with `FOR UPDATE SKIP LOCKED` and marks a simulator follow-up as `simulated_sent`. No email, LinkedIn message, or other external delivery is performed.
- Every run response declares `outboundMessagesSent: false` and `externalPaymentsSent: false`.

The persistence boundary, role gate, delivery stub and ledger are deliberate demo implementations. There is no LinkedIn OAuth implementation, account authorization, production LinkedIn messaging webhook, real reward payout, workflow retry policy, or distributed scheduler deployment in this demo. A real provider would need a separate reviewed adapter, provider access, user consent, idempotency, secret management and integration tests before enabling external actions. No credentials should be entered into this sandbox workflow.

## Run and test locally

Start the local Compose demo using the repo's documented launcher. In this Windows setup Docker Desktop Compose publishes Redis on `16379` because another local Redis-compatible service owns `6379`. Open the Operations dashboard at `http://localhost:5173` and wait for the saved workflow name and graph canvas to appear.

Run the UI-to-runtime graph check and full synthetic workflow check from the repository root:

```powershell
node scripts/verify_workflow_ui.mjs
python scripts/verify_workflow_runtime_e2e.py --wait-followup
```

The browser check creates a workflow, adds a node and branch edge in the Operations editor, saves a new graph version, and runs that saved topology. It creates a draft campaign, evaluates a detailed synthetic reply, pauses at the reviewer gate, records the approval basis, and asks a status question against the simulated ledger. If OpenRouter is unavailable, the check verifies that the graph pauses for manual review and labels the eventual reviewer action accordingly. It creates synthetic workflow records in the local demo database. The API scenario check creates a separate synthetic tenant/workflow, indexes the synthetic policy, rejects an invalid graph and invalid webhook secret, starts a campaign for two synthetic recipients, injects a signed reply via Hono, verifies policy retrieval and AI evaluation/manual fallback, checks that a claim waits for human approval before simulated credit, asks a status question against the tenant ledger, checks cross-tenant isolation, exercises clarification when the model is available (or the manual-review fallback during provider outage), and waits for the background follow-up simulator. The command saves `.demo/dynamic-workflow-e2e.json`.

## External messaging providers

LinkedIn remains a simulator. Creating a LinkedIn developer app alone does not grant its restricted messaging permissions; the official [Communications APIs](https://learn.microsoft.com/en-us/linkedin/shared/integrations/communications/overview) require LinkedIn authorization. A unified vendor such as [Unipile](https://developer.unipile.com/v2.0/docs/linkedin-quickstart) offers hosted account linking and can remove the need to build LinkedIn OAuth screens, but it still requires a vendor account/dashboard, API key, a user-linked account, and connected-account billing. That is a separate vendor integration path, not access to LinkedIn's official API. LinkedIn's [automated activity guidance](https://www.linkedin.com/help/linkedin/answer/a1341543) and [User Agreement](https://www.linkedin.com/legal/user-agreement) prohibit unauthorized automated activity, including sending messages; third-party automation can put the connected account at risk. OpsBridge does not connect it or send LinkedIn messages. Use the official LinkedIn API only after access is granted, or keep this demo in simulator mode. For business WhatsApp, use the existing Meta WhatsApp Cloud adapter and its approved credentials/templates rather than the vendor's non-official WhatsApp route.

Fast graph compiler/validator tests:

```powershell
python -m unittest services.ai-runtime.tests.test_workflow_engine -v
```

After editing the dashboard, rebuild it with Compose's Node 24 workspace dependency volume:

```powershell
docker exec opsbridge-operations-dashboard-1 npm --workspace apps/operations-dashboard run build
```

The E2E command invokes the configured OpenRouter provider for review evaluation. The existing `.env` file is loaded by Compose inside the AI runtime; its value must not be copied to the browser, printed, or committed. The configured key is present and valid, but on 2026-12-07 a harmless direct chat request to `liquid/lfm-3-1.7b:free` returned HTTP 429 (`free-models-per-day`). This is the account's current free-model daily limit, not an invalid key. Free-model calling can resume when the provider's limit resets; paid-model use requires available account credits and an explicit model/configuration change. Until a request succeeds, the workflow leaves claims uncredited and requires the manual-review path. Recheck provider pricing and limits before changing the model.

## Expected result

When the configured model confirms an eligible review, the run first has `status: awaiting_human` and no ledger entry. If the provider fails, it still pauses at `awaiting_human` with `manual_review_required: true` and `eligible: false`; the UI explicitly asks for a human evidence check and written note. An authorized reviewer can then create a recorded manual-review basis, which produces `simulated_credited`, `10 USD`, `externalTransfer: false`. The next status event reports that ledger state in a draft. The campaign message, clarification, status reply and scheduled reminder remain drafts/simulator events. No LinkedIn account, real recipient, external message or money is used.
