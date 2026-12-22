# Research studio for the CleverX interview

Show how a researcher finds qualified participants, limits enrollment, asks a relevant follow-up and reviews evidence before issuing a simulated reward. This is an independent OpsBridge portfolio example. It makes no claim about CleverX's internal architecture or traffic.

[Open Research studio](https://opsbridge-research.onrender.com/research.html) · [Measured results](#measured-results) · [Verification script](../scripts/verify_research.mjs)

## Start locally

From the OpsBridge repository root, run `npm run research`. Wait for the Research studio URL. Leave the terminal running. Open the printed local URL or choose **Research studio** on the local Operations dashboard. The ordinary `npm run demo` does not start this extra service. Research runs independently of the rest of the stack.

On a fresh checkout, install dependencies first. Use Node 24 for the wider workspace. This feature was tested with Node 22.16.0 and npm 10.9.2 on Windows.

```powershell
npm ci
npm ci --prefix services/api-gateway/research
npm run research
```

The first run downloads MongoDB 7.0.24 (about 600 MB on this Windows machine). Allow disk space for extraction and WiredTiger data. No Docker, API key or paid service is needed. Ctrl+C stops the terminal process. Studies persist under `.demo/research-db`. Only run one demo against that directory at once. Use a new study to repeat the walkthrough. Use another terminal for tests.

**Use synthetic text only.** Anyone who can reach this instance can act as researcher or participant. The HTTP server and database bind to loopback. There is no sign-in, tenant separation, public invitation, external AI call, audio/video recording or real payment in this module. Do not expose it through a public tunnel. Hosted workflows and mobile apps are unchanged.

## Three-minute interview walkthrough

1. **Show the audience.** Open *Developer dashboard experience*. The local example prepared on December 19 has 2,157 opted-in engineers with at least five years of experience out of 10,000 profiles. Two of three seats are reserved. On a clean machine, click **Create study** with the defaults and finish two interviews using the steps below, or set Seats to 1 for an immediate race.
2. **Show the screener.** Click **No**. The count stays the same. The screener can be edited when creating a study. Yes must always be the qualifying answer. For a normal enrollment click **Yes, join study**. To keep the last seat available for the race, leave it open.
3. **Provoke a race.** When one seat remains, click **Race for the last seat**. This sends two real HTTP requests with different synthetic IDs. Show the winner, the full-study response and the unchanged limit. Open **Interviews** to see the roster. Repeat with a fresh one-seat study.
4. **Demonstrate the moderator.** Select the enrolled participant. Click **Use sample response**, then **Send answer**. The speed complaint leads to a question about delays. Use the sample again or type a detailed example and click **Submit interview**. For a contrasting example, enter “The menu was confusing and I could not find the logs.” Explain which search control was hard to find.
5. **Review evidence.** Open **Insights & rewards**. Read the quote behind each suggested theme. Check that Completed increased before Credited changed. Click **Approve $25 reward** on a completed response. Show the stable study/participant reference, timestamp and total. Reload and reopen the tab to show persistence. The prepared study starts with one approved interview and one awaiting review.

![Prepared study with one seat left](research-studio-race.png)

## Interview explanation

> I extended OpsBridge with a local study workflow using React, Express, Node.js and MongoDB. The tricky part was enforcing a quota when two eligible participants arrived together. The server checks membership and remaining capacity in the same database write. I also made approval conditional on the interview still awaiting review. I tested 1,000 enrollment attempts against 50 seats and 100 concurrent approvals against one interview. The final counts were 50 participants and one simulated credit. Those were local synthetic tests.

### Issues encountered during development

| Observation | Change and evidence |
| --- | --- |
| Docker Desktop's Linux engine was unavailable. | Used a managed local mongod process in the existing repository. The browser and HTTP tests ran against MongoDB without Docker. PostgreSQL ownership of onboarding records stayed unchanged. |
| The first MongoDB cold start exceeded the default 10-second timeout. | Increased the launch allowance to 60 seconds. Subsequent startup and a stop/restart with saved records passed. The original download was already cached for those runs, so the exact cause of the cold-start delay is uncertain. |
| TypeScript could not find declarations for react-dom/client (TS7016). | Added @types/react-dom to the dashboard's development dependencies. The focused type check passed. |

### Failure cases deliberately tested

These are engineering risks exercised in tests. Avoid presenting them as incidents affecting real users.

- **Overbooking.** A separate read followed by an unconditional insert could let both contenders take the same seat. A single MongoDB update checks that the participant is absent and the size of members is below the limit before pushing the member. The database decides the winner.
- **Retries after a lost response.** A participant already enrolled still gets the existing record when the study is full. The same answer can be replayed. A changed answer at an old step receives HTTP 409. Study creation itself has no retry key.
- **Double rewards.** Approval updates the matched member only from review to credited and writes the credit in the same operation. Retrying returns the original entry. This guarantee covers the embedded simulated record only. A payment provider would need a durable dispatch record, a provider idempotency key and reconciliation.
- **Out-of-order actions.** The server rejects a follow-up before the first answer and approval before submission. A missing opt-in, wrong role or negative screen fails before reserving a seat.

## Measured results

Windows loopback, December 19, 2026. One Node process and one standalone MongoDB instance. The harness seeds 10,000 synthetic profiles, then uses an Engineering study with zero minimum years for the load phase. That filter matched 3,138 profiles. The five-year example in the UI uses a different filter.

| Check | Observed |
| --- | --- |
| 1,000 distinct eligible IDs, 10 sequential batches of 100 requests | 50 enrolled, 950 expected full-study conflicts, 50 distinct members |
| First run | 3.848 seconds, 260 requests/s, p50 335 ms, p95 515 ms, p99 534 ms |
| Repeat run with browser race test | 3.783 seconds, 264 requests/s, p50 342 ms, p95 491 ms, p99 520 ms |
| Separate race for one seat | 20 requests, one successful enrollment |
| Approval burst for one completed interview | 100 requests, one new credit, 99 replays with the original timestamp |
| Storage recovery | The recorded member, answers and credit matched after restarting MongoDB |

Timing covers HTTP requests through JSON parsing and assertions. Startup, panel seeding and other tests are excluded. p95 of 491 ms means 95% of attempts finished in 491 ms or less in the repeat run. **264 requests/s includes rejections.** This figure measures attempted enrollment throughput only. No multi-host, failover or sustained production test was run.

## Architecture and tradeoffs

- The [dashboard](../apps/operations-dashboard/src/main.tsx) links to a [React view](../apps/operations-dashboard/src/research.tsx) on localhost. [Vite](../services/api-gateway/research/build.mjs) bundles the page into `.demo/research-web`. The [launcher](../services/api-gateway/research/demo.mjs) serves that build and the API on 127.0.0.1 port 5186.
- [Express and MongoDB](../services/api-gateway/research/research.mjs) own the synthetic panel and studies only. A unique profile ID index prevents duplicate IDs. A compound index covers role, opt-in, experience and ID. The UI shows up to 12 top remaining matches. The full matched count is calculated on creation. A negative screen consumes no capacity and is not saved as permanent disqualification.
- **State transitions** follow enrolled → follow → review → credited. One study document holds 1–100 seats, with two answers of up to 1,000 characters each. The bound keeps atomic operations simple. A very popular study would concentrate writes on one document. Test contention before expanding. For larger studies consider separate responses, unique membership keys and transactional seat reservations with expiry. Abandoned reservations currently stay occupied.
- **Local moderation** uses a small nearest-centroid text classifier. It compares normalized English word counts to four groups of sample phrases. The opening response selects a fixed probe. Both answers determine the suggested theme. Unmatched vocabulary leads to Other. The model cannot reliably interpret negation or sentiment, and accuracy has not been benchmarked. Human review controls simulated credits.
- **Boundaries.** The local studio has its own study records and embedded credits. It does not write to the existing outreach ledger or run the LangGraph workflow. The UI combines both roles for a single presenter. Real use would require authentication, permission checks, consent records and a separate participant surface.

### HTTP contract

Base path is `/research-api/studies`. POST requests use JSON. For member actions, id is the panel ID. Study IDs are server-generated UUIDs.

| Method and suffix | Input and result |
| --- | --- |
| GET / | Study summaries, newest first |
| POST / | title, role, years (0–15), limit (1–100), reward (1–500 whole USD), screen and question. Returns 201 with the created study. |
| GET /:studyId | Study, members and top remaining candidates |
| POST /:studyId/enroll | id and eligible boolean. The server independently checks the stored profile. |
| POST /:studyId/answer | id and answer. Returns the follow-up probe. |
| POST /:studyId/follow | id and answer. Returns the suggested theme and review state. |
| POST /:studyId/approve | id. Returns the recorded credit. |

Successful member actions return member and replayed. Malformed input returns 400, unknown studies return 404, conflicting state or capacity returns 409 and failed screening returns 422. The studio rejects cross-origin writes and requires JSON. These checks do not establish user identity.

## Repeat verification

Install the browser once if missing, then run from the repository root.

```powershell
npx playwright install chromium
npm run research:check
node_modules/.bin/tsc.cmd --noEmit --moduleResolution bundler --module ESNext --target ES2022 --jsx react-jsx --skipLibCheck --types vite/client apps/operations-dashboard/src/research.tsx
```

The check builds current assets, creates a temporary database, exercises Chromium, saves `.demo/research-check.png`, restarts the database and runs HTTP tests. It removes its temporary data and leaves the presenter's study untouched. The final run passed, including the one-seat browser race. An additional local Vite preview and Chromium check followed the Operations dashboard link and prepared two interviews in the running demo. The focused type check passed. Vite reported ignored use-client directives in Lucide icons. npm reported workspace engine and cleanup warnings on Windows. The full monorepo suite and hosted deployment were outside this verification.
