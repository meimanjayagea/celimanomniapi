'use strict';
const $=id=>document.getElementById(id);
const fields=['name','method','url','params','headers','body','env','assertions','timeout'];
const methods=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'];
const workspaceKey='celi-omniapi.workspace.v2';
const legacyKey='celi-omniapi.collections.v1';
const legacyProfileKey='celi-omniapi.environments.v1';
const themeKey='celi-omniapi.theme';
const token=document.querySelector('meta[name=celi-token]').content;
const uid=()=>crypto.randomUUID();
const blank=(name='Request baru')=>({id:uid(),name,scopeId:localScopeId,auth:{mode:'none'},method:'GET',url:'',params:'',headers:'',body:'',env:'',assertions:'',timeout:15});
const errMsg=e=>e instanceof Error?e.message:String(e);
const rows=s=>s.split(/\r?\n/).filter(x=>x.trim()&&!x.trim().startsWith('#'));
function pairs(s,separator){
 return rows(s).map(line=>{const i=line.indexOf(separator);if(i<1||!line.slice(0,i).trim())throw Error('Periksa format baris: gunakan pemisah '+separator+'.');return [line.slice(0,i).trim(),line.slice(i+1).trim()];});
}
const secretKey=k=>/(^|[-_. ])(api[-_ ]?key|key|token|secret|passwd|password|cookie|session|signature|credential)([-_. ]|$)|authorization/i.test(k);
function makeSafe(d){
 const refused=pairs(d.headers,':').some(([k])=>secretKey(k))||[d.params,d.env].some(s=>pairs(s,'=').some(([k])=>secretKey(k)));
 const q=d.url.split('?')[1]?.split('#')[0]||'';
 if(refused||[...new URLSearchParams(q).keys()].some(secretKey)||/^https?:\/\/[^/?#]*@/i.test(d.url))throw Error('Jangan simpan kredensial di koleksi. Gunakan tab Auth untuk Bearer atau Basic.');
 return d;
}
function normalize(x){
 if(!x||typeof x!=='object'||!methods.includes(x.method)||typeof x.name!=='string'||typeof x.url!=='string')throw Error('Format request tidak didukung.');
 const d=blank();
 for(const f of fields) if(f!=='timeout'&&typeof x[f]==='string')d[f]=x[f];
 d.scopeId=typeof x.scopeId==='string'?x.scopeId:localScopeId;
 d.auth=normalizeAuth(x.auth);
 const t=Number(x.timeout??15);d.timeout=Number.isInteger(t)&&t>=1&&t<=60?t:15;
 parseAssertions(d.assertions);
 return makeSafe(d);
}
let workspace=loadWorkspace();
// --- Tab system ---
// Setiap tab: {id, request, result, display, controller, pane, dirty}
let tabs=[];
let activeTabId=null;
// Compat: getter/setter untuk kode lama yang masih pakai `active`, `result`, `display`, `controller`
function getTab(id){return tabs.find(t=>t.id===(id??activeTabId));}
function activeTab(){return getTab(activeTabId);}
Object.defineProperty(globalThis,'active',{get(){return activeTab()?.request??null},set(v){const t=activeTab();if(t)t.request=v;}});
Object.defineProperty(globalThis,'result',{get(){return activeTab()?.result??null},set(v){const t=activeTab();if(t)t.result=v;}});
Object.defineProperty(globalThis,'display',{get(){return activeTab()?.display??'body'},set(v){const t=activeTab();if(t)t.display=v;}});
Object.defineProperty(globalThis,'controller',{get(){return activeTab()?.controller??null},set(v){const t=activeTab();if(t)t.controller=v;}});
function newTab(request){
 return {id:uid(),request:request??blank(),result:null,display:'body',controller:null,pane:'params',dirty:false};
}
function openTab(request){
 // Jika sudah ada tab untuk request ini, aktifkan saja
 const existing=tabs.find(t=>t.request?.id===request?.id);
 if(existing){activateTab(existing.id);return;}
 const tab=newTab(request);
 tabs.push(tab);
 activateTab(tab.id);
}
function activateTab(id){
 activeTabId=id;
 renderTabBar();
 const tab=activeTab();
 if(tab){
  loadIntoUI(tab.request);
  renderResult();
 }
}
function closeTab(id){
 const idx=tabs.findIndex(t=>t.id===id);
 if(idx<0)return;
 const tab=tabs[idx];
 if(tab.controller){tab.controller.abort();tab.controller=null;}
 tabs.splice(idx,1);
 if(!tabs.length){tabs.push(newTab());activeTabId=tabs[0].id;}
 else if(activeTabId===id){activeTabId=tabs[Math.min(idx,tabs.length-1)].id;}
 renderTabBar();
 const t=activeTab();
 if(t){loadIntoUI(t.request);renderResult();}
}
function renderTabBar(){
 const bar=$('reqTabBar');
 bar.replaceChildren();
 for(const tab of tabs){
  const btn=document.createElement('button');
  btn.className='req-tab'+(tab.id===activeTabId?' active':'');
  btn.setAttribute('role','tab');
  btn.setAttribute('aria-selected',tab.id===activeTabId?'true':'false');
  const req=tab.request;
  const methodEl=document.createElement('span');
  methodEl.className='tab-verb';
  methodEl.textContent=req?.method??'GET';
  methodEl.dataset.verb=req?.method??'GET';
  const nameEl=document.createElement('span');
  nameEl.className='tab-name';
  nameEl.textContent=(tab.dirty?'● ':'')+((req?.name&&req.name!=='Request baru')?req.name:(req?.url||'Request baru'));
  const close=document.createElement('button');
  close.className='tab-close';
  close.textContent='×';
  close.setAttribute('aria-label','Tutup tab');
  close.onclick=e=>{e.stopPropagation();closeTab(tab.id);};
  btn.append(methodEl,nameEl,close);
  btn.onclick=()=>activateTab(tab.id);
  bar.append(btn);
 }
 // Tombol tambah tab baru
 const add=document.createElement('button');
 add.className='req-tab-add';
 add.textContent='+';
 add.setAttribute('aria-label','Tab baru');
 add.onclick=()=>{tabs.push(newTab());activeTabId=tabs[tabs.length-1].id;renderTabBar();loadIntoUI(activeTab().request);renderResult();};
 bar.append(add);
}
// --- End tab system ---
let editingProfile='',pendingImport=null,importSequence=0;
const collapsedFolders=new Set();
const sessionCredentials=new Map();
const templatePattern=/\{\{\s*([\w.-]+)\s*\}\}/g;
const show=s=>{$('notice').textContent=s;};
function persist(next){
 localStorage.setItem(workspaceKey,JSON.stringify(next));
 workspace=next;
}

function readProfileVars(source){
 const variables=pairs(source,'=');
 for(const [name] of variables){
  if(!/^[\w.-]+$/.test(name))throw Error('Nama variabel tidak valid: '+name);
  if(secretKey(name))throw Error('Simpan kredensial melalui tab Auth.');
 }
 return variables;
}
function restoreProfiles(stored,scopes){
 const items=(Array.isArray(stored?.items)?stored.items:[]).filter(x=>{
  if(typeof x?.id!=='string'||typeof x.name!=='string'||typeof x.vars!=='string')return false;
  if(x.collectionId&&!scopes.some(scope=>scope.id===x.collectionId&&scope.parentId===null))return false;
  try{readProfileVars(x.vars);return true;}catch{return false;}
 });
 return {active:items.some(x=>x.id===stored.active)?stored.active:'',items};
}
function loadWorkspace(){
 try{
  const saved=JSON.parse(localStorage.getItem(workspaceKey)||'null');
  if(saved){
   const loaded=normalizeWorkspace(saved);
   if(loaded.scopes.find(scope=>scope.id===localScopeId)?.parentId!==null)throw Error('Folder lokal tidak valid.');
   return {...loaded,profiles:restoreProfiles(saved.profiles,loaded.scopes)};
  }
 }catch{console.warn('Koleksi tersimpan tidak bisa dibaca.');}
 let legacy=restoreLegacy([]);
 let profiles={active:'',items:[]};
 try{
  legacy=restoreLegacy(JSON.parse(localStorage.getItem(legacyKey)||'[]'));
 }catch{console.warn('Koleksi lama tidak bisa dibaca.');}
 try{
  profiles=restoreProfiles(JSON.parse(localStorage.getItem(legacyProfileKey)||'null'),legacy.scopes);
 }catch{console.warn('Profil environment lama tidak bisa dibaca.');}
 return {...legacy,profiles};
}

function draftScope(scopes, folder, create = false) {
 const root=$('collectionScope').value;
 const current=scopeTrail(scopes,active.scopeId);
 if(current[0].id===root&&scopePath(scopes,active.scopeId)===folder) return active.scopeId;
 return folderScope(scopes,root,folder,create);
}

function rootScopeOptions(){
 return workspace.scopes.filter(scope=>scope.parentId===null).map(scope=>new Option(scope.name,scope.id));
}
function refreshFolders() {
 const root=$('collectionScope').value;
 $('folders').replaceChildren(...workspace.scopes
  .filter(scope=>scope.parentId!==null&&scopeTrail(workspace.scopes,scope.id)[0].id===root)
  .map(scope=>scopePath(workspace.scopes,scope.id)).map(path=>new Option(path,path)));
}
function collectionSelect(root) {
 const select=$('collectionScope');
 select.replaceChildren(...rootScopeOptions());
 select.value=root;
 refreshFolders();
}

function appendProfiles(current, imported) {
 const items=[...current.items];
 for(const profile of imported){
  let name=profile.name;
  let suffix=2;
  while(items.some(item=>item.collectionId===profile.collectionId&&item.name.toLowerCase()===name.toLowerCase())){
   name=profile.name+' ('+suffix+')';
   suffix++;
  }
  items.push({...profile,name});
 }
 return {active:current.active,items};
}

function renderEnvironments(){
 const {profiles}=workspace;
 const select=$('environment');
 const available=profiles.items.filter(x=>!x.collectionId||x.collectionId===$('collectionScope').value);
 select.replaceChildren(new Option('Tanpa environment',''),...available.map(x=>new Option(x.name,x.id)));
 select.value=available.some(x=>x.id===profiles.active)?profiles.active:'';
 showVariableStatus();
}
function saveProfiles(next){
 persist({...workspace,profiles:next});
 renderEnvironments();
}
function openProfile(id){
 const profile=workspace.profiles.items.find(x=>x.id===id);
 editingProfile=profile?.id??'';
 $('envName').value=profile?.name??'';
 $('envVars').value=profile?.vars??'';
 $('deleteEnv').disabled=!profile;
 $('envNotice').textContent='';
}
function effectiveVars(d){
 const {profiles}=workspace;
 const environment=profiles.items.find(x=>x.id===$('environment').value);
 return collectVariables(workspace.scopes,d.scopeId,environment,d.env);
}
function showVariableStatus(){
 const element=$('urlVariables');
 element.replaceChildren();
 const names=[...new Set([...$('url').value.matchAll(templatePattern)].map(match=>match[1]))];
 element.hidden=!names.length;
 if(!names.length)return;
 let defined;
 try{defined=effectiveVars(request());}catch{defined=new Map();}
 for(const name of names){
  const item=document.createElement('li');
  item.textContent='{{'+name+'}} '+(defined.has(name)?'terisi · '+defined.get(name).source:'belum diisi');
  if(!defined.has(name))item.className='missing';
  element.append(item);
 }
}
function request(){
 const folder=$('folder').value;
 const mode=$('auth').value;
 const d={id:active.id,scopeId:draftScope(workspace.scopes,folder),auth:normalizeAuth(active.auth.mode===mode?active.auth:{mode})};
 for(const k of fields)d[k]=k==='timeout'?Number($(k).value):$(k).value;
 d.name=d.name.trim()||'Request tanpa nama';return d;
}
function switchPane(panel){
 const tab=activeTab();
 if(tab)tab.pane=panel;
 for(const b of $('tabs').querySelectorAll('[data-pane]'))b.classList.toggle('active',b.dataset.pane===panel);
 for(const x of document.querySelectorAll('[data-section]'))x.hidden=x.dataset.section!==panel;
 if(panel==='raw')renderRaw();
}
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
  return {auth:{mode:'unsupported'},source:active,shared:false};
 }
}
// Show/hide auth fields based on mode
function authUI(){
 const mode=$('auth').value;
 // Legacy fields (basic/bearer used directly on old scopeDialog) — keep hidden
 const legacyUser=$('user'),legacySecret=$('secret');
 if(legacyUser)legacyUser.hidden=true;
 if(legacySecret)legacySecret.hidden=true;
 // Show correct panel
 for(const id of ['authBearer','authBasic','authApiKey','authOAuth2CC','authOAuth2Code','authDigest']){
  const el=$(id);if(el)el.hidden=true;
 }
 const panelMap={
  'bearer':'authBearer','basic':'authBasic','api-key':'authApiKey',
  'oauth2-cc':'authOAuth2CC','oauth2-code':'authOAuth2Code','digest':'authDigest'
 };
 const panel=panelMap[mode];
 if(panel&&$(panel))$(panel).hidden=false;
 // Update authSource hint
 try{
  const context=requestAuthFields();
  const {auth,source,shared}=context;
  const place=shared?(source.parentId===null?'koleksi ':'folder ')+source.name:'request ini';
  $('authSource').textContent=(authLabels[auth.mode]??auth.mode)+' · '+place;
 }catch{$('authSource').textContent='';}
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
function renderCollection(){
 const list=$('collection');list.replaceChildren();
 const filter=$('search').value.trim().toLowerCase();
 const renderScope=(scope,parentMatches=false)=>{
  const matches=parentMatches||!filter||scope.name.toLowerCase().includes(filter);
  const children=document.createElement('div');children.className='folder-items';
  for(const child of workspace.scopes.filter(item=>item.parentId===scope.id)){
   const entry=renderScope(child,matches);
   if(entry)children.append(entry);
  }
  const path=scopePath(workspace.scopes,scope.id);
  const prefix=path+' / ';
  for(const d of workspace.requests.filter(item=>item.scopeId===scope.id)){
   if(!matches&&!(d.name+' '+d.method).toLowerCase().includes(filter))continue;
   const b=document.createElement('button');b.className='entry'+(d.id===active?.id?' current':'');
   const m=document.createElement('span');m.className='verb'+(d.method==='GET'?'':' write');m.textContent=d.method;m.dataset.verb=d.method;
   const name=document.createElement('span');name.textContent=path&&d.name.startsWith(prefix)?d.name.slice(prefix.length):d.name;
   b.append(m,name);b.onclick=()=>load(d);children.append(b);
  }
  if(!matches&&!children.children.length)return null;
  const node=document.createElement('details');node.className='collection-folder';
  node.open=!!filter||!collapsedFolders.has(scope.id);
  node.addEventListener('toggle',()=>{
   if(!node.isConnected||$('search').value.trim())return;
   if(node.open)collapsedFolders.delete(scope.id);
   else collapsedFolders.add(scope.id);
  });
  const label=document.createElement('summary');label.textContent=scope.name;
  node.append(label,children);
  return node;
 };
 for(const scope of workspace.scopes.filter(item=>item.parentId===null)){
  const group=renderScope(scope);
  if(group)list.append(group);
 }
}
function load(d){
 openTab(d);
}
function loadIntoUI(d){
 if(!d)return;
 const tab=activeTab();
 if(tab){tab.request=d;}
 if(tab?.controller){tab.controller.abort();tab.controller=null;$('send').textContent='Kirim ↗';}
 for(const k of fields)$(k).value=d[k];
 const [root]=scopeTrail(workspace.scopes,d.scopeId);
 collectionSelect(root.id);
 $('folder').value=scopePath(workspace.scopes,d.scopeId);
 $('auth').value=d.auth.mode;$('user').value='';$('secret').value='';authUI();
 const saved=workspace.requests.some(x=>x.id===d.id);
 $('del').disabled=!saved;
 $('dup').disabled=!saved;
 renderTabBar();
 renderCollection();renderEnvironments();renderRaw();show('');
 showVariableStatus();
 if(tab)switchPane(tab.pane??'params');
}

function renderRaw(){
 try{
  $('rawRequest').value=formatHTTP(request());
  $('downloadHTTP').disabled=false;
 }catch(e){
  $('rawRequest').value=errMsg(e);
  $('downloadHTTP').disabled=true;
 }
}

const responseTabs={body:'bodyTab',headers:'headTab',timeline:'timelineTab',assertions:'assertTab'};
const phaseLabels={start:'Mulai',connected:'Koneksi siap',reused:'Koneksi digunakan kembali',sent:'Request terkirim','first-byte':'Byte respons pertama',finished:'Respons selesai'};
function renderResponseDetails(){
 const element=$('responseDetails');
 element.replaceChildren();
 if(!result)return;
 const list=document.createElement('ul');
 if(display==='timeline'){
  for(const timing of result.timeline??[]){
   const row=document.createElement('li');row.className='timeline-row';
   const caption=document.createElement('div');caption.className='timeline-caption';
   const label=document.createElement('span');label.textContent=phaseLabels[timing.phase]??timing.phase;
   const value=document.createElement('span');value.textContent=timing.ms+' ms';
   const bar=document.createElement('progress');bar.max=Math.max(1,result.duration);bar.value=timing.ms;bar.setAttribute('aria-label',label.textContent);
   caption.append(label,value);row.append(caption,bar);list.append(row);
  }
 }else{
  for(const check of result.checks){
   const row=document.createElement('li');row.className='assert-row';
   const status=document.createElement('strong');status.className=check.passed?'pass':'failure';status.textContent=check.passed?'Lulus':'Gagal';
   const text=document.createElement('code');text.textContent=check.rule;
   row.append(status,text);
   if(check.detail){const detail=document.createElement('div');detail.textContent=check.detail;row.append(detail);}
   list.append(row);
  }
 }
 if(list.children.length)element.append(list);
 else element.textContent=display==='timeline'?'Timeline tidak tersedia.':'Belum ada assertion untuk request ini.';
}
function renderResult(){
 for(const [tab,id] of Object.entries(responseTabs))$(id).classList.toggle('active',display===tab);
 $('assertTab').textContent=result?.checks.length?'Assert '+result.checks.filter(check=>check.passed).length+'/'+result.checks.length:'Assert';
 $('badge').textContent=result?result.status:'Belum ada request';
 $('badge').dataset.status=result?result.status[0]:'';
 $('respMeta').textContent=result?result.duration+' ms · '+result.bytes.toLocaleString('id-ID')+' byte'+(result.truncated?' · dipotong pada 2 MiB':''):'Kirim request untuk melihat hasilnya di sini.';
 let out='';
 if(result){
  if(display==='headers')out=Object.entries(result.headers).flatMap(([k,vs])=>vs.map(v=>k+': '+v)).join('\n');
  else if(display==='body'){out=result.body;try{out=JSON.stringify(JSON.parse(out),null,2);}catch{}}
 }
 const details=display==='timeline'||display==='assertions';
 $('output').hidden=details;
 $('responseDetails').hidden=!details;
 if(details)renderResponseDetails();
 $('output').textContent=out;
}
function buildRequest(d){
 const vars=effectiveVars(d);
 const tpl=v=>v.replace(templatePattern,(_,k)=>{if(!vars.has(k))throw Error('Variabel belum diisi: '+k);return vars.get(k).value;});
 let url;try{url=new URL(tpl(d.url));}catch(e){if(errMsg(e).startsWith('Variabel'))throw e;throw Error('Masukkan URL HTTP(S) yang lengkap.');}
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('Gunakan HTTP(S) tanpa username atau password di URL.');
 for(const [k,v] of pairs(d.params,'='))url.searchParams.append(tpl(k),tpl(v));
 if(!Number.isInteger(d.timeout)||d.timeout<1||d.timeout>60)throw Error('Timeout harus antara 1 dan 60 detik.');
 const headers=Object.fromEntries(pairs(d.headers,':').map(([k,v])=>[k,tpl(v)]));
 const body=tpl(d.body);
 if(body.trim().match(/^[{\[]/) && !Object.keys(headers).some(x=>x.toLowerCase()==='content-type')){
  try{JSON.parse(body);headers['Content-Type']='application/json';}catch{}
 }
 return {method:d.method,url:url.href,headers,body,timeout:d.timeout,...outgoingAuth(d)};
}
async function send(){
 const tab=activeTab();
 if(!tab)return;
 if(tab.controller){tab.controller.abort();tab.controller=null;$('send').textContent='Kirim ↗';return;}
 let body,rules;
 try{const draft=request();rules=parseAssertions(draft.assertions);body=JSON.stringify(buildRequest(draft));}catch(e){show(errMsg(e));return;}
 const current=new AbortController();tab.controller=current;$('send').textContent='Batalkan';show('Mengirim…');tab.result=null;renderResult();
 try{
  const resp=await fetch('/api/request',{method:'POST',headers:{'Content-Type':'application/json','X-Celi-Token':token},body,signal:current.signal});
  const data=await resp.json().catch(()=>({error:'Server lokal tidak merespons dengan benar.'}));
  if(!resp.ok)throw Error(data.error||'Request gagal.');
  if(tab.controller===current){tab.result={...data,checks:evaluateAssertions(rules,data)};renderResult();show('Respons diterima.');}
 }catch(e){if(tab.controller===current)show(e.name==='AbortError'?'Request dibatalkan.':errMsg(e));}
 finally{if(tab.controller===current){tab.controller=null;$('send').textContent='Kirim ↗';}}
}
$('tabs').onclick=e=>{if(e.target.dataset.pane)switchPane(e.target.dataset.pane);};
$('auth').onchange=authUI;$('search').oninput=renderCollection;
for(const field of ['user','secret'])$(field)?.addEventListener('input',()=>{
 try{rememberCredentials(requestAuthFields(),$('user').value,$('secret').value);}catch{}
});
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
// Basic inputs (new ids)
for(const id of ['user','secretBasic']){
 const el=$(id);
 if(el)el.addEventListener('input',()=>{
  try{
   const context=requestAuthFields();
   sessionCredentials.set(credentialKey(context),{user:$('user').value,secret:$('secretBasic').value});
  }catch{}
 });
}
// Bearer
if($('secret'))$('secret').addEventListener('input',()=>{
 try{
  const context=requestAuthFields();
  sessionCredentials.set(credentialKey(context),{user:'',secret:$('secret').value});
 }catch{}
});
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
$('new').onclick=()=>{
 const root=$('collectionScope').value;
 const req=blank();
 if(active&&scopeTrail(workspace.scopes,active.scopeId)[0].id===root)req.scopeId=active.scopeId;
 req.auth={mode:'inherit'};
 openTab(req);switchPane('params');$('name').select();
};
$('save').onclick=()=>{try{
 const d=makeSafe(request());const i=workspace.requests.findIndex(x=>x.id===d.id);
 parseAssertions(d.assertions);
 if(i<0&&workspace.requests.length>=200)throw Error('Koleksi maksimal 200 request.');
 const scopes=[...workspace.scopes],requests=[...workspace.requests];
 d.scopeId=draftScope(scopes,$('folder').value,true);
 if(i<0)requests.push(d);else requests[i]=d;
 persist({...workspace,scopes,requests});
 if(active.auth.mode!==d.auth.mode)sessionCredentials.delete(credentialKey({source:active,auth:active.auth,shared:false}));
 active=d;$('name').value=d.name;$('folder').value=scopePath(scopes,d.scopeId);$('del').disabled=false;
 refreshFolders();renderCollection();showVariableStatus();authUI();show('Disimpan lokal. Jangan simpan secret di URL, Body, atau Vars.');
 }catch(e){show(errMsg(e));}};
$('del').onclick=()=>{if(!confirm('Hapus request ini dari koleksi lokal?'))return;try{
 const requests=workspace.requests.filter(x=>x.id!==active.id);
 persist({...workspace,requests});
 for(const mode of ['basic','bearer'])sessionCredentials.delete(credentialKey({source:active,auth:{mode},shared:false}));
 load(requests[0]??blank());show('Request dihapus.');
 }catch(e){show(errMsg(e));}};
$('dup').onclick=()=>{try{
 if(workspace.requests.length>=200)throw Error('Koleksi maksimal 200 request.');
 const copy={...active,id:uid(),name:active.name+' (salinan)'};
 persist({...workspace,requests:[...workspace.requests,copy]});
 load(copy);show('Request diduplikat.');
 }catch(e){show(errMsg(e));}};
$('renameScope').onclick=()=>{
 const id=$('selectedScope').value;
 const name=$('scopeRename').value.trim();
 if(!name){$('scopeNotice').textContent='Masukkan nama baru.';return;}
 const scope=workspace.scopes.find(s=>s.id===id);
 if(!scope)return;
 if(workspace.scopes.some(s=>s.id!==id&&s.parentId===scope.parentId&&s.name===name)){$('scopeNotice').textContent='Nama sudah dipakai.';return;}
 const scopes=workspace.scopes.map(s=>s.id===id?{...s,name}:s);
 persist({...workspace,scopes});
 renderCollection();collectionSelect($('collectionScope').value);
 $('scopeNotice').textContent='Nama diperbarui.';
};
$('collectionScope').onchange=()=>{$('folder').value='';refreshFolders();renderEnvironments();authUI();};
$('folder').oninput=()=>{showVariableStatus();authUI();};
$('send').onclick=send;$('url').onkeydown=e=>{if(e.key==='Enter')send();};
for(const [tab,id] of Object.entries(responseTabs))$(id).onclick=()=>{display=tab;renderResult();};
$('url').oninput=()=>{showVariableStatus();if(!$('rawRequest').closest('section').hidden)renderRaw();};
$('env').oninput=showVariableStatus;
for(const field of ['name','method'])$(field).addEventListener('input',()=>{if(!$('rawRequest').closest('section').hidden)renderRaw();});

$('environment').onchange=()=>{
 const {profiles}=workspace;
 try{saveProfiles({...profiles,active:$('environment').value});}catch(e){renderEnvironments();show(errMsg(e));}
};
$('manageEnv').onclick=()=>{openProfile($('environment').value);$('envDialog').showModal();$('envName').focus();};
$('closeEnv').onclick=()=>$('envDialog').close();
$('newEnv').onclick=()=>{openProfile('');$('envName').focus();};
$('deleteEnv').onclick=()=>{
 const {profiles}=workspace;
 const profile=profiles.items.find(x=>x.id===editingProfile);
 if(!profile||!confirm('Hapus profil '+profile.name+'?'))return;
 try{
  saveProfiles({active:profiles.active===profile.id?'':profiles.active,items:profiles.items.filter(x=>x.id!==profile.id)});
  $('envDialog').close();
 }catch(e){$('envNotice').textContent=errMsg(e);}
};
$('saveEnv').onclick=()=>{
 try{
  const {profiles}=workspace;
  const name=$('envName').value.trim();
  if(!name)throw Error('Masukkan nama profil.');
  const original=profiles.items.find(x=>x.id===editingProfile);
  if(profiles.items.some(x=>x.id!==editingProfile&&x.collectionId===original?.collectionId&&x.name.toLowerCase()===name.toLowerCase()))throw Error('Nama profil sudah dipakai.');
  const vars=$('envVars').value;
  readProfileVars(vars);
  const profile={...original,id:editingProfile||uid(),name,vars};
  const items=editingProfile?profiles.items.map(x=>x.id===editingProfile?profile:x):[...profiles.items,profile];
  saveProfiles({active:profile.id,items});
  $('envDialog').close();
 }catch(e){$('envNotice').textContent=errMsg(e);}
};

function scopeDialogContext(){
 const scope=workspace.scopes.find(item=>item.id===$('selectedScope').value);
 const mode=$('scopeAuth').value;
 return {source:scope,shared:true,auth:normalizeAuth(mode===scope.auth.mode?scope.auth:{mode})};
}
function showScopeSettings(){
 const scope=workspace.scopes.find(item=>item.id===$('selectedScope').value);
 $('scopeVars').value=scope.vars;
 $('scopeAuth').value=scope.auth.mode;
 $('scopeAuth').querySelector('option[value=inherit]').disabled=scope.parentId===null;
 $('scopeNotice').textContent='';
 $('scopeRename').value=scope.name;
 authFields('scopeUser','scopeSecret',scopeDialogContext());
}
function closeScopeDialog(){
 $('scopeUser').value='';$('scopeSecret').value='';
 $('scopeDialog').close();
}
$('manageScope').onclick=()=>{
 try{
  const root=$('collectionScope').value;
  const scopes=workspace.scopes.filter(item=>scopeTrail(workspace.scopes,item.id)[0].id===root);
  $('selectedScope').replaceChildren(...scopes.map(scope=>new Option(scope.parentId===null?scope.name:scopePath(scopes,scope.id),scope.id)));
  $('selectedScope').value=draftScope(workspace.scopes,$('folder').value);
  showScopeSettings();$('scopeDialog').showModal();
 }catch(e){show(errMsg(e));}
};
$('selectedScope').onchange=showScopeSettings;
$('scopeAuth').onchange=()=>authFields('scopeUser','scopeSecret',scopeDialogContext());
$('scopeDialog').addEventListener('close',()=>{$('scopeUser').value='';$('scopeSecret').value='';});
$('closeScope').onclick=closeScopeDialog;
$('saveScope').onclick=()=>{
 try{
  const context=scopeDialogContext();
  const vars=$('scopeVars').value;
  readProfileVars(vars);
  const scope={...context.source,vars,auth:context.auth};
  const scopes=workspace.scopes.map(item=>item.id===scope.id?scope:item);
  persist({...workspace,scopes});
  if(context.source.auth.mode!==context.auth.mode)sessionCredentials.delete(credentialKey({...context,auth:context.source.auth}));
  rememberCredentials(context,$('scopeUser').value,$('scopeSecret').value);
  closeScopeDialog();showVariableStatus();authUI();show('Pengaturan tersimpan.');
 }catch(e){$('scopeNotice').textContent=errMsg(e);}
};

function setTheme(theme){
 if(theme==='light'||theme==='dark')document.documentElement.dataset.theme=theme;
 else delete document.documentElement.dataset.theme;
 $('theme').value=theme;
}
let theme='system';
try{const stored=localStorage.getItem(themeKey);if(stored==='light'||stored==='dark')theme=stored;}catch{}
setTheme(theme);
$('theme').onchange=()=>{
 const next=$('theme').value;
 setTheme(next);
 try{localStorage.setItem(themeKey,next);}catch(e){show(errMsg(e));}
};

const importSize=2*1024*1024;
function importSummary(batch){
 const profiles=batch.profiles.length;
 const skipped=batch.skipped?' Dilewati '+batch.skipped+' request atau file.':'';
 return batch.requests.length+' request'+(profiles?' dan '+profiles+' profil environment':'')+' diimpor.'+skipped;
}
function commitImport(batch){
 if(workspace.requests.length+batch.requests.length>200)throw Error('Koleksi maksimal 200 request.');
 const profiles=appendProfiles(workspace.profiles,batch.profiles);
 persist({scopes:[...workspace.scopes,...batch.scopes],requests:[...workspace.requests,...batch.requests],profiles});
 if(batch.requests.length)load(batch.requests[0]);
 else{collectionSelect($('collectionScope').value);renderCollection();renderEnvironments();}
 show(importSummary(batch));
}
function previewImport(batch){
 if(workspace.requests.length+batch.requests.length>200)throw Error('Koleksi maksimal 200 request.');
 pendingImport=batch;
 $('importSummary').textContent=importSummary(batch).replace('diimpor','siap diimpor');
 $('importIssues').textContent=batch.issues.join('\n');
 $('importIssues').hidden=!batch.issues.length;
 $('applyImport').disabled=!!batch.skipped&&!batch.requests.length&&!batch.profiles.length;
 $('importDialog').showModal();
}
$('importDialog').addEventListener('cancel',()=>{pendingImport=null;show('Impor dibatalkan.');});
$('cancelImport').onclick=()=>{
 pendingImport=null;
 $('importDialog').close();
 show('Impor dibatalkan.');
};
$('applyImport').onclick=()=>{
 if(!pendingImport)return;
 try{
  commitImport(pendingImport);
  pendingImport=null;
  $('importDialog').close();
 }catch(e){$('importSummary').textContent=errMsg(e);}
};

$('import').onclick=()=>$('pick').click();
$('pick').onchange=async()=>{
 const [file]=$('pick').files;
 $('pick').value='';
 if(!file)return;
 const sequence=++importSequence;
 try{
  if(file.size>importSize)throw Error('File impor terlalu besar (maksimal 2 MiB).');
  const raw=await file.text();
  if(sequence!==importSequence)return;
  const empty={scopes:[],requests:[],profiles:[],issues:[],skipped:0};
  if(/\.(?:bru|http)$/i.test(file.name)){
   const requests=/\.bru$/i.test(file.name)?[parseBru(raw,file.name)]:parseHTTP(raw,file.name);
   const batch={...empty,requests};
   if(requests.some(d=>d.skippedVars)) {
    batch.issues.push(file.name+' — variabel rahasia atau tidak didukung dilewati');
    previewImport(batch);
   } else commitImport(batch);
   return;
  }
  const obj=JSON.parse(raw);
  if(obj?.format==='celiomniapi-v2'){
   previewImport({...empty,...normalizeWorkspace(obj,true)});
  }else if(obj?.format==='celiomniapi-v1'){
   if(!Array.isArray(obj.requests)||obj.requests.length>200)throw Error('Koleksi JSON tidak valid.');
   previewImport({...empty,...restoreLegacy(obj.requests,uid(),file.name.replace(/\.json$/i,''))});
  }else if(obj?._postman_variable_scope==='environment'){
   const env=parsePostmanEnvironment(obj,authVariableNames([...workspace.scopes,...workspace.requests]));
   if(env.skipped)empty.issues.push(env.skipped+' variabel rahasia atau tidak didukung dilewati');
   previewImport({...empty,profiles:[env.profile]});
  }else previewImport(parsePostman(obj));
 }catch(e){if(sequence===importSequence)show(errMsg(e));}
};
$('importFolder').onclick=()=>$('pickFolder').click();
$('pickFolder').onchange=async()=>{
 const selected=[...$('pickFolder').files];
 $('pickFolder').value='';
 if(!selected.length)return;
 const sequence=++importSequence;
 try{
  const files=[];
  let totalSize=0;
  for(const file of selected){
   const path=file.webkitRelativePath.split('/');
   if(!/\.(?:bru|http)$/i.test(file.name)&&file.name.toLowerCase()!=='bruno.json')continue;
   if(path.some(part=>['.git','node_modules'].includes(part.toLowerCase())))continue;
   if(path.length<2||path.length>22)throw Error('Path atau kedalaman folder tidak didukung.');
   if(file.size>importSize)throw Error(file.name+' terlalu besar (maksimal 2 MiB).');
   totalSize+=file.size;
   if(totalSize>6*importSize)throw Error('File dalam folder melebihi 12 MiB.');
   files.push({path,raw:await file.text()});
   if(sequence!==importSequence)return;
  }
  if(!files.length)throw Error('Tidak ada file .bru atau .http yang bisa diimpor.');
  previewImport(parseCollectionFolder(files));
 }catch(e){if(sequence===importSequence)show(errMsg(e));}
};
function download(content,type,name){
 const href=URL.createObjectURL(new Blob([content],{type}));
 const anchor=document.createElement('a');anchor.href=href;anchor.download=name;anchor.click();
 setTimeout(()=>URL.revokeObjectURL(href),1000);
}
$('export').onclick=()=>{try{
 const {scopes,requests}=normalizeWorkspace(workspace);
 download(JSON.stringify({format:'celiomniapi-v2',scopes,requests},null,2),'application/json','celiomniapi-collection.json');
 show('Ekspor dibuat. Periksa isi file sebelum membagikannya.');
 }catch(e){show(errMsg(e));}};
$('exportBru').onclick=()=>{try{
 if(!active)throw Error('Pilih request terlebih dahulu.');
 const req=active;
 const lines=['meta {','  name: '+req.name,'  method: '+req.method,'  seq: 1','}','','http {','  method: '+req.method,'  url: '+req.url,'}'];
 if(req.headers.trim()){
  lines.push('','headers {');
  try{for(const [k,v] of pairs(req.headers,':'))lines.push('  '+k+': '+v);}catch{}
  lines.push('}');
 }
 if(req.body.trim()){
  lines.push('','body:json {','  '+req.body.trim(),'}');
 }
 const name=req.name.replace(/[<>:"/\\|?*\x00-\x1F]/g,'-').replace(/[ .]+$/g,'')||'request';
 download(lines.join('\n'),'text/plain',name+'.bru');
 show('File .bru diekspor.');
 }catch(e){show(errMsg(e));}};
let runnerController=null;
$('runCollection').onclick=async()=>{
 const root=$('collectionScope').value;
 const requests=workspace.requests.filter(r=>{try{return scopeTrail(workspace.scopes,r.scopeId)[0].id===root;}catch{return false;}});
 if(!requests.length){show('Tidak ada request di koleksi ini.');return;}
 $('runnerResults').replaceChildren();
 $('runnerStatus').textContent='0 / '+requests.length+' selesai';
 $('cancelRunner').disabled=false;
 $('runnerDialog').showModal();
 runnerController=new AbortController();
 let done=0;
 for(const req of requests){
  if(runnerController.signal.aborted)break;
  const row=document.createElement('div');row.className='runner-row';
  const label=document.createElement('span');label.textContent=req.name;
  const badge=document.createElement('span');badge.textContent='…';
  row.append(label,badge);$('runnerResults').append(row);
  try{
   const body=JSON.stringify(buildRequest(req));
   const resp=await fetch('/api/request',{method:'POST',headers:{'Content-Type':'application/json','X-Celi-Token':token},body,signal:runnerController.signal});
   const data=await resp.json();
   if(!resp.ok)throw Error(data.error||'Gagal.');
   const checks=evaluateAssertions(parseAssertions(req.assertions),data);
   const passed=checks.every(c=>c.passed);
   badge.textContent=data.status+(checks.length?(passed?' ✓':' ✗'):'');
   badge.className=passed?'pass':'failure';
  }catch(e){
   badge.textContent=e.name==='AbortError'?'Dibatalkan':errMsg(e);
   badge.className='failure';
  }
  done++;
  $('runnerStatus').textContent=done+' / '+requests.length+' selesai';
 }
 runnerController=null;$('cancelRunner').disabled=true;
};
$('cancelRunner').onclick=()=>{runnerController?.abort();};
$('closeRunner').onclick=()=>{runnerController?.abort();$('runnerDialog').close();};
$('downloadHTTP').onclick=()=>{try{
 const d=request();
 const name=d.name.replace(/[<>:"/\\|?*\x00-\x1F]/g,'-').replace(/[ .]+$/g,'')||'request';
 download(formatHTTP(d),'text/plain',name+'.http');
 show('File .http diekspor.');
 }catch(e){show(errMsg(e));}};
// Drag handle — resize request/response split
(()=>{
 const handle=$('dragHandle');
 const panel=$('responsePanel');
 const content=$('tabContent');
 let dragging=false,startY=0,startH=0;
 handle.addEventListener('mousedown',e=>{
  dragging=true;startY=e.clientY;
  startH=panel.getBoundingClientRect().height;
  document.body.style.cursor='row-resize';
  document.body.style.userSelect='none';
 });
 document.addEventListener('mousemove',e=>{
  if(!dragging)return;
  const delta=startY-e.clientY;
  const newH=Math.max(80,Math.min(startH+delta,window.innerHeight*0.8));
  panel.style.height=newH+'px';
 });
 document.addEventListener('mouseup',()=>{
  if(!dragging)return;
  dragging=false;
  document.body.style.cursor='';
  document.body.style.userSelect='';
 });
})();

// Init tabs
const firstRequest=workspace.requests[0]??blank('Request pertama');
tabs=[newTab(firstRequest)];
activeTabId=tabs[0].id;
renderTabBar();
loadIntoUI(tabs[0].request);
renderResult();
