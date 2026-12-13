'use strict';
const $=id=>document.getElementById(id);
const fields=['name','method','url','body','env','assertions','preScript','postScript','timeout'];
const storedTextFields=[...fields,'params','headers'];
const methods=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'];
const workspaceKey='celi-omniapi.workspace.v2';
const legacyKey='celi-omniapi.collections.v1';
const legacyProfileKey='celi-omniapi.environments.v1';
const token=document.querySelector('meta[name=celi-token]').content;
const uid=()=>crypto.randomUUID();
const blank=(name='Request baru')=>({id:uid(),name,scopeId:localScopeId,auth:{mode:'none'},method:'GET',url:'',params:'',headers:'',body:'',env:'',assertions:'',preScript:'',postScript:'',timeout:15});
const errMsg=e=>e instanceof Error?e.message:String(e);
const rows=s=>s.split(/\r?\n/).filter(x=>x.trim()&&!x.trim().startsWith('#'));
function pairs(s,separator){
 return rows(s).map(line=>{const i=line.indexOf(separator);if(i<1||!line.slice(0,i).trim())throw Error('Periksa format baris: gunakan pemisah '+separator+'.');return [line.slice(0,i).trim(),line.slice(i+1).trim()];});
}
const secretKey=k=>/(^|[-_. ])(api[-_ ]?key|key|token|secret|passwd|password|cookie|session|signature|credential)([-_. ]|$)|authorization/i.test(k);
function makeSafe(d){
 const refused=headerPairs(d).some(([k])=>secretKey(k))||[d.params,d.env].some(s=>pairs(s,'=').some(([k])=>secretKey(k)))||
  [d.queryRows,d.headerRows].some(entries=>entries?.some(row=>secretKey(row.key)));
 const {query:q}=splitRequestURL(d.url);
 if(refused||[...new URLSearchParams(q).keys()].some(secretKey)||/^https?:\/\/[^/?#]*@/i.test(d.url))throw Error('Jangan simpan kredensial di koleksi. Gunakan tab Auth untuk Bearer atau Basic.');
 return d;
}
function normalize(x){
 if(!x||typeof x!=='object'||!methods.includes(x.method)||typeof x.name!=='string'||typeof x.url!=='string')throw Error('Format request tidak didukung.');
 const d=blank();
 for(const f of storedTextFields) if(f!=='timeout'&&typeof x[f]==='string')d[f]=x[f];
 for(const f of ['preScript','postScript'])d[f]=d[f].slice(0,24000);
 for(const f of ['queryRows','headerRows'])if(Array.isArray(x[f]))d[f]=normalizeFields(x[f]);
 if(x.pathValues)d.pathValues=normalizePathValues(x.pathValues);
 d.scopeId=typeof x.scopeId==='string'?x.scopeId:localScopeId;
 d.auth=normalizeAuth(x.auth);
 const t=Number(x.timeout??15);d.timeout=Number.isInteger(t)&&t>=1&&t<=60?t:15;
 parseAssertions(d.assertions);
 return makeSafe(d);
}
let workspace=loadWorkspace();

const globalsKey='celi-omniapi.globals.v1';
let globalFields=[];
try{
 globalFields=validateGlobalFields(JSON.parse(localStorage.getItem(globalsKey)||'[]'));
}catch{}

function validateGlobalFields(entries){
 const variables=normalizeFields(entries).filter(row=>row.key||row.value||row.description);
 const names=new Set();
 for(const row of variables){
  row.key=row.key.trim();
  if(!variableNamePattern.test(row.key))throw Error('Nama global variable tidak valid: '+row.key);
  if(secretKey(row.key))throw Error('Isi kredensial melalui tab Auth.');
  if(names.has(row.key))throw Error('Nama global variable sudah ada: '+row.key);
  names.add(row.key);
 }
 return variables;
}

function saveGlobalFields(entries){
 const next=validateGlobalFields(entries);
 localStorage.setItem(globalsKey,JSON.stringify(next));
 globalFields=next;
}

function activeGlobals(){
 return globalFields.filter(row=>row.enabled).map(row=>[row.key,row.value]);
}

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
