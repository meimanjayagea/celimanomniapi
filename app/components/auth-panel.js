'use strict';
const sessionCredentials=new Map();

const authLabels={none:'No Auth',bearer:'Bearer Token',basic:'Basic Auth','api-key':'API Key','oauth2-cc':'OAuth 2.0 Client Credentials','oauth2-code':'OAuth 2.0 Authorization Code','digest':'Digest Auth',unsupported:'Auth belum didukung',inherit:'Warisi dari induk'};
function credentialKey(context) {
 return (context.shared?'scope:':'request:')+context.source.id+':'+context.auth.mode;
}
function authFields(userId,secretId,context) {
 const {mode}=context.auth;
 const values=sessionCredentials.get(credentialKey(context));
 $(userId).hidden=mode!=='basic';
 $(secretId).hidden=mode!=='basic'&&mode!=='bearer';
 $(userId).value=mode==='basic'?(values?.user??''):'';
 $(secretId).value=$(secretId).hidden?'':(values?.secret??'');
}
function rememberCredentials(context,user,secret) {
 if(context.auth.mode!=='basic'&&context.auth.mode!=='bearer')return;
 const key=credentialKey(context);
 if(!user&&!secret)sessionCredentials.delete(key);
 else sessionCredentials.set(key,{user,secret});
}
function requestAuthFields() {
 try{
  return resolveAuth(request(),workspace.scopes);
 }catch{
  return {auth:{mode:'unsupported'},source:activeTab()?.request,shared:false};
 }
}
function authUI(){
 const context=requestAuthFields();
 const {auth,source,shared}=context;
 const panelMap={
  'bearer':'authBearer','basic':'authBasic','api-key':'authApiKey',
  'oauth2-cc':'authOAuth2CC','oauth2-code':'authOAuth2Code','digest':'authDigest'
 };
 for(const [mode,id] of Object.entries(panelMap))$(id).hidden=mode!==auth.mode;
 const values=source?sessionCredentials.get(credentialKey(context)):undefined;
 $('user').value=auth.mode==='basic'?(values?.user??''):'';
 $('secretBasic').value=auth.mode==='basic'?(values?.secret??''):'';
 $('secret').value=auth.mode==='bearer'?(values?.secret??''):'';
 $('apiKeyName').value=auth.mode==='api-key'?(values?.apiKeyName??''):'';
 $('apiKeyValue').value=auth.mode==='api-key'?(values?.secret??''):'';
 $('apiKeyIn').value=auth.mode==='api-key'?(values?.apiKeyIn??'header'):'header';
 $('digestUser').value=auth.mode==='digest'?(values?.user??''):'';
 $('digestSecret').value=auth.mode==='digest'?(values?.secret??''):'';
 const place=shared?(source.parentId===null?'koleksi ':'folder ')+source.name:'request ini';
 $('authSource').textContent=(authLabels[auth.mode]??auth.mode)+' · '+place;
}
function outgoingAuth(d) {
 const context=resolveAuth(d,workspace.scopes);
 const {mode}=context.auth;
 if(mode==='unsupported')throw Error('Mode auth belum didukung. Pilih mode lain di tab Auth.');
 if(mode==='none'||mode==='inherit')return {authMode:'none',authUser:'',secret:''};
 const values=sessionCredentials.get(credentialKey(context));
 const origin=context.shared?context.source.name:d.name;
 switch(mode){
  case 'bearer':
   if(!values?.secret?.trim())throw Error('Isi Bearer token untuk '+origin+' di tab Auth.');
   return {authMode:'bearer',authUser:'',secret:values.secret};
  case 'basic':
   if(!values?.user?.trim())throw Error('Isi username Basic Auth untuk '+origin+' di tab Auth.');
   return {authMode:'basic',authUser:values.user,secret:values.secret??''};
  case 'api-key':
   if(!values?.apiKeyName||!values?.secret)throw Error('Isi nama dan nilai API Key untuk '+origin+' di tab Auth.');
   return {authMode:'api-key-'+(values.apiKeyIn??'header'),apiKeyName:values.apiKeyName,authUser:'',secret:values.secret};
  case 'oauth2-cc':
  case 'oauth2-code':
   if(!values?.secret)throw Error('Ambil token OAuth 2.0 untuk '+origin+' terlebih dahulu di tab Auth.');
   return {authMode:'bearer',authUser:'',secret:values.secret};
  case 'digest':
   if(!values?.user)throw Error('Isi username Digest Auth untuk '+origin+' di tab Auth.');
   return {authMode:'digest',authUser:values.user,secret:values.secret??''};
  default:
   return {authMode:'none',authUser:'',secret:''};
 }
}

