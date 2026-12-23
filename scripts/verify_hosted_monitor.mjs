import assert from 'node:assert/strict';
import {request, chromium} from '@playwright/test';
const origin = 'https://opsbridge-monitor.onrender.com';
const credentials = {username:'demo',password:process.env.PORTFOLIO_PASSWORD,origin};
const api = await request.newContext({httpCredentials:credentials});
const browser = await chromium.launch();
try {
  const guest = await request.newContext();
  assert.equal((await guest.get(origin+'/demo-inbox')).status(),401);
  await guest.dispose();
  const page=await browser.newPage({httpCredentials:credentials});
  await page.goto(origin,{timeout:120000});
  await page.getByText('OpsBridge hosted telemetry',{exact:true}).first().waitFor({timeout:60000});
  let received=false, telemetry=false;
  for(let i=0;i<35;i++){
    const inbox=await api.get(origin+'/demo-inbox');
    assert.equal(inbox.status(),200);
    const mail=await inbox.json();
    received ||= Boolean(mail.messages?.some(m=>m.Subject?.includes('DemoCollectorReceived')));
    const metrics=await api.get(origin+'/demo-metrics');
    assert.equal(metrics.status(),200);
    telemetry ||= (await metrics.json()).data.result.some(m=>m.metric.job==='telemetry'&&m.value[1]==='1');
    if(received&&telemetry)break;
    await new Promise(resolve=>setTimeout(resolve,3000));
  }
  assert.ok(received,'Synthetic OTLP alert did not arrive in Mailpit');
  assert.ok(telemetry,'Prometheus did not scrape Go telemetry');
  console.log('Grafana opened, Prometheus scraped Go telemetry and the synthetic OTLP alert arrived in Mailpit.');
} finally {await browser.close();await api.dispose();}
