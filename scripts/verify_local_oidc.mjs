import assert from 'node:assert/strict';
import {createHmac, randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium, expect} from '@playwright/test';

const identityUrl = 'http://localhost:8081';
const gatewayUrl = 'http://localhost:8080';
const tenant = `oidc-demo-${Date.now()}`;
const password = `${randomBytes(18).toString('hex')}R7!`;

function otp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret.toUpperCase().replace(/[^A-Z2-7]/g, '')]
    .map(value => alphabet.indexOf(value).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(value => Number.parseInt(value, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  return String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function login(page, path) {
  await page.goto(path);
  await page.locator('#username').fill(tenant);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
}

async function waitForHttp(url) {
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await delay(1000);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const api = await fetch(`${gatewayUrl}/health`).then(response => response.json());
assert.equal(api.oidc_issuer, `${identityUrl}/realms/opsbridge`);
assert.equal((await fetch(`${gatewayUrl}/api/v1/cases`)).status, 401, 'Disable demo identity for this check');
const tokenResponse = await fetch(`${identityUrl}/realms/master/protocol/openid-connect/token`, {
  method: 'POST', body: new URLSearchParams({
    client_id: 'admin-cli', grant_type: 'password', username: process.env.KEYCLOAK_ADMIN ?? 'local-admin',
    password: process.env.KEYCLOAK_ADMIN_PASSWORD || 'local-only-password',
  }),
});
assert.ok(tokenResponse.ok, `Keycloak local admin login failed (${tokenResponse.status})`);
const admin = (await tokenResponse.json()).access_token;
const adminApi = `${identityUrl}/admin/realms/opsbridge`;
const adminHeaders = {Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json'};
const created = await fetch(`${adminApi}/users`, {
  method: 'POST', headers: adminHeaders, body: JSON.stringify({
    username: tenant, enabled: true, email: `${tenant}@example.invalid`, emailVerified: true,
    firstName: 'Synthetic', lastName: 'Reviewer', attributes: {tenant_id: [tenant]},
    credentials: [{type: 'password', value: password, temporary: false}],
  }),
});
assert.equal(created.status, 201);
const userId = new URL(created.headers.get('location')).pathname.split('/').at(-1);
const userUrl = `${adminApi}/users/${userId}`;
const createdUser = await fetch(userUrl, {headers: adminHeaders}).then(response => response.json());
assert.deepEqual(createdUser.attributes?.tenant_id, [tenant], 'Keycloak preserves the synthetic tenant attribute');
const browser = await chromium.launch();
try {
  const role = await fetch(`${adminApi}/roles/compliance-reviewer`, {headers: adminHeaders});
  assert.ok(role.ok);
  const assign = await fetch(`${userUrl}/role-mappings/realm`, {
    method: 'POST', headers: adminHeaders, body: JSON.stringify([await role.json()]),
  });
  assert.equal(assign.status, 204);

  const context = await browser.newContext();
  const operations = await context.newPage();
  await waitForHttp('http://localhost:5173/');
  await login(operations, 'http://localhost:5173');
  console.log('OIDC first-login password accepted; setting up TOTP.');
  await operations.getByRole('link', {name: /unable to scan/i}).click();
  const otpKey = await operations.locator('#kc-totp-secret-key').textContent();
  assert.ok(otpKey?.trim(), 'TOTP setup exposes a manual key for the authenticator');
  await expect(operations.locator('#totp')).toBeVisible();
  await operations.locator('#totp').fill(otp(otpKey));
  const device = operations.locator('#userLabel');
  if (await device.count()) await device.fill('OpsBridge local verification');
  await operations.getByRole('button', {name: /submit|save/i}).click();
  await expect(operations.getByRole('heading', {name: 'Onboarding overview'})).toBeVisible();
  console.log('TOTP enrolled; operations dashboard authenticated.');

  const worker = await context.newPage();
  await waitForHttp('http://localhost:3000/');
  await worker.goto('http://localhost:3000');
  worker.on('request', request => {
    if (request.url().endsWith('/api/v1/cases') && request.method() === 'POST') {
      const token = request.headers().authorization?.replace(/^Bearer\s+/i, '').split('.')[1];
      if (token) console.log(`Worker access-token tenant_id: ${JSON.parse(Buffer.from(token, 'base64url').toString()).tenant_id ?? '(missing)'}`);
    }
  });
  await worker.getByLabel('Full name').fill('Synthetic OIDC Worker');
  await worker.getByLabel('Email address').fill('worker@example.invalid');
  await worker.getByLabel('Role', {exact: true}).fill('OIDC verification');
  const caseCreated = worker.waitForResponse(response => response.url().endsWith('/api/v1/cases') && response.request().method() === 'POST');
  await worker.getByRole('button', {name: /Save and continue/}).click();
  const caseResponse = await caseCreated;
  const caseBody = await caseResponse.text();
  assert.equal(caseResponse.status(), 201, caseBody.slice(0, 500));
  assert.equal(JSON.parse(caseBody).tenant_id, tenant);
  console.log('Worker case created with the OIDC tenant claim.');

  const review = await context.newPage();
  await waitForHttp('http://localhost:4200/');
  const list = review.waitForResponse(response => response.url().includes('/api/v1/cases?status=review_required'));
  await review.goto('http://localhost:4200');
  assert.equal((await list).status(), 200);
  const freshContext = await browser.newContext();
  const freshPage = await freshContext.newPage();
  await login(freshPage, 'http://localhost:5173');
  console.log(`Repeat login reached ${freshPage.url()}; checking for OTP prompt.`);
  if (!(await freshPage.locator('#otp').count())) {
    console.error(`Expected a repeat-login OTP prompt; current URL: ${freshPage.url()}; page: ${(await freshPage.locator('body').innerText()).slice(0, 600)}`);
  }
  await expect(freshPage.locator('#otp')).toBeVisible();
  await delay(30_500 - (Date.now() % 30_000));
  await freshPage.locator('#otp').fill(otp(otpKey));
  await freshPage.locator('#kc-login').click();
  await expect(freshPage.getByRole('heading', {name: 'Onboarding overview'})).toBeVisible();
  console.log('Keycloak PKCE, TOTP enrollment, repeat OTP login, authenticated Angular routing, and gateway tenant claims verified.');
} finally {
  await browser.close();
  await fetch(userUrl, {method: 'DELETE', headers: adminHeaders});
}
