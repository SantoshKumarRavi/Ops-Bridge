import assert from 'node:assert/strict';
import {request} from '@playwright/test';
const origin = 'https://opsbridge-agents.onrender.com';
const api=await request.newContext({httpCredentials:{username:'demo',password:process.env.PORTFOLIO_PASSWORD,origin}});
try {
  const index=await api.get(origin+'/');
  assert.equal(index.status(),200);
  for(const name of ['mcp','autogen','kernel']){
    const result=await api.post(origin+'/'+name,{headers:{Origin:origin},timeout:140000});
    assert.equal(result.status(),200,name+' returned '+result.status());
    const payload=await result.json();
    if(name==='mcp'){
      assert.equal(payload.transport,'stdio');
      assert.ok(payload.case.auditCount>0);
      assert.equal(payload.outline.execution_status,'not_started');
      assert.equal(payload.outline.requires_human_approval,true);
      console.log('MCP passed hosted case lookup and produced an unexecuted outline.');
    }else{
      assert.equal(payload.provider,'simulated');
      assert.equal(payload.humanDecisionRequired,true);
      assert.equal(payload.toolsExecuted,false);
      assert.match(payload.review??payload.summary,/Simulated/);
      console.log(name,'passed with a simulated model response.');
    }
  }
} finally {await api.dispose();}
