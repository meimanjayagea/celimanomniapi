'use strict';
const templatePattern=/\{\{\s*([\w.-]+)\s*\}\}/g;
const show=s=>{$('notice').textContent=s;};

function draftScope(scopes, folder, create = false) {
 const active=activeTab().request;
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

function requestEnvironment(d){
 const root=scopeTrail(workspace.scopes,d.scopeId)[0].id;
 return workspace.profiles.items.find(item=>item.id===$('environment').value&&(!item.collectionId||item.collectionId===root));
}

function effectiveVars(d){
 return collectVariables(workspace.scopes,d.scopeId,requestEnvironment(d),d.env,activeGlobals());
}
function showVariableStatus(){
 const element=$('urlVariables');
 element.replaceChildren();
 const templates=[$('url').value,...pathVariableNames($('url').value).map(name=>pathValues[name]??'')];
 const names=[...new Set(templates.flatMap(template=>[...template.matchAll(templatePattern)].map(match=>match[1])))];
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
 const active=activeTab().request;
 const folder=$('folder').value;
 const mode=$('auth').value;
 const d={id:active.id,scopeId:draftScope(workspace.scopes,folder),auth:normalizeAuth(active.auth.mode===mode?active.auth:{mode})};
 for(const k of fields)d[k]=k==='timeout'?Number($(k).value):$(k).value;
 // The textarea normalizes line endings. Keep the original bytes until the body is edited.
 if(d.body===active.body.replace(/\r\n?/g,'\n'))d.body=active.body;
 d.params='';
 d.queryRows=normalizeFields(queryTable);
 d.headerRows=normalizeFields(headerTable);
 d.headers=headerPairs(d).map(([key,value])=>key+': '+value).join('\n');
 d.pathValues=Object.fromEntries(pathVariableNames(d.url).filter(name=>Object.hasOwn(pathValues,name)).map(name=>[name,pathValues[name]]));
 d.name=d.name.trim()||'Request tanpa nama';return d;
}
function switchPane(panel){
 const tab=activeTab();
 if(tab)tab.pane=panel;
 for(const b of $('tabs').querySelectorAll('[data-pane]'))b.classList.toggle('active',b.dataset.pane===panel);
 for(const x of document.querySelectorAll('[data-section]'))x.hidden=x.dataset.section!==panel;
 if(panel==='raw')renderRaw();
}

function load(d){
 openTab(d);
}
function loadIntoUI(d){
 if(!d)return;
 const tab=activeTab();
 if(tab){tab.request=d;}
 $('send').textContent=tab?.controller?'Batalkan':'Kirim ↗';
 for(const k of fields)$(k).value=d[k];
 $('method').dataset.verb=d.method;
 loadFieldTables(d);
 const [root]=scopeTrail(workspace.scopes,d.scopeId);
 collectionSelect(root.id);
 $('folder').value=scopePath(workspace.scopes,d.scopeId);
 $('auth').value=d.auth.mode;authUI();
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

function buildRequest(d,localVars=[],draftHeaders=headerPairs(d),vars=effectiveVars(d),authFor=outgoingAuth){
 for(const [name,value] of localVars)vars.set(name,{value,source:'skrip'});
 const tpl=(value,encode=String)=>value.replace(templatePattern,(_,k)=>{
  if(!vars.has(k))throw Error('Variabel belum diisi: '+k);
  return encode(vars.get(k).value);
 });
 const {base,query,fragment}=splitRequestURL(d.url);
 const address=withPathVariables(base,d.pathValues??{},tpl,true);
 const fullURL=tpl(address)+(query?'?'+tpl(query,encodeURIComponent):'')+tpl(fragment);
 let url;try{url=new URL(fullURL);}catch{throw Error('Masukkan URL HTTP(S) yang lengkap.');}
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('Gunakan HTTP(S) tanpa username atau password di URL.');
 for(const [k,v] of pairs(d.params,'='))url.searchParams.append(tpl(k),tpl(v));
 if(!Number.isInteger(d.timeout)||d.timeout<1||d.timeout>60)throw Error('Timeout harus antara 1 dan 60 detik.');
 const headerEntries=draftHeaders.map(([key,value])=>{
  const name=tpl(key);
  if(!headerNamePattern.test(name))throw Error('Nama header tidak valid: '+name);
  return [name,tpl(value)];
 });
 const body=tpl(d.body);
 if(body.trim().match(/^[{\[]/) && !headerEntries.some(([name])=>name.toLowerCase()==='content-type')){
  try{JSON.parse(body);headerEntries.push(['Content-Type','application/json']);}catch{}
 }
 return {method:d.method,url:url.href,headerEntries,body,timeout:d.timeout,...authFor(d)};
}
async function send(){
 const tab=activeTab();
 if(!tab)return;
 if(tab.controller){tab.controller.abort();tab.controller=null;$('send').textContent='Kirim ↗';return;}
 let draft;
 try{validateBulkEditors();draft=request();}catch(e){show(errMsg(e));return;}
 const current=new AbortController();tab.controller=current;$('send').textContent='Batalkan';show('Mengirim…');tab.result=null;renderResult();
 try{
  const data=await executeRequest(draft,current.signal);
  if(tab.controller===current){
   tab.result=data;
   if(activeTab()===tab){renderResult();show('Respons diterima.');}
  }
 }catch(e){
  if(tab.controller===current&&activeTab()===tab)show(e.name==='AbortError'?'Request dibatalkan.':errMsg(e));
 }finally{
  if(tab.controller===current){
   tab.controller=null;
   if(activeTab()===tab)$('send').textContent='Kirim ↗';
  }
 }
}
$('tabs').onclick=e=>{if(e.target.dataset.pane)switchPane(e.target.dataset.pane);};
$('openAssertions').onclick=()=>{switchPane('assertions');$('assertions').focus();};
$('preScriptExample').onclick=()=>{
 const editor=$('preScript');
 if(!editor.value.trim())editor.value="pm.variables.set('limit', 10);\npm.request.headers.upsert({key: 'X-Client', value: 'CeliOmniAPI'});";
 editor.focus();
};
$('postScriptExample').onclick=()=>{
 const editor=$('postScript');
 if(!editor.value.trim())editor.value="pm.test('Status 200', () => {\n  pm.response.to.have.status(200);\n});";
 editor.focus();
};

$('new').onclick=()=>{
 const active=activeTab()?.request;
 const root=$('collectionScope').value;
 const req=blank();
 if(active&&scopeTrail(workspace.scopes,active.scopeId)[0].id===root)req.scopeId=active.scopeId;
 req.auth={mode:'inherit'};
 openTab(req);switchPane('params');$('name').select();
};
$('save').onclick=()=>{try{
 validateBulkEditors();
 const tab=activeTab();
 const active=tab.request;
 const d=makeSafe(request());const i=workspace.requests.findIndex(x=>x.id===d.id);
 parseAssertions(d.assertions);
 if(i<0&&workspace.requests.length>=200)throw Error('Koleksi maksimal 200 request.');
 const scopes=[...workspace.scopes],requests=[...workspace.requests];
 d.scopeId=draftScope(scopes,$('folder').value,true);
 if(i<0)requests.push(d);else requests[i]=d;
 persist({...workspace,scopes,requests});
 if(active.auth.mode!==d.auth.mode)sessionCredentials.delete(credentialKey({source:active,auth:active.auth,shared:false}));
 tab.request=d;$('name').value=d.name;$('folder').value=scopePath(scopes,d.scopeId);$('del').disabled=false;$('dup').disabled=false;
 refreshFolders();renderTabBar();renderCollection();showVariableStatus();authUI();show('Disimpan lokal. Jangan simpan secret di URL, Body, atau Vars.');
 }catch(e){show(errMsg(e));}};
$('del').onclick=()=>{if(!confirm('Hapus request ini dari koleksi lokal?'))return;try{
 const active=activeTab().request;
 const requests=workspace.requests.filter(x=>x.id!==active.id);
 persist({...workspace,requests});
 for(const mode of ['basic','bearer'])sessionCredentials.delete(credentialKey({source:active,auth:{mode},shared:false}));
 load(requests[0]??blank());show('Request dihapus.');
 }catch(e){show(errMsg(e));}};
$('dup').onclick=()=>{try{
 if(workspace.requests.length>=200)throw Error('Koleksi maksimal 200 request.');
 const active=activeTab().request;
 const copy={...active,id:uid(),name:active.name+' (salinan)'};
 persist({...workspace,requests:[...workspace.requests,copy]});
 load(copy);show('Request diduplikat.');
 }catch(e){show(errMsg(e));}};

$('collectionScope').onchange=()=>{$('folder').value='';refreshFolders();renderEnvironments();authUI();};
$('folder').oninput=()=>{showVariableStatus();authUI();};
$('send').onclick=send;$('url').onkeydown=e=>{if(e.key==='Enter')send();};
function updateURLStatus(){
 renderPathPreview();
 showVariableStatus();
 if(!$('rawRequest').closest('section').hidden)renderRaw();
}
$('url').oninput=()=>{syncQueryFromURL();renderPathFields();updateURLStatus();};
$('env').oninput=showVariableStatus;
$('method').onchange=()=>{$('method').dataset.verb=$('method').value;};
for(const field of ['name','method'])$(field).addEventListener('input',()=>{if(!$('rawRequest').closest('section').hidden)renderRaw();});

$('downloadHTTP').onclick=()=>{try{
 validateBulkEditors();
 const d=request();
 const name=d.name.replace(/[<>:"/\\|?*\x00-\x1F]/g,'-').replace(/[ .]+$/g,'')||'request';
 download(formatHTTP(d),'text/plain',name+'.http');
 show('File .http diekspor.');
 }catch(e){show(errMsg(e));}};
