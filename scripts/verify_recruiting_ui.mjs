import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const base = process.env.PORTFOLIO_URL ?? 'http://localhost:5173';
const password = process.env.PORTFOLIO_PASSWORD;
const browser = await chromium.launch();
try {
  const context = await browser.newContext(password ? {httpCredentials: {username: 'demo', password}} : {});
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  await page.goto(base);
  await page.getByLabel('Select workflow').locator('option', {hasText: 'Synthetic product review outreach'}).waitFor({state: 'attached'});
  const creation = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/workflows'));
  await page.getByRole('button', {name: 'Recruiting template'}).click();
  const created = await creation;
  assert.equal(created.status(), 201, await created.text());
  await page.getByRole('heading', {name: 'Run the synthetic recruiting workflow'}).waitFor();
  await page.getByLabel('Workflow name', {exact: true}).fill('Synthetic recruiting UI verification');
  const saved = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().includes('/workflows/'));
  await page.getByRole('button', {name: 'Save graph'}).click();
  const savedResponse = await saved;
  assert.equal(savedResponse.status(), 200, await savedResponse.text());
  assert.equal((await savedResponse.json()).version, 2);
  await page.getByRole('textbox', {name: 'Job title'}).fill('Synthetic Workflow Analyst');
  const started = page.waitForResponse(response => response.request().method() === 'POST' && /\/runs$/.test(response.url()));
  await page.getByRole('button', {name: 'Run recruiting workflow'}).click();
  const initialResponse = await started;
  assert.equal(initialResponse.status(), 201);
  let run = await initialResponse.json();
  assert.equal(run.state.checkpoint.node, 'review_job');
  assert.match(run.state.tasks.draft_job.artifact, /Synthetic Workflow Analyst/);
  assert.equal(run.state.tasks.publish_job, undefined);

  const steps = [
    ['review_job', 'Approve and continue', 'review_metrics'],
    ['review_metrics', 'Request revision', 'review_revision'],
    ['review_revision', 'Approve and continue', 'review_applicants'],
    ['review_applicants', 'Approve and continue', 'review_interview'],
    ['review_interview', 'Approve and continue', 'review_offer'],
    ['review_offer', 'Approve and continue', null],
  ];
  for (const [current, button, next] of steps) {
    assert.equal(run.state.checkpoint.node, current);
    await page.getByRole('textbox', {name: 'Recruiter decision note'}).fill(`Synthetic recruiter review for ${current}.`);
    const approval = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/approve'));
    await page.getByRole('button', {name: button}).click();
    const response = await approval;
    assert.equal(response.status(), 200);
    run = await response.json();
    if (next) {
      assert.equal(run.status, 'awaiting_human');
      assert.equal(run.state.checkpoint.node, next);
    }
  }
  assert.equal(run.status, 'completed');
  assert.match(run.state.tasks.revise_job.artifact, /Synthetic Workflow Analyst/);
  assert.match(run.state.tasks.monitor.artifact, /40 synthetic views and 2 synthetic applications/);
  assert.ok(run.state.tasks.republish && run.state.tasks.interview && run.state.tasks.offer && run.state.tasks.complete);
  assert.equal(run.state.checkpoint_decisions.length, steps.length);
  assert.equal(run.providerSafety.outboundMessagesSent, false);
  await page.getByText('Offer handoff agent', {exact: true}).last().waitFor();
  assert.ok(await page.getByLabel('Select workflow').locator('option', {hasText: 'Synthetic product review outreach'}).count());
  console.log(`Recruiting UI passed. Run ${run.runId} reached offer handoff after six recorded decisions, including a posting revision.`);
} finally {
  await browser.close();
}
