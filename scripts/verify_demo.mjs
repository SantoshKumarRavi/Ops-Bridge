import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium, expect} from '@playwright/test';

const fixture = process.env.DEMO_FIXTURE_PATH ?? fileURLToPath(new URL('../tests/postman/fixtures/synthetic-document.txt', import.meta.url));
const offline = process.argv.includes('--offline');
const compose = process.argv.includes('--compose');
const browser = await chromium.launch();
async function waitForHttp(url) {
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error(`Timed out waiting for ${url}`);
}
try {
  const context = await browser.newContext();
  const operations = await context.newPage();
  const liveEvents = [];
  operations.on('websocket', socket => {
    socket.on('framereceived', ({payload}) => liveEvents.push(JSON.parse(payload.toString())));
  });
  await waitForHttp('http://localhost:5173/');
  await operations.goto('http://localhost:5173');
  await expect(operations.getByRole('heading', {name: 'Onboarding overview'})).toBeVisible();
  const portal = await context.newPage();
  const portalUrl = await operations.getByRole('link', {name: '+ New worker'}).getAttribute('href');
  await waitForHttp(new URL(portalUrl, 'http://localhost:5173').toString());
  await portal.goto(portalUrl);

  const worker = 'Postman Example Worker';
  const role = `Synthetic demo check ${Date.now()}`;
  await portal.getByLabel('Full name').fill(worker);
  await portal.getByLabel('Email address').fill(`demo-${Date.now()}@example.invalid`);
  await portal.getByLabel('Role', {exact: true}).fill(role);
  const created = portal.waitForResponse(response => response.url().endsWith('/api/v1/cases') && response.request().method() === 'POST');
  await portal.getByRole('button', {name: /Save and continue/}).click();
  const createResponse = await created;
  assert.equal(createResponse.status(), 201);
  const {id} = await createResponse.json();
  await portal.getByLabel('Choose document').setInputFiles(fixture);
  await portal.getByRole('button', {name: /Upload for secure review/}).click();
  await expect(portal.getByRole('status')).toContainText('Document queued for processing');

  const review = await context.newPage();
  const reviewUrl = await operations.getByRole('link', {name: 'Review queue'}).getAttribute('href');
  await waitForHttp(new URL(reviewUrl, 'http://localhost:5173').toString());
  await review.goto(reviewUrl);
  const reviewCase = review.locator('.case').filter({hasText: id});
  await expect(reviewCase).toBeVisible({timeout: 55_000});
  await reviewCase.getByText('Review evidence').click();
  await expect(reviewCase.locator('.evidence').getByText(compose ? 'Identity Document Review' : 'Demo onboarding policy for synthetic records', {exact: false})).toBeVisible({timeout: 15_000});
  await expect(reviewCase.getByText('Missing work eligibility document')).toBeVisible();
  const providerEvidence = reviewCase.locator('.evidence').getByText(/Extraction provider ·/);
  await expect(providerEvidence).toBeVisible();
  const extractionProvider = await providerEvidence.textContent() ?? '';
  if (offline) expect(extractionProvider).toContain('mock');
  else if (compose) expect(extractionProvider).toMatch(/openrouter|unavailable/i);
  else expect(extractionProvider).toContain('openrouter');
  const usedOpenRouter = /openrouter/i.test(extractionProvider);
  if (usedOpenRouter) await expect(reviewCase.getByText('DEMO-POSTMAN-0001', {exact: true})).toBeVisible();

  const reason = 'Synthetic demo check: work eligibility document required.';
  review.once('dialog', dialog => dialog.accept(reason));
  await reviewCase.getByRole('button', {name: 'Request changes'}).click();
  await expect(review.getByText(`Decision recorded for ${worker}.`)).toBeVisible();
  await expect(reviewCase).toHaveCount(0);
  await portal.bringToFront();
  await expect(portal.getByRole('status')).toContainText('Changes requested', {timeout: 15_000});

  await operations.bringToFront();
  await operations.getByRole('textbox', {name: 'Search worker or case'}).fill(role);
  await operations.getByRole('button', {name: 'Refresh cases'}).click();
  const row = operations.getByRole('row').filter({hasText: role});
  await expect(row).toContainText('Changes Requested');
  await row.getByRole('button', {name: `View activity for ${worker}`}).click();
  const activity = operations.getByRole('region', {name: 'Case activity'});
  await expect(activity).toContainText(reason);
  await expect(activity).toContainText('Document · Processed');
  await expect(activity).toContainText('Case · Changes Requested');
  if (compose) {
    await expect.poll(() => liveEvents.some(event => event.caseId === id && event.eventType === 'case.changes_requested'),
      {timeout: 30_000, message: 'The same case decision reaches the operations WebSocket through the outbox'}).toBe(true);
    const graph = await context.request.post('http://localhost:8010/graphql', {
      headers: {'X-Tenant-Id': 'demo-tenant'},
      data: {query: 'query ($id: ID!) { case(caseId: $id) { id status workerName } }', variables: {id}},
    });
    assert.equal(graph.status(), 200);
    assert.deepEqual((await graph.json()).data?.case, {id, status: 'changes_requested', workerName: worker});
    const telemetry = await context.request.post('http://localhost:8080/api/v1/telemetry', {
      headers: {'X-Tenant-Id': 'demo-tenant'},
      data: {deviceId: 'synthetic-browser', eventType: 'demo.case_verified', metrics: {cases: 1}},
    });
    assert.equal(telemetry.status(), 202);
    assert.equal((await telemetry.json()).tenantId, 'demo-tenant');
  }

  const integrations = await context.newPage();
  const integrationsUrl = await operations.getByRole('link', {name: 'Integrations'}).getAttribute('href');
  await waitForHttp(new URL(integrationsUrl, 'http://localhost:5173').toString());
  await integrations.goto(integrationsUrl);
  const stripe = integrations.locator('.connector').filter({hasText: 'Stripe'});
  await expect(stripe).toContainText('Needs credentials');
  await expect(integrations.getByText('Google Drive', {exact: true})).toBeVisible();
  if (process.env.DEMO_CASE_REPORT_PATH) {
    writeFileSync(process.env.DEMO_CASE_REPORT_PATH, JSON.stringify({caseId: id, tenantId: 'demo-tenant'}) + '\n');
  }
  const extractionMode = offline ? 'mock extraction' : usedOpenRouter ? 'live OpenRouter extraction' : 'safe manual-review fallback after provider failure';
  console.log(`Demo verified with ${extractionMode}. Synthetic case ${id}.`);
} finally {
  await browser.close();
}
