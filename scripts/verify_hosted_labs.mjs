import assert from 'node:assert/strict';
import {request} from '@playwright/test';
const origin = 'https://opsbridge-labs.onrender.com';
const api = await request.newContext({httpCredentials:{username:'demo',password:process.env.PORTFOLIO_PASSWORD,origin}});
async function exercise(path){
  const reply=await api.post(origin+'/'+path,{headers:{Origin:origin},timeout:160000});
  if(reply.status()!==200) {
    const payload=await reply.json().catch(()=>({}));
    console.log(path+' failure detail',String(payload.detail||'unavailable').slice(0,180));
  }
  assert.equal(reply.status(),200,path+' returned '+reply.status());
  return reply.json();
}
try {
  const index=await api.get(origin+'/');
  assert.equal(index.status(),200);
  assert.match(await index.text(),/Run broker round trip/);
  assert.equal((await api.post(origin+'/saga',{headers:{Origin:'https://example.invalid'}})).status(),403);
  const saga=await exercise('saga');
  assert.equal(saga.initial.status,'COMPENSATION_FAILED');
  assert.equal(saga.recovered.status,'COMPENSATED');
  assert.equal(saga.recovered.effects.reservation,false);
  console.log('Saga recovery passed after closing and reopening SQLite.');
  const cqrs=await exercise('cqrs');
  assert.equal(cqrs.stale.status,'OPEN');
  assert.equal(cqrs.current.status,'IN_REVIEW');
  assert.deepEqual(cqrs.current,cqrs.rebuilt);
  console.log('CQRS projection rebuild passed.');
  const results=await exercise('messaging');
  assert.ok(results.id);
  for(const name of ['redis','nats','rabbitmq'])assert.equal(results[name],results.id);
  console.log('Redis, NATS and RabbitMQ round trip passed.');
  const documents=await exercise('documents');
  assert.ok(documents.id);
  assert.equal(documents.mongodb,documents.id);
  assert.equal(documents.dynamodb,documents.id);
  assert.equal(documents.dynamodbMode,'hosted-emulator');
  console.log('Managed MongoDB and hosted DynamoDB Local round trip passed.');
  const mysql=await exercise('mysql');
  assert.match(mysql.engineVersion,/^8\.4\./);
  assert.deepEqual(mysql.mysql,{id:mysql.id,version:2});
  console.log('MySQL 8.4 update and single-row readback passed.');
  const graph=await exercise('graph');
  assert.equal(graph.neo4j,graph.id);
  assert.equal(graph.relationship,'HAS_EVIDENCE');
  assert.equal(graph.evidence,graph.id+':evidence');
  assert.equal(graph.mode,'managed-aura');
  console.log('Managed Neo4j graph and evidence relationship round trip passed.');
} finally {await api.dispose();}