$('auth').onchange=authUI;
// API Key inputs
for(const id of ['apiKeyName','apiKeyIn','apiKeyValue']){
 $(id)?.addEventListener('input',()=>{
  try{
   const context=requestAuthFields();
   const key=credentialKey(context);
   sessionCredentials.set(key,{apiKeyName:$('apiKeyName').value,apiKeyIn:$('apiKeyIn').value,secret:$('apiKeyValue').value});
  }catch{}
 });
}
// Digest inputs
for(const id of ['digestUser','digestSecret']){
 $(id)?.addEventListener('input',()=>{
  try{
   const context=requestAuthFields();
   const key=credentialKey(context);
   sessionCredentials.set(key,{user:$('digestUser').value,secret:$('digestSecret').value});
  }catch{}
 });
}
for(const id of ['user','secretBasic'])$(id).oninput=()=>{
 const context=requestAuthFields();
 if(context.auth.mode==='basic')rememberCredentials(context,$('user').value,$('secretBasic').value);
};
$('secret').oninput=()=>{
 const context=requestAuthFields();
 if(context.auth.mode==='bearer')rememberCredentials(context,'',$('secret').value);
};
// OAuth2 Client Credentials
if($('o2ccFetch'))$('o2ccFetch').onclick=async()=>{
 const btn=$('o2ccFetch');
 const status=$('o2ccStatus');
 btn.disabled=true;status.textContent='Mengambil token…';
 try{
  const resp=await fetch('/api/oauth2/token-cc',{
   method:'POST',
   headers:{'Content-Type':'application/json','X-Celi-Token':token},
   body:JSON.stringify({
    tokenUrl:$('o2ccTokenUrl').value.trim(),
    clientId:$('o2ccClientId').value.trim(),
    clientSecret:$('o2ccClientSecret').value,
    scope:$('o2ccScope').value.trim(),
    timeout:15
   })
  });
  const data=await resp.json();
  if(!resp.ok)throw Error(data.error||'Gagal mengambil token.');
  try{
   const context=requestAuthFields();
   sessionCredentials.set(credentialKey(context),{secret:data.access_token});
  }catch{}
  const exp=data.expires_in?` · kedaluwarsa ${data.expires_in}s`:'';
  status.textContent='✓ Token diterima'+exp;
  status.className='auth-token-status ok';
 }catch(e){
  status.textContent='✗ '+errMsg(e);
  status.className='auth-token-status err';
 }finally{btn.disabled=false;}
};
// OAuth2 Authorization Code + PKCE
if($('o2codeAuth'))$('o2codeAuth').onclick=async()=>{
 const btn=$('o2codeAuth');
 const status=$('o2codeStatus');
 btn.disabled=true;status.textContent='Membuka browser…';
 try{
  // 1. Generate PKCE
  const verifierBytes=new Uint8Array(48);
  crypto.getRandomValues(verifierBytes);
  const verifier=btoa(String.fromCharCode(...verifierBytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
  const challengeBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=btoa(String.fromCharCode(...new Uint8Array(challengeBytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
  // 2. Get state from backend
  const stateResp=await fetch('/api/oauth2/state',{method:'POST',headers:{'Content-Type':'application/json','X-Celi-Token':token},body:'{}'});
  const {state}=await stateResp.json();
  // 3. Build auth URL
  const redirectUri=window.location.origin+'/api/oauth2/callback';
  const authUrl=new URL($('o2codeAuthUrl').value.trim());
  authUrl.searchParams.set('response_type','code');
  authUrl.searchParams.set('client_id',$('o2codeClientId').value.trim());
  authUrl.searchParams.set('redirect_uri',redirectUri);
  authUrl.searchParams.set('state',state);
  authUrl.searchParams.set('code_challenge',challenge);
  authUrl.searchParams.set('code_challenge_method','S256');
  if($('o2codeScope').value.trim())authUrl.searchParams.set('scope',$('o2codeScope').value.trim());
  // 4. Open popup
  window.open(authUrl.toString(),'oauth2','width=500,height=650');
  status.textContent='Menunggu persetujuan di browser…';
  // 5. Wait for callback
  const waitResp=await fetch('/api/oauth2/wait?state='+state,{headers:{'X-Celi-Token':token},signal:AbortSignal.timeout(300000)});
  const waitData=await waitResp.json();
  if(!waitResp.ok)throw Error(waitData.error||'Callback gagal.');
  // 6. Exchange code for token
  const tokResp=await fetch('/api/oauth2/token-code',{
   method:'POST',
   headers:{'Content-Type':'application/json','X-Celi-Token':token},
   body:JSON.stringify({
    tokenUrl:$('o2codeTokenUrl').value.trim(),
    clientId:$('o2codeClientId').value.trim(),
    clientSecret:$('o2codeClientSecret').value,
    code:waitData.code,
    redirectUri,
    codeVerifier:verifier,
    timeout:15
   })
  });
  const tokData=await tokResp.json();
  if(!tokResp.ok)throw Error(tokData.error||'Gagal tukar code.');
  try{
   const context=requestAuthFields();
   sessionCredentials.set(credentialKey(context),{secret:tokData.access_token});
  }catch{}
  status.textContent='✓ Token diterima';
  status.className='auth-token-status ok';
 }catch(e){
  status.textContent='✗ '+errMsg(e);
  status.className='auth-token-status err';
 }finally{btn.disabled=false;}
};
