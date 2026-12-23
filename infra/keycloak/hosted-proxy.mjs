import http from 'node:http';
import { spawn } from 'node:child_process';

if (!process.env.PORTFOLIO_PASSWORD || process.env.PORTFOLIO_PASSWORD.length < 16) {
  throw new Error('Demo login required');
}
const child = spawn('/opt/keycloak/bin/kc.sh', ['start','--optimized','--import-realm'], {
  stdio: 'inherit', env: {...process.env}
});
child.on('exit', code => process.exit(code || 1));
for (const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>child.kill(signal));

http.createServer((req,res)=>{
  const path=new URL(req.url,'https://opsbridge-auth.onrender.com').pathname;
  if(path.includes('%') || path.includes('\\') || (path!=='/health'&&!path.startsWith('/realms/opsbridge/')&&!path.startsWith('/resources/'))){
    res.writeHead(404).end();
    return;
  }
  const health=path==='/health';
  if(!health&&!['GET','POST','HEAD','OPTIONS'].includes(req.method)){
    res.writeHead(405).end();
    return;
  }
  const headers={...req.headers};
  for(const key of Object.keys(headers)){
    if(key.startsWith('x-forwarded-')||key==='forwarded'||key==='connection'||key==='transfer-encoding')delete headers[key];
  }
  headers.host='opsbridge-auth.onrender.com';
  headers['x-forwarded-host']='opsbridge-auth.onrender.com';
  headers['x-forwarded-proto']='https';
  headers['x-forwarded-port']='443';
  const upstream=http.request({host:'127.0.0.1',port:health?9000:8080,path:health?'/health/ready':req.url,method:req.method,headers,timeout:30000},reply=>{
    res.writeHead(reply.statusCode,{...reply.headers,'cache-control':'no-store'});
    reply.pipe(res);
  });
  upstream.on('timeout',()=>upstream.destroy());
  upstream.on('error',()=>{if(!res.headersSent)res.writeHead(503);res.end();});
  req.pipe(upstream);
}).listen(Number(process.env.PORT||10000),'0.0.0.0');
