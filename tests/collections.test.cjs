const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Blob } = require('node:buffer');
const { randomUUID } = require('node:crypto');

// Exercise the app's handlers with dummy file inputs, browser storage and transport.
class Element {
 constructor(value = '') {
  this.value = value;
  this.children = [];
  this.dataset = {};
  this.classList = {toggle() {}};
 }
 append(...nodes) { this.children.push(...nodes); }
 replaceChildren(...nodes) { this.children = nodes; }
 querySelectorAll() { return []; }
 querySelector() { return new Element(); }
 addEventListener() {}
 setAttribute() {}
 select() {}
 focus() {}
 showModal() { this.open = true; }
 close() { this.open = false; }
 click() { return this.onclick?.(); }
}

async function run() {
 const projectDir = path.resolve(__dirname, '..');
 const schema = 'https://schema.postman.com/json/collection/v2.1.0/collection.json';
 const endpoint = 'http://127.0.0.1:4444';
 const workspaceKey = 'celi-omniapi.workspace.v2';
 const saved = new Map([
  ['celi-omniapi.collections.v1',JSON.stringify([
   {id:'legacy',name:'Request lama',url:endpoint,method:'GET',folder:'Legacy / Users'}
  ])],
  ['celi-omniapi.environments.v1',JSON.stringify({
   active:'legacy-env',items:[{id:'legacy-env',name:'Profil lama',vars:'host='+endpoint}]
  })]
 ]);
 const elements = new Map();
 const sent = [];
 let exported;
 const el = id => {
  if (!elements.has(id)) elements.set(id,new Element());
  return elements.get(id);
 };
 class TestURL extends URL {
  static createObjectURL(blob) { exported = blob;return 'blob:fixture'; }
  static revokeObjectURL() {}
 }
 class Option extends Element {
  constructor(text,value) { super(value);this.textContent = text; }
 }
 const sandbox = vm.createContext({
  URL:TestURL,URLSearchParams,Blob,Option,AbortController,console,
  crypto:{randomUUID},confirm:()=>true,setTimeout:fn=>fn(),
  document:{
   getElementById:el,documentElement:new Element(),
   querySelector:()=>({content:'dummy-csrf-token'}),
   querySelectorAll:()=>[],createElement:()=>new Element()
  },
  localStorage:{getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)},
  fetch:async (url,options) => {
   assert.equal(url,'/api/request');
   sent.push(JSON.parse(options.body));
   return {ok:true,json:async()=>({status:'200 OK',duration:1,headers:{},body:'{}',bytes:2})};
  }
 });
 const appDir = path.join(projectDir,'app');
 const layout = fs.readFileSync(path.join(appDir,'layout.html'),'utf8');
 const evaluate = js => vm.runInContext(js,sandbox);
 const state = () => JSON.parse(saved.get(workspaceKey));
 const file = (name,raw,relativePath='')=>({name,size:raw.length,webkitRelativePath:relativePath,text:async()=>raw});
 const importJSON = async (name,data) => {
  el('pick').files=[file(name,JSON.stringify(data))];
  await el('pick').onchange();
  assert.equal(el('importDialog').open,true);
  el('applyImport').click();
  assert.equal(el('importDialog').open,false);
 };
 for (const [,asset] of layout.matchAll(/<script defer src="\/assets\/([^"]+)"><\/script>/g)) {
  vm.runInContext(fs.readFileSync(path.join(appDir,asset),'utf8'),sandbox,{filename:asset});
 }
 assert.equal(el('name').value,'Request lama');
 assert.equal(el('folder').value,'Legacy / Users');
 assert.equal(el('environment').value,'legacy-env');

 const postmanRequest = (name,auth) => ({name,request:{method:'GET',url:'{{host}}/items?flag={{flag}}',...(auth?{auth}:{})}});
 const collection = name => ({
  info:{name,schema},
  variable:[{key:'host',value:endpoint},{key:'flag',value:'koleksi'},{key:'loginValue',value:'dummy-imported-secret'}],
  auth:{type:'bearer',bearer:[{key:'token',value:'{{loginValue}}'}]},
  item:[
   {name:'Users',item:[postmanRequest('Inherited bearer')]},
   {name:'Public',auth:{type:'noauth'},item:[postmanRequest('Public check')]},
   {name:'Accounts',auth:{type:'basic',basic:[{key:'password',value:'discard-this-password'}]},item:[
    postmanRequest('Inherited basic'),postmanRequest('Sibling basic'),postmanRequest('Explicit none',{type:'noauth'})
   ]},
   {name:'Scripted',event:[{listen:'prerequest',script:{exec:['unused']}}],request:{method:'GET',url:endpoint}}
  ]
 });
 await importJSON('first.json',{collection:collection('A')});
 assert.match(el('notice').textContent,/5 request diimpor.*Dilewati 1/);
 assert.match(el('authSource').textContent,/Bearer Token.*koleksi A/);
 assert.equal(el('name').value,'Inherited bearer');
 await el('send').onclick();
 assert.match(el('notice').textContent,/Isi Bearer token/);
 assert.equal(sent.length,0);
 el('secret').value='dummy-session-bearer';
 el('secret').oninput();
 await el('send').onclick();
 assert.equal(sent.at(-1).authMode,'bearer');
 assert.equal(sent.at(-1).secret,'dummy-session-bearer');
 assert.match(sent.at(-1).url,/flag=koleksi/);

 const loadNamed = name => evaluate('load(workspace.requests.find(item=>item.name==='+JSON.stringify(name)+'))');
 loadNamed('Public check');
 await el('send').onclick();
 assert.match(el('authSource').textContent,/No Auth.*folder Public/);
 assert.equal(sent.at(-1).authMode,'none');
 assert.equal(sent.at(-1).secret,'');
 loadNamed('Inherited basic');
 assert.match(el('authSource').textContent,/Basic Auth.*folder Accounts/);
 const before = sent.length;
 await el('send').onclick();
 assert.match(el('notice').textContent,/Isi username Basic Auth/);
 assert.equal(sent.length,before);
 el('manageScope').click();
 el('scopeUser').value='fixture-user';
 el('scopeSecret').value='dummy-session-basic';
 el('saveScope').click();
 await el('send').onclick();
 assert.equal(sent.at(-1).authMode,'basic');
 assert.equal(sent.at(-1).authUser,'fixture-user');
 assert.equal(sent.at(-1).secret,'dummy-session-basic');
 loadNamed('Sibling basic');
 await el('send').onclick();
 assert.equal(sent.at(-1).secret,'dummy-session-basic');
 loadNamed('Explicit none');
 await el('send').onclick();
 assert.equal(sent.at(-1).authMode,'none');

 await importJSON('second.json',collection('B'));
 const importedRoots=state().scopes.filter(scope=>['A','B'].includes(scope.name)).map(scope=>scope.id);
 const users=state().scopes.filter(scope=>scope.name==='Users'&&importedRoots.includes(scope.parentId));
 assert.equal(users.length,2);
 assert.notEqual(users[0].parentId,users[1].parentId);
 const attempts=sent.length;
 await el('send').onclick();
 assert.equal(sent.length,attempts);
 assert.match(el('notice').textContent,/Isi Bearer token untuk B/);

 await importJSON('testing.postman_environment.json',{
  name:'Testing',_postman_variable_scope:'environment',
  values:[
   {key:'flag',value:'environment'},{key:'loginValue',value:'discard-env-auth-value'},
   {key:'sensitiveValue',type:'secret',value:'discard-env-declared-secret'},
   {key:'disabled',enabled:false,value:'ignored'}
  ]
 });
 const profile=state().profiles.items.find(x=>x.name==='Testing');
 assert.equal(profile.vars,'flag=environment');
 el('environment').value=profile.id;
 el('environment').onchange();
 loadNamed('Public check');
 assert.match(evaluate('buildRequest(request()).url'),/flag=environment/);
 el('manageScope').click();
 el('scopeVars').value='flag=folder';
 el('saveScope').click();
 assert.match(evaluate('buildRequest(request()).url'),/flag=folder/);
 el('env').value='flag=request';
 assert.match(evaluate('buildRequest(request()).url'),/flag=request/);

 el('pickFolder').files=[
  file('bruno.json','{"name":"Bruno dummy"}','Bruno/bruno.json'),
  file('collection.bru','auth { mode: bearer }\nauth:bearer { token: {{loginValue}} }\nvars:pre-request { flag: root }','Bruno/collection.bru'),
  file('folder.bru','meta { name: Public API }\nauth { mode: none }\nvars:pre-request { flag: folder }','Bruno/Public/folder.bru'),
  file('list.bru','get {\n  url: '+endpoint+'/items?page=2&keep=yes&omit=1\n  auth: inherit\n}\nparams:query {\n  page: 2\n  page: 2\n  ~omit: 1\n}\n','Bruno/Public/list.bru'),
  file('Local.bru','vars {\n  color: blue\n  hiddenValue: discard-bru-declared-secret\n}\nvars:secret [\n  hiddenValue\n]\n','Bruno/environments/Local.bru')
 ];
 await el('pickFolder').onchange();
 assert.equal(el('importDialog').open,true);
 el('applyImport').click();
 assert.equal(el('folder').value,'Public API');
 assert.match(el('authSource').textContent,/No Auth.*Public API/);
 await el('send').onclick();
 assert.equal(new URL(sent.at(-1).url).searchParams.getAll('page').join(','),'2,2');
 assert.equal(new URL(sent.at(-1).url).searchParams.has('omit'),false);
 assert.equal(new URL(sent.at(-1).url).searchParams.get('keep'),'yes');
 const localBru = state().profiles.items.find(x=>x.name==='Local');
 assert.equal(localBru.vars,'color=blue');
 assert.equal(state().scopes.find(x=>x.id===localBru.collectionId).name,'Bruno dummy');

 el('export').click();
 const backup = await exported.text();
 const storage = saved.get(workspaceKey);
 for (const secret of ['dummy-session-bearer','dummy-session-basic','dummy-imported-secret','discard-this-password',
  'discard-env-auth-value','discard-env-declared-secret','discard-bru-declared-secret','fixture-user']) {
  assert.equal(storage.includes(secret),false);
  assert.equal(backup.includes(secret),false);
 }
 const oldUserIds = state().scopes.filter(x=>x.name==='Users').map(x=>x.id);
 await importJSON('backup.json',JSON.parse(backup));
 const newUserIds=state().scopes.filter(x=>x.name==='Users').map(x=>x.id);
 assert.equal(newUserIds.length,oldUserIds.length*2);
 assert.equal(new Set(newUserIds).size,newUserIds.length);
 assert.match(el('notice').textContent,/request diimpor/);
 console.log('LULUS impor koleksi/folder, precedence, auth warisan Basic/Bearer, No Auth, migrasi, ekspor tanpa kredensial, dan query berulang.');
}

module.exports = run;
if (require.main === module) run().catch(error=>{ console.error(error);process.exitCode=1; });
