import {chromium, expect} from '@playwright/test';
import assert from 'node:assert/strict';

const origin = 'https://opsbridge-intake.onrender.com';
const password = process.env.PORTFOLIO_PASSWORD;
assert.ok(password && password.length >= 16);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ httpCredentials: {username:'demo',password,origin} });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  page.on('pageerror', err => console.error('Page error',err.message.slice(0,180)));
  page.on('response', r => {
    if(r.status() >= 400) console.warn('HTTP',r.status(),new URL(r.url()).pathname);
  });
  const stamp = Date.now();
  const name = 'Synthetic Worker ' + stamp;
  const opened = await page.goto(origin, {timeout:120000});
  assert.equal(opened.status(),200);
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email address').fill('demo-' + stamp + '@example.invalid');
  await page.getByLabel('Phone number').fill('+10000000000');
  await page.getByLabel('Role').fill('Synthetic tester');
  await page.getByLabel('Country').selectOption('US');
  const post = suffix => page.waitForResponse(r => r.request().method()==='POST' && r.url().endsWith(suffix));
  const create = post('/api/v1/cases');
  await page.getByRole('button',{name:'Save and continue'}).click();
  const created = await create;
  assert.equal(created.status(),201);
  const {id} = await created.json();
  assert.match(id,/^[0-9a-f-]{36}$/);
  console.log('Worker created synthetic case',id);
  await page.getByLabel('Choose document').setInputFiles({
    name:'synthetic.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic test fixture. Name: Example Worker. Document: DEMO-0001.')
  });
  const upload = post('/documents');
  await page.getByRole('button',{name:'Upload for secure review'}).click();
  assert.equal((await upload).status(),202);
  const url = origin + '/api/v1/cases/' + id;
  const readCase = async () => {
    const response = await page.request.get(url);
    assert.equal(response.status(),200);
    return response.json();
  };
  let item;
  await expect.poll(async()=>{
    item = await readCase();
    return item.ai_recommendation?.human_decision_required && item.status;
  },{timeout:200000,intervals:[2000,4000,8000]}).toBe('review_required');
  assert.equal(item.tenant_id,'portfolio');
  const event = type => item.audit_events.find(e=>e.event_type===type);
  const correlation=event('document.received').correlation_id;
  assert.ok(correlation);
  for(const type of ['document.processed','case.ai_recommendation_updated']){
    assert.equal(event(type).correlation_id,correlation);
  }
  console.log('Document and AI recommendation events share a correlation ID.');
  const frames = [];
  page.on('websocket', ws => {
    if (ws.url() === 'wss://opsbridge-live.onrender.com/ws/cases') {
      ws.on('framereceived', ({payload}) => frames.push(JSON.parse(String(payload))));
    }
  });
  await page.goto(origin + '/review/');
  await expect.poll(() => frames.some(f => f.type === 'connected' && f.tenantId === 'portfolio'),
    {timeout:125000,intervals:[1000,2000,3000]}).toBe(true);
  console.log('Review console authenticated a one-time ticket with the live service.');
  const card = page.locator('.case').filter({hasText:name});
  await card.getByText('Review evidence').click();
  await expect(card.getByText('synthetic.txt',{exact:true})).toBeVisible();
  page.once('dialog',dialog=>dialog.accept('Synthetic fixture requires a second example document.'));
  const decision = post('/decision');
  await card.getByRole('button',{name:'Request changes'}).click();
  assert.equal((await decision).status(),200);
  item=await readCase();
  assert.equal(item.status,'changes_requested');
  assert.equal(event('case.changes_requested').actor_id,'portfolio-reviewer');
  console.log('Angular reviewer decision persisted with the expected actor and audit trail.');
  await expect.poll(() => frames.find(f => f.caseId === id && f.eventType === 'case.changes_requested'),
    {timeout:15000}).toMatchObject({tenantId:'portfolio',status:'changes_requested'});
  console.log('WebSocket received the exact committed reviewer event.');
  const queries = 'https://opsbridge-live.onrender.com';
  const graphql = await browser.newContext({httpCredentials:{username:'demo',password,origin:queries}});
  const result = await graphql.request.post(queries + '/graphql', {
    data:{query:'query Case($id: ID!) { case(caseId: $id) { id status } }',variables:{id}}
  });
  assert.equal(result.status(),200);
  const payload = await result.json();
  assert.ok(!payload.errors);
  assert.deepEqual(payload.data.case,{id,status:'changes_requested'});
  await graphql.close();
  console.log('GraphQL returned the same case and reviewer status.');
  const telemetry = await page.request.post(origin+'/api/v1/telemetry',{
    headers:{Origin:origin},data:{deviceId:'synthetic',eventType:'demo.reviewed',metrics:{reviews:1}}
  });
  assert.equal(telemetry.status(),202);
  assert.equal((await telemetry.json()).tenantId,'portfolio');
  console.log('Gateway-to-Go telemetry accepted the synthetic event.');
  const expected = ['case.created','document.received','document.processed',
    'case.ai_recommendation_updated','case.changes_requested'].sort();
  const guest = await browser.newContext();
  assert.equal((await guest.request.get(url+'/projection')).status(),401);
  await guest.close();
  await expect.poll(async()=>{
    const response = await page.request.get(url+'/projection');
    assert.equal(response.status(),200);
    const projection = await response.json();
    assert.equal(projection.caseId,id);
    const events = projection.events;
    assert.equal(new Set(events.map(e=>e.id)).size,events.length);
    for(const entry of events){
      assert.match(entry.id,/^[0-9a-f-]{36}$/);
      assert.ok(entry.summaryKeys.every(key=>['status','suggestedNextStep','humanDecisionRequired','provider','type'].includes(key)));
    }
    return events.filter(e=>e.published && e.projected).map(e=>e.type).sort();
  },{timeout:120000,intervals:[2000,4000,8000]}).toEqual(expected);
  console.log('Kafka projection matched all five distinct outbox events for this case.');
  await page.goto(origin+'/events/');
  await page.locator('#cases option[value="'+id+'"]').waitFor({state:'attached'});
  await expect(page.locator('#cases')).toBeEnabled();
  await page.selectOption('#cases',id);
  await expect(page.getByRole('status')).toContainText('5 of 5');
  page.setDefaultTimeout(130000);
  const received=post('/synthetic-webhook');
  await page.getByRole('button',{name:'Send synthetic webhook'}).click();
  const receipt=await received;
  assert.equal(receipt.status(),202);
  const {eventId}=await receipt.json();
  assert.match(eventId,/^[0-9a-f-]{36}$/);
  await expect(page.locator('article.done').filter({hasText:eventId})).toContainText('integration.synthetic.received',{timeout:35000});
  console.log('Hono webhook matched the external Kafka projection by event ID.');
  const operations='https://opsbridge-portfolio.onrender.com';
  const dashboard=await browser.newContext({httpCredentials:{username:'demo',password,origin:operations}});
  const overview=await dashboard.newPage();
  await overview.goto(operations+'/?view=operations',{timeout:120000});
  await overview.getByLabel('Search worker or case').fill(id);
  await overview.getByRole('button',{name:'View activity for '+name,exact:true}).click({timeout:110000});
  const history=overview.getByRole('region',{name:'Case activity'});
  await expect(history).toContainText(id);
  await expect(history).toContainText('portfolio-reviewer');
  await dashboard.close();
  console.log('React overview passed case search and decision audit for the same ID.');
} finally {await browser.close();}
