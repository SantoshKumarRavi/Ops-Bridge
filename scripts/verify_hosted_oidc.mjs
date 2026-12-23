import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const origin='https://opsbridge-intake.onrender.com';
const authOrigin='https://opsbridge-auth.onrender.com';
const browser=await chromium.launch();
try{
  const context=await browser.newContext();
  const page=await context.newPage();
  const discovery=await context.request.get(authOrigin+'/realms/opsbridge/.well-known/openid-configuration',{timeout:120000});
  assert.equal(discovery.status(),200);
  assert.equal((await discovery.json()).issuer,authOrigin+'/realms/opsbridge');
  assert.equal((await context.request.get(authOrigin+'/admin/')).status(),404);
  const invalid=await context.request.get(origin+'/api/v1/oidc/cases',{headers:{Authorization:'Bearer invalid'}});
  assert.equal(invalid.status(),401);
  await page.goto(origin+'/oidc/',{timeout:120000});
  await page.getByRole('button',{name:'Sign in through Keycloak'}).click();
  await page.locator('#username').fill('demo',{timeout:120000});
  await page.locator('#password').fill(process.env.PORTFOLIO_PASSWORD);
  await page.locator('#kc-login').click();
  await expect(page.getByRole('status')).toContainText('Keycloak reviewer authorized. Tenant: portfolio',{timeout:120000});
  const result=JSON.parse(await page.locator('#result').innerText());
  assert.equal(result.tenant,'portfolio');
  assert.equal(result.role,'compliance-reviewer');
  assert.ok(result.cases.length>0);
  assert.match(result.cases[0].id,/^[0-9a-f-]{36}$/);
  console.log('Keycloak authorization code and PKCE exchanged successfully; the signed token authorized a tenant-scoped hosted case query.');
}finally{await browser.close();}
