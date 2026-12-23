const issuer='https://opsbridge-auth.onrender.com/realms/opsbridge';
const endpoint=issuer+'/protocol/openid-connect';
const clientId='opsbridge-operations';
const redirectUri=location.origin+'/oidc/';
const statusLine=document.getElementById('status'), result=document.getElementById('result');
const params=new URLSearchParams(location.search);
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
document.getElementById('login').onclick=async()=>{
  const verifier=b64(crypto.getRandomValues(new Uint8Array(48)));
  const state=b64(crypto.getRandomValues(new Uint8Array(24)));
  const challenge=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  sessionStorage.setItem('opsbridge-pkce',JSON.stringify({verifier,state}));
  location.assign(endpoint+'/auth?'+new URLSearchParams({client_id:clientId,response_type:'code',
    scope:'openid',redirect_uri:redirectUri,state,code_challenge:challenge,code_challenge_method:'S256'}));
};
async function exchange(){
  if(!params.has('code'))return;
  const saved=JSON.parse(sessionStorage.getItem('opsbridge-pkce')||'null');
  sessionStorage.removeItem('opsbridge-pkce');
  history.replaceState(null,'',redirectUri);
  if(!saved||params.get('state')!==saved.state)throw new Error('Login state mismatch. Sign in again.');
  const reply=await fetch(endpoint+'/token',{method:'POST',body:new URLSearchParams({grant_type:'authorization_code',
    client_id:clientId,code:params.get('code'),redirect_uri:redirectUri,code_verifier:saved.verifier})});
  if(!reply.ok)throw new Error('Token exchange failed. Sign in again.');
  const {access_token}=await reply.json();
  if(!access_token)throw new Error('Missing access token.');
  const response=await fetch('/api/v1/oidc/cases',{headers:{Authorization:'Bearer '+access_token}});
  if(!response.ok)throw new Error('The gateway rejected this token.');
  const data=await response.json();
  statusLine.textContent='Keycloak reviewer authorized. Tenant: '+data.tenant;
  result.textContent=JSON.stringify(data,null,2);
}
exchange().catch(error=>{statusLine.textContent=error.message;});
