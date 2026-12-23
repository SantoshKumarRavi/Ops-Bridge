import assert from 'node:assert/strict';
const config='https://opsbridge-discovery-config.onrender.com';
const caller='https://opsbridge-discovery-runtime.onrender.com';
const get=async url=>{
  const r=await fetch(url,{signal:AbortSignal.timeout(100000)});
  if(!r.ok)throw new Error('HTTP '+r.status+' for '+new URL(url).pathname);
  return r.json();
};
for(const host of [config,caller])assert.equal((await get(host+'/health')).status,'UP');
assert.equal((await fetch(config+'/private/config/synthetic-provider/default')).status,401);
assert.equal((await fetch(caller+'/private/eureka/apps')).status,401);
const expected=['provider-a','provider-b'];
let instances;
for(let n=0;n<30;n++){
  try{
    instances=await get(caller+'/v1/discovery/instances');
    if(instances.length===2&&instances.map(i=>i.instanceId).sort().join()===expected.join())break;
  }catch{}
  await new Promise(resolve=>setTimeout(resolve,3000));
}
assert.deepEqual(instances.map(i=>i.instanceId).sort(),expected);
const hosts=new Set(instances.map(i=>i.host));
assert.deepEqual(hosts,new Set([new URL(config).hostname,new URL(caller).hostname]));
const observed=new Set();
for(let n=0;n<8;n++){
  const call=await get(caller+'/v1/discovery/call');
  assert.equal(call.discoveredService,'synthetic-provider');
  assert.equal(call.provider.message,'Hello from Spring Cloud Config Server');
  observed.add(call.provider.instanceId);
  if(observed.size===2)break;
}
assert.deepEqual([...observed].sort(),expected);
console.log('Config Server values and two Eureka registrations verified. Spring Cloud LoadBalancer reached both separate hosted providers.');
