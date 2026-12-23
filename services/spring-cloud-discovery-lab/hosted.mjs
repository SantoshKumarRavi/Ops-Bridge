import http from 'node:http';
import https from 'node:https';
import {timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';

const configHost='opsbridge-discovery-config.onrender.com';
const runtimeHost='opsbridge-discovery-runtime.onrender.com';
const isConfig=process.env.DISCOVERY_PART==='config';
const hostname=isConfig?configHost:runtimeHost;
const secret=process.env.DISCOVERY_SECRET;
if(!secret||secret.length<16)throw new Error('A private discovery token is required.');
const children=new Set();
let stopping=false;

function start(name,args){
  if(stopping)return;
  const child=spawn('java',['-jar','/app/jars/'+name+'.jar','--server.address=127.0.0.1',
    '--server.tomcat.threads.max=10','--server.tomcat.threads.min-spare=1',
    '--spring.main.banner-mode=off','--logging.level.root=WARN',...args],{stdio:'inherit'});
  children.add(child);
  child.on('exit',code=>{
    children.delete(child);
    console.error(name,'exited',code);
    if(!stopping)setTimeout(()=>start(name,args),5000);
  });
}
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{
  stopping=true;
  for(const child of children)child.kill(signal);
  setTimeout(()=>process.exit(0),2000).unref();
});

function authorized(req){
  const supplied=Buffer.from(req.headers.authorization||'');
  const expected=Buffer.from('Bearer '+secret);
  return supplied.length===expected.length&&timingSafeEqual(supplied,expected);
}

function relay(req,res,path,port,remote){
  const headers={...req.headers};
  delete headers.authorization;
  delete headers.connection;
  if(remote){headers.authorization='Bearer '+secret;headers.host=remote;}
  else headers.host='127.0.0.1:'+port;
  const options={hostname:remote||'127.0.0.1',port:remote?443:port,method:req.method,path,headers,timeout:90000};
  const upstream=(remote?https:http).request(options,reply=>{
    res.writeHead(reply.statusCode,reply.headers);
    reply.pipe(res);
  });
  upstream.on('timeout',()=>upstream.destroy());
  upstream.on('error',()=>{if(!res.headersSent)res.writeHead(503);res.end();});
  req.pipe(upstream);
}

// The application-facing bridge can only be reached over loopback. Credentials stay out of Java URLs.
http.createServer((req,res)=>{
  if(isConfig&&req.url.startsWith('/eureka/'))return relay(req,res,'/private'+req.url,443,runtimeHost);
  if(!isConfig&&/^\/(synthetic-provider|discovery-caller)\/(default|default\/main)(\?.*)?$/.test(req.url))
    return relay(req,res,'/private/config'+req.url,443,configHost);
  res.writeHead(404).end();
}).listen(8180,'127.0.0.1');

http.createServer((req,res)=>{
  const url=new URL(req.url,'https://'+hostname);
  const path=url.pathname;
  if(path==='/health')return relay(req,res,'/actuator/health',isConfig?8888:8761);
  if(path.startsWith('/private/')){
    if(!authorized(req)){res.writeHead(401).end();return;}
    if(isConfig&&/^\/private\/config\/(synthetic-provider|discovery-caller)\/default(\/main)?$/.test(path))
      return relay(req,res,path.slice('/private/config'.length)+url.search,8888);
    if(!isConfig&&path.startsWith('/private/eureka/'))return relay(req,res,path.slice('/private'.length)+url.search,8761);
    res.writeHead(404).end();
    return;
  }
  if(req.method==='GET'&&path==='/v1/provider/instance')return relay(req,res,path,8080);
  if(!isConfig&&req.method==='GET'&&['/v1/discovery/instances','/v1/discovery/call'].includes(path))return relay(req,res,path,8090);
  if(!isConfig&&req.method==='GET'&&path==='/'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    res.end('<!doctype html><meta charset="utf-8"><title>Spring Cloud discovery</title><style>body{font:18px/1.6 system-ui;margin:8vh auto;padding:0 5%;max-width:700px}</style><h1>Spring Cloud discovery</h1><p><a href="/v1/discovery/instances">Registered provider instances</a></p><p><a href="/v1/discovery/call">Call the discovered service</a> and refresh to see the other instance respond.</p><p>Allow the free hosts time to wake and register.</p>');
    return;
  }
  res.writeHead(404).end();
}).listen(Number(process.env.PORT||10000),'0.0.0.0');

const configUrl=isConfig?'http://127.0.0.1:8888':'http://127.0.0.1:8180';
const eurekaUrl=isConfig?'http://127.0.0.1:8180/eureka/':'http://127.0.0.1:8761/eureka/';
const registration=[
  '--eureka.client.service-url.defaultZone='+eurekaUrl,
  '--eureka.instance.prefer-ip-address=false',
  '--eureka.instance.hostname='+hostname,
  '--eureka.instance.secure-port-enabled=true',
  '--eureka.instance.non-secure-port-enabled=false',
  '--eureka.instance.secure-port=443',
  '--eureka.instance.home-page-url=https://'+hostname+'/',
  '--eureka.instance.status-page-url=https://'+hostname+'/health',
  '--eureka.instance.health-check-url=https://'+hostname+'/health',
  '--eureka.instance.lease-renewal-interval-in-seconds=15',
  '--eureka.instance.lease-expiration-duration-in-seconds=45',
  '--eureka.client.registry-fetch-interval-seconds=5',
  '--spring.cloud.config.uri='+configUrl,
];
if(isConfig)start('config',['--server.port=8888','--spring.cloud.config.enabled=false']);
else start('registry',['--server.port=8761','--eureka.server.enable-self-preservation=false']);
setTimeout(()=>start('provider',['--server.port=8080','--eureka.instance.instance-id=provider-'+(isConfig?'a':'b'),...registration]),12000);
if(!isConfig)setTimeout(()=>start('caller',['--server.port=8090','--eureka.client.register-with-eureka=false','--spring.cloud.loadbalancer.cache.ttl=5s',...registration]),20000);
