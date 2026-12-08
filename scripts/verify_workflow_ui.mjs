import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';

const browser = await chromium.launch();
try {
  const base = process.env.PORTFOLIO_URL ?? 'http://localhost:5173';
  const password = process.env.PORTFOLIO_PASSWORD;
  const page = await browser.newPage(password ? {httpCredentials: {username: 'demo', password}} : {});
  await page.goto(base);
  await expect(page.getByRole('heading', {name: 'Workflow builder'})).toBeVisible();
  const selection = page.getByRole('combobox', {name: 'Select workflow'});
  await expect(selection).not.toHaveValue('', {timeout: 60_000});
  assert.match(await selection.locator('option:checked').innerText(), /Synthetic product review outreach/);

  const createResponse = page.waitForResponse(response => response.url().endsWith('/api/v1/workflows') && response.request().method() === 'POST');
  await page.getByRole('button', {name: 'New workflow'}).click();
  const createdResponse = await createResponse;
  assert.equal(createdResponse.status(), 201, await createdResponse.text());
  await expect(page.getByRole('textbox', {name: 'Workflow name'})).toHaveValue(/^New workflow/);
  const name = `UI graph runtime check ${Date.now()}`;
  await page.getByRole('textbox', {name: 'Workflow name'}).fill(name);
  const before = await page.locator('.workflow-node').count();
  await page.getByRole('combobox', {name: 'Node type to add'}).selectOption('follow_up');
  await page.getByRole('button', {name: 'Add node'}).click();
  await expect(page.locator('.workflow-node')).toHaveCount(before + 1);
  const newNode = await page.locator('.workflow-node code').last().innerText();

  await page.getByRole('combobox', {name: 'Edge source'}).selectOption({label: 'Schedule polite reminder'});
  await page.getByRole('combobox', {name: 'Edge target'}).selectOption({label: 'Schedule follow-up'});
  await page.getByRole('button', {name: 'Add edge'}).click();
  const saveResponse = page.waitForResponse(response => response.url().includes('/api/v1/workflows/') && response.request().method() === 'PUT');
  await page.getByRole('button', {name: 'Save graph'}).click();
  const response = await saveResponse;
  assert.equal(response.status(), 200, await response.text());
  const saved = await response.json();
  assert.equal(saved.name, name);
  assert.ok(saved.nodes.some(node => node.id === newNode && node.type === 'follow_up'));
  assert.ok(saved.edges.some(edge => edge.source === 'follow_up' && edge.target === newNode));

  const runResponse = page.waitForResponse(result => result.url().includes(`/api/v1/workflows/${saved.id}/runs`) && result.request().method() === 'POST');
  await page.getByRole('button', {name: 'Run campaign draft'}).click();
  const started = await runResponse;
  assert.equal(started.status(), 201, await started.text());
  const initialRun = await started.json();
  await expect(page.getByText(/Outreach draft · draft/)).toBeVisible();
  await expect(page.getByText('outbound sent: false')).toBeVisible();
  await expect(page.getByText('external payments sent: false')).toBeVisible();

  const eventPath = `/api/v1/workflows/${saved.id}/runs/${initialRun.runId}/events`;
  await page.getByRole('textbox', {name: 'Synthetic participant reply'}).fill(
    'I tested the project dashboard by reviewing three mock tasks for about fifteen minutes. I filtered the task list to pending items, opened each task, and switched between the summary and detail tabs. The pending filter reset every time I changed tabs, so I had to apply it again before comparing the tasks. Please keep the selected filter when switching tabs and explain what the completion badge means.',
  );
  const reviewResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith(eventPath));
  await page.getByRole('button', {name: 'Inject product review reply'}).click();
  const evaluated = await reviewResponse;
  assert.equal(evaluated.status(), 201);
  const reviewedRun = await evaluated.json();
  assert.equal(reviewedRun.status, 'awaiting_human', JSON.stringify(reviewedRun.state.review_evaluation));
  if (reviewedRun.state.review_evaluation?.eligible) {
    await expect(page.getByText(/Review check · eligible for human approval/)).toBeVisible({timeout: 120_000});
  } else {
    assert.equal(reviewedRun.state.review_evaluation?.manual_review_required, true, JSON.stringify(reviewedRun.state.review_evaluation));
    assert.ok(['mock', 'unavailable'].includes(reviewedRun.state.review_evaluation?.provider));
    assert.equal(reviewedRun.state.ledger, undefined);
    await expect(page.getByText(/Review check · manual verification required/)).toBeVisible({timeout: 120_000});
  }

  const approvalResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith(`/api/v1/workflows/${saved.id}/runs/${initialRun.runId}/approve`));
  if (reviewedRun.state.review_evaluation?.manual_review_required) {
    await page.getByRole('textbox', {name: 'Manual review note'}).fill('I verified concrete product use and actionable feedback against the tenant policy.');
    await page.getByRole('checkbox', {name: 'I reviewed the evidence'}).check();
  }
  await page.getByRole('button', {name: /Approve (after manual review|simulated reward)/}).click();
  const approvedResponse = await approvalResponse;
  assert.equal(approvedResponse.status(), 200, await approvedResponse.text());
  await expect(page.locator('.run-details')).toContainText(/Approval basis · (manual_review|ai_eligible_human_approval)/);
  await expect(page.getByText(/Simulated ledger · simulated_credited/)).toBeVisible();

  const statusResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith(eventPath));
  await page.getByRole('button', {name: /reward credited/}).click();
  assert.equal((await statusResponse).status(), 201);
  await expect(page.getByText(/Reward status lookup · simulated_credited/)).toBeVisible();
  await expect(page.getByText('Conversation status reply draft')).toBeVisible();
  console.log(`UI-authored graph ${saved.id} v${saved.version} saved ${saved.nodes.length} nodes and ${saved.edges.length} edges, compiled and ran, paused for human approval, recorded its approval basis, and answered ledger status. All external sends/transfers remained false.`);
} finally {
  await browser.close();
}
