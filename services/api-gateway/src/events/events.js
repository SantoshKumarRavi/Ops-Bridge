const byId=id=>document.getElementById(id);
const cases=byId('cases'), statusLine=byId('status'), events=byId('events');
async function read(url,method='GET'){
  const response=await fetch(url,{method,cache:'no-store'});
  if(!response.ok)throw new Error('Request failed ('+response.status+'). Try refreshing in a minute.');
  return response.json();
}
function draw(title,id,done){
  const row=document.createElement('article'), code=document.createElement('code');
  row.className=done?'done':'pending';
  code.textContent=id;
  row.append(title,code);
  events.append(row);
}
async function show(send=false){
  if(!cases.value)return;
  const url='/api/v1/cases/'+cases.value;
  cases.disabled=byId('refresh').disabled=byId('send').disabled=true;
  statusLine.textContent=send?'Sending to Hono and waiting for the Kafka consumer...':'Reading the projection...';
  events.replaceChildren();
  try{
    const receipt=send?await read(url+'/synthetic-webhook','POST'):null;
    let data;
    for(let attempt=0;attempt<12;attempt++){
      data=await read(url+'/projection');
      if(!receipt||data.external.includes(receipt.eventId))break;
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
    for(const e of data.events)draw(e.type+' / '+(e.projected?'Projected':e.published?'Published':'Queued'),e.id,e.projected);
    for(const id of data.external)draw('integration.synthetic.received / Projected',id,true);
    statusLine.textContent=receipt&&!data.external.includes(receipt.eventId)?'Webhook accepted. Refresh to check delivery.':
      data.events.filter(e=>e.projected).length+' of '+data.events.length+' case events projected. Showing up to 20 recent webhooks.';
  }catch(e){statusLine.textContent=e.message;}
  finally{cases.disabled=byId('refresh').disabled=byId('send').disabled=false;}
}
cases.onchange=byId('refresh').onclick=()=>show();
byId('send').onclick=()=>show(true);
read('/api/v1/cases?limit=50').then(({items})=>{
  for(const item of items)cases.add(new Option(item.id,item.id));
  if(items.length)return show();
  statusLine.textContent='Create a case in Intake first.';
}).catch(e=>{statusLine.textContent=e.message;});
