import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { start } from "../services/api-gateway/research/research.mjs";
const directory = await mkdtemp(join(tmpdir(), "opsbridge-study-"));
import { assets } from "../services/api-gateway/research/build.mjs";
let app, browser;
async function api(path, body, status = 200) {
  const response = await fetch(
    app.url + "/research-api/studies" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await response.json();
  assert.ok([status].flat().includes(response.status), JSON.stringify(data));
  return data;
}
try {
  app = await start({ directory, assets });
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1366, height: 885 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto(app.url + "/research.html");
  await click("Create study");
  await click("No");
  await page.getByText(/Screened out/).waitFor();
  await click("Yes, join study");
  await click("Use sample response");
  await click("Send answer");
  await page.getByText(/Where did you notice/).waitFor();
  await click("Use sample response");
  await click("Submit interview");
  await page.getByText("Performance").first().waitFor();
  await click("Approve $25 reward");
  await page.getByText("Credited $25 · Simulated").waitFor();
  await page.reload();
  await click("Insights & rewards");
  await page.getByText("Credited $25 · Simulated").waitFor();
  await page.screenshot({ path: ".demo/research-check.png", fullPage: true });
  await click("New study");
  await page.getByLabel("Seats", { exact: true }).fill("1");
  await click("Create study");
  await click("Race for the last seat");
  await page.getByText(/won the last seat/).waitFor();
  await page.getByText("Study full", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  await browser.close();
  browser = null;
  const [, study] = await api("");
  const saved = await api("/" + study._id);
  assert.equal(saved.members.length, 1);
  await app.close();
  app = null;
  app = await start({ directory, assets });
  assert.deepEqual((await api("/" + study._id)).members, saved.members);
  console.log(
    "Chromium interview, approval, reload and MongoDB restart passed",
  );
  const input = {
    title: "Concurrency test",
    role: "Engineering",
    years: 0,
    limit: 50,
    reward: 25,
    screen: "Are you a dashboard user?",
    question: "What went well?",
  };
  await api("", { ...input, limit: 101 }, 400);
  const s = await api("", input, 201);
  const key = "/" + s._id;
  const person = (i) => "P" + String(i + 1).padStart(5, "0");
  const ids = Array.from({ length: 10000 }, (_, i) => i)
    .filter((i) => i % 3 === 0 && i % 17 !== 16)
    .map(person);
  assert.equal(s.matches, ids.length);
  const enroll = (id, status) =>
    api(key + "/enroll", { id, eligible: true }, status);
  await enroll(person(1), 422);
  await enroll(person(33), 422);
  await api(key + "/enroll", { id: ids[0], eligible: false }, 422);
  const latencies = [];
  let accepted = 0,
    full = 0;
  const startTime = performance.now();
  for (let batch = 0; batch < 10; batch++) {
    await Promise.all(
      ids.slice(batch * 100, batch * 100 + 100).map(async (id) => {
        const before = performance.now();
        const result = await enroll(id, [200, 409]);
        latencies.push(performance.now() - before);
        if (result.member) {
          assert.equal(result.replayed, false);
          accepted++;
        } else {
          assert.match(result.error, /Study full/);
          full++;
        }
      }),
    );
  }
  const elapsed = performance.now() - startTime;
  latencies.sort((a, b) => a - b);
  assert.equal(accepted, 50);
  assert.equal(full, 950);
  const filled = await api(key);
  assert.equal(filled.members.length, 50);
  assert.equal(new Set(filled.members.map((m) => m.id)).size, 50);
  console.log({
    matches: s.matches,
    accepted,
    full,
    elapsedMs: Math.round(elapsed),
    rps: Math.round(1000000 / elapsed),
    p50: Math.round(latencies[499]),
    p95: Math.round(latencies[949]),
    p99: Math.round(latencies[989]),
  });
  const id = filled.members[0].id;
  assert.ok((await enroll(id)).replayed);
  await api(key + "/approve", { id }, 409);
  await api(key + "/follow", { id, answer: "Premature submission" }, 409);
  await api(key + "/answer", { id, answer: "The menu is confusing." });
  await api(key + "/answer", { id, answer: "A different response." }, 409);
  const done = await api(key + "/follow", {
    id,
    answer: "The navigation was hard to find.",
  });
  assert.equal(done.member.theme, "Usability");
  const credits = await Promise.all(
    Array.from({ length: 100 }, () => api(key + "/approve", { id })),
  );
  assert.equal(credits.filter((c) => !c.replayed).length, 1);
  assert.equal(new Set(credits.map((c) => c.member.credit.at)).size, 1);
  assert.equal((await api(key)).members.filter((m) => m.credit).length, 1);
  const tiny = await api("", { ...input, limit: 1 }, 201);
  const race = await Promise.all(
    ids
      .slice(0, 20)
      .map((id) =>
        api("/" + tiny._id + "/enroll", { id, eligible: true }, [200, 409]),
      ),
  );
  assert.equal(race.filter((r) => r.member).length, 1);
  console.log(
    "Validation, stage guards, retries, 100 approval requests and 20 contenders for one seat passed",
  );
} finally {
  await browser?.close();
  await app?.close();
  await rm(directory, { recursive: true, force: true });
}
