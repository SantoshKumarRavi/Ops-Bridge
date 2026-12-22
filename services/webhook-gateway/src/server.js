import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { Kafka } from 'kafkajs';
import Stripe from 'stripe';
import twilio from 'twilio';
import { randomUUID, timingSafeEqual } from 'node:crypto';

const hosted=process.env.HOSTED_WEBHOOK==='true';
const cfg=hosted ? JSON.parse(process.env.OPSBRIDGE_KAFKA_JSON) : null;
const app=new Hono(), kafka=new Kafka(cfg ? {
  clientId:'opsbridge-webhooks',brokers:cfg.servers.split(','),
  ssl:{ca:[cfg.ca],rejectUnauthorized:true},
  sasl:{mechanism:'scram-sha-256',username:cfg.username,password:cfg.password},
  retry:{retries:3}
} : {clientId:'opsbridge-webhooks',brokers:(process.env.KAFKA_BOOTSTRAP_SERVERS??'localhost:9092').split(',')}), producer=kafka.producer(), stripe=process.env.STRIPE_SECRET_KEY?new Stripe(process.env.STRIPE_SECRET_KEY):null;
let connected=false,externalTopicReady;
async function ensureExternalTopic(){
  if(hosted)return;
  if(!externalTopicReady)externalTopicReady=(async()=>{const admin=kafka.admin();await admin.connect();try{await admin.createTopics({topics:[{topic:'opsbridge.external.v1',numPartitions:1,replicationFactor:1}],waitForLeaders:true});}finally{await admin.disconnect();}})().catch(error=>{externalTopicReady=undefined;throw error;});
  await externalTopicReady;
}
async function publish(topic,event){if(topic==='opsbridge.external.v1')await ensureExternalTopic();if(!connected){await producer.connect();connected=true;}await producer.send({topic,messages:[{key:event.tenantId??'external',value:JSON.stringify(event)}]});}
function secretMatches(expected,supplied){if(!expected||!supplied)return false;const left=Buffer.from(expected),right=Buffer.from(supplied);return left.length===right.length&&timingSafeEqual(left,right);}
app.get('/health',c=>c.json({status:'ok',service:'webhook-gateway'}));
if(hosted)app.use('*',async(c,next)=>{
  if(c.req.path!=='/webhooks/generic/synthetic')return c.notFound();
  return next();
});
app.post('/webhooks/stripe',async c=>{const raw=await c.req.text(),signature=c.req.header('stripe-signature');if(!stripe||!process.env.STRIPE_WEBHOOK_SECRET)return c.json({error:'Stripe webhook is not configured.'},503);let event;try{event=stripe.webhooks.constructEvent(raw,signature,process.env.STRIPE_WEBHOOK_SECRET);}catch{return c.json({error:'Invalid webhook signature.'},400);}await publish('opsbridge.external.v1',{eventId:randomUUID(),eventType:'integration.stripe.received',occurredAt:new Date().toISOString(),tenantId:event.data.object.metadata?.tenantId??'unassigned',payload:{provider:'stripe',type:event.type,providerEventId:event.id,object:event.data.object}});return c.json({received:true});});
app.post('/webhooks/twilio/status',async c=>{const url=new URL(c.req.url),form=await c.req.parseBody(),signature=c.req.header('x-twilio-signature')??'';if(!process.env.TWILIO_AUTH_TOKEN)return c.json({error:'Twilio webhook verification is not configured.'},503);const valid=twilio.validateRequest(process.env.TWILIO_AUTH_TOKEN,signature,url.toString(),Object.fromEntries(Object.entries(form).map(([k,v])=>[k,String(v)])));if(!valid)return c.json({error:'Invalid webhook signature.'},403);await publish('opsbridge.external.v1',{eventId:randomUUID(),eventType:'communication.delivery_status',occurredAt:new Date().toISOString(),tenantId:'unassigned',payload:{provider:'twilio',messageSid:form.MessageSid,status:form.MessageStatus}});return c.json({received:true});});
app.post('/webhooks/generic/:connector',async c=>{
  const connector=c.req.param('connector'),secret=process.env[`WEBHOOK_${connector.toUpperCase()}_SECRET`];
  const supplied=c.req.header('x-opsbridge-webhook-secret');
  if(!secretMatches(secret,supplied))return c.json({error:'Webhook authentication failed.'},401);
  let body;try{body=await c.req.json();}catch{return c.json({error:'Webhook payload must be JSON.'},400);}
  if(hosted){
    if(body?.tenantId!=='portfolio'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(body.caseId))return c.json({error:'Invalid case.'},422);
    const eventId=randomUUID();
    await publish('opsbridge.external.v1',{eventId,eventType:'integration.synthetic.received',
      occurredAt:new Date().toISOString(),tenantId:'portfolio',caseId:body.caseId,
      payload:{provider:'synthetic',type:'review.demo'}});
    return c.json({eventId,received:true},202);
  }
  if(connector==='linkedin'){
    const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const tenantId=body?.tenantId,workflowId=body?.workflowId,runId=body?.runId;
    const providerEventId=body?.providerEventId??body?.eventId;
    if(typeof tenantId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(tenantId)||!uuid.test(workflowId??'')||!uuid.test(runId??'')||!['reply','status_question'].includes(body?.eventType)||typeof body?.replyText!=='string'||body.replyText.length<1||body.replyText.length>4000||!/^synthetic[-_]/i.test(body?.participantId??'')||typeof providerEventId!=='string'||providerEventId.length<1||providerEventId.length>160||!/^[A-Za-z0-9._:-]+$/.test(providerEventId))return c.json({error:'LinkedIn sandbox events require tenant, workflow, run, event ID, event type, synthetic participant, and reply text.'},422);
    try{
      const response=await fetch(`${process.env.AI_SERVICE_URL??'http://localhost:8002'}/v1/workflows/${workflowId}/runs/${runId}/events`,{
        method:'POST',headers:{'Content-Type':'application/json','X-Tenant-Id':tenantId,'X-Actor-Id':'linkedin-webhook-simulator','X-Provider-Event-Id':providerEventId,'X-Correlation-Id':randomUUID(),...(process.env.INTERNAL_SERVICE_TOKEN?{'X-Internal-Service-Token':process.env.INTERNAL_SERVICE_TOKEN}:{})},
        body:JSON.stringify({input:{event_type:body.eventType,reply_text:body.replyText,participant_id:body.participantId,provider:'linkedin-sandbox'}}),signal:AbortSignal.timeout(115_000),
      });
      if(!response.ok)return c.json({error:'Workflow event could not be processed.',upstreamStatus:response.status},502);
      const result=await response.json();
      const event={eventId:providerEventId,eventType:`integration.linkedin.${body.eventType}`,occurredAt:new Date().toISOString(),tenantId,
        payload:{provider:'linkedin-sandbox',workflowId,runId,participantId:body.participantId,workflowStatus:result.status}};
      await publish('opsbridge.external.v1',event);
      return c.json({received:true,workflowRun:result.runId,status:result.status,provider:'linkedin-sandbox',externalMessageSent:false,externalPaymentSent:false},202);
    }catch{return c.json({error:'Workflow event service is unavailable.'},503);}
  }
  await publish('opsbridge.external.v1',{eventId:randomUUID(),eventType:`integration.${connector}.received`,occurredAt:new Date().toISOString(),tenantId:String(body.tenantId??''),payload:body});
  return c.json({received:true});
});
serve({fetch:app.fetch,port:Number(process.env.PORT??8787),hostname:'0.0.0.0'});
