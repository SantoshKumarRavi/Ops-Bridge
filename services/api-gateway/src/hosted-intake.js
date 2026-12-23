import crypto from 'node:crypto';
import {readFileSync} from 'node:fs';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import {createRemoteJWKSet,jwtVerify} from 'jose';

export function installIntake(app) {
  const password = process.env.PORTFOLIO_PASSWORD;
  const host = process.env.RENDER_EXTERNAL_HOSTNAME;
  if (!host || !password || password.length < 16 || !process.env.INTERNAL_SERVICE_TOKEN) {
    throw new Error('Hosted onboarding requires a hostname, password and service token.');
  }
  const expected = Buffer.from('Basic ' + Buffer.from('demo:' + password).toString('base64'));
  const origin = 'https://' + host;
  const hashes = ['/srv/worker/index.html','/srv/review/index.html'].flatMap(file =>
    Array.from(readFileSync(file,'utf8').matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi),
      match => "'sha256-" + crypto.createHash('sha256').update(match[1]).digest('base64') + "'"));
  app.set('trust proxy', 1);
  app.use(helmet({contentSecurityPolicy:{directives:{
    connectSrc:["'self'", "wss://opsbridge-live.onrender.com", "https://opsbridge-live.onrender.com", "https://opsbridge-auth.onrender.com"],
    scriptSrc:["'self'", ...hashes], frameAncestors:["'none'"], objectSrc:["'none'"]
  }}}));
  app.get('/health',async (_req,res)=>{
    try {
      const upstream = await fetch('http://127.0.0.1:8001/health',{signal:AbortSignal.timeout(3000)});
      if (!upstream.ok) throw new Error('Compliance unavailable');
      res.json({status:'ok',service:'api-gateway',compliance:'ok',identity:'portfolio',storage:new URL(process.env.DATABASE_URL).hostname.endsWith('.neon.tech')?'neon':'postgres',maintenance:process.env.DB_MAINTENANCE==='true'});
    } catch { res.status(503).json({status:'starting'}); }
  });
  app.use(rateLimit({windowMs:60000,limit:20,skipSuccessfulRequests:true}));
  const issuer='https://opsbridge-auth.onrender.com/realms/opsbridge';
  const jwks=createRemoteJWKSet(new URL(issuer+'/protocol/openid-connect/certs'),{timeoutDuration:20000});
  app.use('/oidc',express.static('/gateway/src/oidc',{cacheControl:false}));
  app.get('/api/v1/oidc/cases',async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const header=req.get('authorization')||'';
    if(!header.startsWith('Bearer '))return res.sendStatus(401);
    let claims;
    try{
      const {payload}=await jwtVerify(header.slice(7),jwks,{issuer,audience:'opsbridge-api',algorithms:['RS256']});
      claims=payload;
    }catch{return res.sendStatus(401);}
    if(claims.azp!=='opsbridge-operations'||claims.tenant_id!=='portfolio'||!claims.realm_access?.roles?.includes('compliance-reviewer'))return res.sendStatus(403);
    try{
      const response=await fetch('http://127.0.0.1:8001/api/v1/cases?limit=10',{
        headers:{'X-Internal-Service-Token':process.env.INTERNAL_SERVICE_TOKEN,'X-Tenant-Id':claims.tenant_id},
        signal:AbortSignal.timeout(8000)
      });
      if(!response.ok)return res.sendStatus(502);
      const data=await response.json();
      res.json({tenant:claims.tenant_id,role:'compliance-reviewer',cases:data.items.map(item=>({id:item.id,status:item.status}))});
    } catch {return res.sendStatus(503);}
  });
  app.use((req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    const provided = Buffer.from(req.get('authorization') || '');
    if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
      return res.set('WWW-Authenticate','Basic realm="OpsBridge intake"').sendStatus(401);
    }
    delete req.headers.authorization;
    if(process.env.DB_MAINTENANCE==='true' && !['GET','HEAD'].includes(req.method)){
      return res.status(503).set('Retry-After','180').json({message:'Database maintenance. Please try again shortly.'});
    }
    if (!['GET','HEAD'].includes(req.method) && req.get('origin') !== origin) return res.sendStatus(403);
    req.portfolioIdentity = {tenantId:'portfolio',sub:'portfolio-reviewer',roles:['compliance-reviewer']};
    next();
  });
  app.post('/api/v1/cases/:id/synthetic-webhook',rateLimit({windowMs:60000,limit:6}),async(req,res)=>{
    const secret=process.env.WEBHOOK_SYNTHETIC_SECRET;
    if(!secret)return res.sendStatus(503);
    if(!/^[0-9a-f-]{36}$/.test(req.params.id))return res.sendStatus(400);
    try {
      const item=await fetch('http://127.0.0.1:8001/api/v1/cases/'+req.params.id,{
        headers:{'X-Internal-Service-Token':process.env.INTERNAL_SERVICE_TOKEN,'X-Tenant-Id':'portfolio'},
        signal:AbortSignal.timeout(4000)
      });
      if(!item.ok)return res.sendStatus(item.status);
      const result=await fetch('https://opsbridge-webhooks.onrender.com/webhooks/generic/synthetic',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(100000),
        headers:{'Content-Type':'application/json','X-OpsBridge-Webhook-Secret':secret},
        body:JSON.stringify({caseId:req.params.id,tenantId:'portfolio'})
      });
      if(result.status!==202)return res.sendStatus(502);
      return res.status(202).json(await result.json());
    } catch {return res.sendStatus(503);}
  });
  app.use('/events',express.static('/gateway/src/events',{cacheControl:false}));
  app.use('/review',express.static('/srv/review',{cacheControl:false}));
  app.use(express.static('/srv/worker',{cacheControl:false}));
  app.use((req,res,next)=>{
    if (!/^\/api\/v1\/(cases(?:\/[0-9a-f-]{36}(?:\/(?:documents|decision|projection))?)?|voice\/contacts(?:\/eligibility)?|telemetry|realtime\/ticket)$/.test(req.path)) {
      return res.sendStatus(404);
    }
    next();
  });
}
