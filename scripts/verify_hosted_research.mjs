import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';

const origin = 'https://opsbridge-research.onrender.com';
const password = process.env.PORTFOLIO_PASSWORD;
assert.ok(password && password.length >= 16);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    httpCredentials: {username:'demo', password, origin},
    viewport: {width:1366, height:885}
  });
  page.on('response', r => {
    if (r.status() >= 400) console.warn('HTTP',r.status(),new URL(r.url()).pathname);
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(40000);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto(origin + "/research.html");
  await click("New study");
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
  assert.deepEqual(errors, []);
  console.log("Hosted research interview, screening and one simulated approval persisted through reload.");
} finally {
  await browser.close();
}
