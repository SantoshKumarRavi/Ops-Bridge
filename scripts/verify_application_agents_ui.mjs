import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';

const base = process.env.PORTFOLIO_URL ?? 'http://localhost:5173';
const password = process.env.PORTFOLIO_PASSWORD;
const browser = await chromium.launch();
const labels = {
  job_discovery: 'Discover jobs',
  job_history: 'Check application history',
  job_screen: 'Screen and verify fit',
  job_prepare: 'Prepare application',
  job_portal: 'Handle application step',
  job_track: 'Track outcome',
};

try {
  const page = await browser.newPage(password ? {httpCredentials: {username: 'demo', password}} : {});
  await page.goto(base);
  const selector = page.getByLabel('Select workflow');
  await expect(selector).not.toHaveValue('', {timeout: 60_000});
  const palette = page.getByLabel('Node type to add');
  for (const type of Object.keys(labels)) {
    await expect(palette.locator(`optgroup[label="Job application agents"] option[value="${type}"]`)).toHaveText(labels[type]);
  }

  const create = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/workflows'));
  await page.getByRole('button', {name: 'Blank workflow'}).click();
  const created = await create;
  assert.equal(created.status(), 201, await created.text());
  const workflow = await created.json();
  assert.equal(workflow.nodes.length, 1);
  assert.deepEqual(workflow.edges, []);
  const nonce = Date.now().toString();
  const name = `Synthetic job application verification ${nonce}`;
  await page.getByLabel('Workflow name', {exact: true}).fill(name);
  for (const type of Object.keys(labels)) {
    await palette.selectOption(type);
    await page.getByRole('button', {name: 'Add node', exact: true}).click();
    if (type === 'job_discovery') {
      await page.getByLabel('Operator settings (JSON)').fill(JSON.stringify({
        boards: ['demo'], keywords: ['Engineer'], location: 'India', work_modes: ['remote'],
      }));
    }
    if (type === 'job_screen') {
      await page.getByLabel('Operator settings (JSON)').fill(JSON.stringify({excluded_employers: ['fixture-excluded']}));
    }
  }

  const from = page.getByLabel('Edge source');
  const branch = page.getByLabel('Edge branch');
  const to = page.getByLabel('Edge target');
  const connect = async (source, handle, target) => {
    await from.selectOption({label: labels[source] ?? source});
    await branch.selectOption(handle);
    await to.selectOption({label: labels[target]});
    await page.getByRole('button', {name: 'Add edge', exact: true}).click();
  };
  await connect('Event trigger', 'default', 'job_discovery');
  await from.selectOption({label: labels.job_discovery});
  await expect(to.locator('option').filter({hasText: labels.job_portal})).toHaveCount(0);
  await connect('job_discovery', 'discovered', 'job_history');
  await connect('job_history', 'new', 'job_screen');
  await connect('job_screen', 'apply', 'job_prepare');
  await connect('job_screen', 'apply', 'job_track');
  await connect('job_screen', 'skip', 'job_track');
  await connect('job_prepare', 'ready', 'job_portal');
  await connect('job_portal', 'handoff', 'job_track');
  await connect('job_portal', 'simulated_submission', 'job_track');

  const save = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith(workflow.id));
  await page.getByRole('button', {name: 'Save graph'}).click();
  const saved = await save;
  assert.equal(saved.status(), 200, await saved.text());
  assert.equal((await saved.json()).edges.length, 9);
  await page.reload();
  await selector.selectOption({label: `${name} · v2`});
  await expect(page.locator('.workflow-node')).toHaveCount(7);

  const listing = {
    board: 'demo', listing_id: `eligible-${nonce}`, employer_id: 'fixture-employer', requisition_id: nonce,
    title: 'Synthetic Platform Engineer', location: 'India', work_mode: 'remote',
    posted_at: new Date(Date.now() - 60_000).toISOString(), original_post_verified: true,
    required_skills: ['Python'], min_years: 2, required_fields: ['availability'],
  };
  const listingKey = `${listing.board}/${listing.listing_id}`;
  const input = {listings: [listing, {...listing, listing_id: `skip-${nonce}`, employer_id: 'fixture-excluded'}],
    profile: {skills: ['Python'], years: 3, resume_ref: 'synthetic-resume',
      answers: {availability: {value: 'Four weeks', source: 'synthetic-profile'}}},
    search_observations: [{board: 'demo', keyword: 'Engineer', work_mode: 'remote', status: 'complete', evidence: 'Synthetic export'}],
    portal_results: {[listingKey]: {status: 'manual_step', next_action: 'Upload the simulated résumé.'}}};
  await page.getByLabel('Application input (JSON)').fill(JSON.stringify(input));
  const start = async () => {
    const responsePromise = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/runs'));
    await page.getByRole('button', {name: 'Run saved graph'}).click();
    const response = await responsePromise;
    assert.equal(response.status(), 201, await response.text());
    return response.json();
  };
  const outputs = (run, type) => Object.values(run.state.application_agents).find(result => result.type === type)?.outputs;
  let run = await start();
  assert.equal(run.status, 'awaiting_handoff');
  assert.equal(outputs(run, 'job_screen').apply.length, 1);
  assert.equal(outputs(run, 'job_screen').skip.length, 1);
  assert.deepEqual(new Set(outputs(run, 'job_track').recorded.map(item => item.status)), new Set(['apply', 'skip', 'handoff']));
  await expect(page.getByText('Upload the simulated résumé.', {exact: false}).first()).toBeVisible();
  const runId = run.runId;
  await page.getByLabel('Simulated portal results (JSON)').fill(JSON.stringify({
    [listingKey]: {status: 'receipt_seen', receipt: `fixture-receipt-${nonce}`},
  }));
  const event = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/events'));
  await page.getByRole('button', {name: 'Resume handoff'}).click();
  const resumed = await event;
  assert.equal(resumed.status(), 201, await resumed.text());
  run = await resumed.json();
  assert.equal(run.runId, runId);
  assert.equal(run.status, 'completed');
  assert.equal(outputs(run, 'job_portal').simulated_submission[0].receipt, `fixture-receipt-${nonce}`);

  const originalRequest = resumed.request();
  // Let Playwright generate transport headers and handle Basic auth on the same origin.
  assert.equal(new URL(resumed.url()).origin, new URL(base).origin);
  const originalHeaders = await originalRequest.allHeaders();
  const headers = Object.fromEntries(Object.entries(originalHeaders).filter(([name]) =>
    ['content-type', 'x-opsbridge-portfolio', 'x-provider-event-id', 'x-tenant-id', 'x-actor-id'].includes(name)));
  const replay = await page.request.post(resumed.url(), {
    headers, data: originalRequest.postData(), maxRedirects: 0,
  });
  assert.equal(replay.status(), 201, await replay.text());
  assert.deepEqual(await replay.json(), run);
  const retry = await start();
  assert.equal(outputs(retry, 'job_history').duplicate[0].job.listing_id, listing.listing_id);
  assert.equal(outputs(retry, 'job_history').previously_decided.length, 1);
  assert.equal(outputs(retry, 'job_portal'), undefined);
  console.log('Application catalog UI passed. All six nodes were added manually. The saved graph routed apply and skip, resumed handoff, and reused persisted history on retry.');
} finally {
  await browser.close();
}
