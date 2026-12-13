'use strict';

const localScopeId = 'local';

function newScope(name, parentId = null) {
 return {id:uid(), name, parentId, vars:'', auth:{mode:parentId ? 'inherit' : 'none'}};
}

function scopeTrail(scopes, id) {
 const trail = [];
 const seen = new Set();
 while (id !== null) {
  if (seen.has(id) || trail.length > 20) throw Error('Hierarki koleksi tidak valid atau terlalu dalam.');
  const scope = scopes.find(item => item.id === id);
  if (!scope) throw Error('Koleksi atau folder tidak ditemukan.');
  seen.add(id);
  trail.unshift(scope);
  id = scope.parentId;
 }
 return trail;
}

function scopePath(scopes, id) {
 return scopeTrail(scopes, id).slice(1).map(scope => scope.name).join(' / ');
}

function folderScope(scopes, root, folder, create = false) {
 let id = root;
 for (const name of folderPath(folder).split(' / ').filter(Boolean)) {
  let child = scopes.find(item => item.parentId === id && item.name === name);
  if (!child) {
   if (!create) return id;
   child = newScope(name, id);
   scopes.push(child);
  }
  id = child.id;
 }
 return id;
}

function normalizeWorkspace(data, newIds = false) {
 if (!Array.isArray(data?.scopes) || !Array.isArray(data.requests) || data.requests.length > 200) {
  throw Error('Format koleksi CeliOmniAPI tidak valid.');
 }
 const ids = new Map();
 const scopes = data.scopes.map(source => {
  if (typeof source?.id !== 'string' || !source.id || ids.has(source.id) || typeof source.name !== 'string' ||
      !source.name.trim() || (source.parentId !== null && typeof source.parentId !== 'string')) {
   throw Error('Identitas koleksi atau folder tidak valid.');
  }
  const id = newIds ? uid() : source.id;
  ids.set(source.id, id);
  const vars = typeof source.vars === 'string' ? source.vars : '';
  readProfileVars(vars);
  return {id,name:source.name,parentId:source.parentId,vars,auth:normalizeAuth(source.auth, source.parentId ? 'inherit' : 'none')};
 });
 for (const scope of scopes) {
  if (scope.parentId === null) continue;
  if (!ids.has(scope.parentId)) throw Error('Folder memiliki induk yang tidak dikenal.');
  scope.parentId = ids.get(scope.parentId);
 }
 for (const scope of scopes) scopeTrail(scopes, scope.id);
 const requestIds = new Set();
 const requests = data.requests.map(source => {
  if (!ids.has(source?.scopeId)) throw Error('Request memiliki folder yang tidak dikenal.');
  const request = normalize(source);
  if (!newIds && typeof source.id === 'string' && source.id && !requestIds.has(source.id)) request.id = source.id;
  requestIds.add(request.id);
  request.scopeId = ids.get(source.scopeId);
  return request;
 });
 return {scopes, requests};
}

function restoreLegacy(requests, rootId = localScopeId, rootName = 'Request lokal') {
 if (!Array.isArray(requests)) throw Error('Koleksi JSON tidak valid.');
 const root = {...newScope(rootName),id:rootId};
 const scopes = [root];
 const migrated = [];
 for (const source of requests.slice(0, 200)) {
  try {
   const request = normalize(source);
   request.scopeId = folderScope(scopes, root.id, typeof source.folder === 'string' ? source.folder : '', true);
   if (rootId === localScopeId && typeof source.id === 'string' && !migrated.some(item => item.id === source.id)) request.id = source.id;
   migrated.push(request);
  } catch (e) {
   if (rootId !== localScopeId) throw e;
   console.warn('Satu request lama tidak bisa dibaca.');
  }
 }
 return {scopes, requests:migrated};
}

function splitBruQuery(url, pairs) {
 const hashIndex = url.indexOf('#');
 const fragment = hashIndex < 0 ? '' : url.slice(hashIndex);
 const address = hashIndex < 0 ? url : url.slice(0, hashIndex);
 const queryIndex = address.indexOf('?');
 if (queryIndex < 0) return url;
 const mirrored = new Map();
 for (const [name,value] of pairs) {
  const key = JSON.stringify([name.replace(/^~/, ''), value]);
  mirrored.set(key, (mirrored.get(key) || 0) + 1);
 }
 const rest = address.slice(queryIndex + 1).split('&').filter(part => {
  const key = JSON.stringify(new URLSearchParams(part).entries().next().value);
  const remaining = mirrored.get(key) || 0;
  if (!remaining) return true;
  mirrored.set(key, remaining - 1);
  return false;
 });
 return address.slice(0, queryIndex) + (rest.length ? '?' + rest.join('&') : '') + fragment;
}

const authModes = ['inherit','none','basic','bearer','unsupported'];

function normalizeAuth(source, fallback = 'none') {
 if (!source) return {mode:fallback};
 const mode = authModes.includes(source.mode) ? source.mode : 'unsupported';
 if (mode !== 'basic' && mode !== 'bearer') return {mode};
 const refs = ['userRef','secretRef'].flatMap(key =>
  typeof source[key] === 'string' && /^[\w.-]+$/.test(source[key]) ? [[key,source[key]]] : []);
 return {mode,...Object.fromEntries(refs)};
}

function makeImportedAuth(type, user, secret, fallback) {
 const ref = value => typeof value === 'string' ? /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(value)?.[1] : undefined;
 const mode = type === 'noauth' ? 'none' : (type || fallback);
 return normalizeAuth({mode,userRef:ref(user),secretRef:ref(secret)}, fallback);
}

function resolveAuth(request, scopes) {
 if (request.auth.mode !== 'inherit') return {auth:request.auth,source:request,shared:false};
 const scope = scopeTrail(scopes,request.scopeId).findLast(item => item.auth.mode !== 'inherit');
 return scope ? {auth:scope.auth,source:scope,shared:true} : {auth:{mode:'none'},source:request,shared:false};
}

function authVariableNames(items) {
 return new Set(items.flatMap(item => [item.auth.userRef,item.auth.secretRef].filter(Boolean)));
}

function collectVariables(scopes, scopeId, environment, requestVars, globals=[]) {
 const [root,...folders] = scopeTrail(scopes,scopeId);
 const values = new Map();
 const add = (entries,source) => {
  for (const [name,value] of entries) values.set(name,{value,source});
 };
 add(globals,'global');
 add(readProfileVars(root.vars),'koleksi '+root.name);
 if (environment) add(readProfileVars(environment.vars),'environment '+environment.name);
 for (const folder of folders) add(readProfileVars(folder.vars),'folder '+folder.name);
 add(pairs(requestVars,'='),'request');
 return values;
}

function importedVars(entries, blocked = new Set()) {
 const vars = new Map();
 let skipped = 0;
 for (const item of entries) {
  if (item?.disabled === true || item?.enabled === false) continue;
  const name = item?.key ?? item?.name;
  const value = item?.value ?? '';
  if (typeof name !== 'string' || !/^[\w.-]+$/.test(name) || secretKey(name) || blocked.has(name) ||
      item.secret === true || String(item.type).toLowerCase() === 'secret' || !['string','number','boolean'].includes(typeof value) ||
      /[\r\n]/.test(String(value))) {
   skipped++;
   continue;
  }
  vars.set(name, String(value));
 }
 return {vars:[...vars].map(([name,value]) => name+'='+value).join('\n'), skipped};
}

function parsePostman(input) {
 const root = input?.collection?.info ? input.collection : input;
 if (!/^https:\/\/schema\.(?:getpostman|postman)\.com\/json\/collection\/v2\.1(?:\.0)?\/collection\.json$/.test(root?.info?.schema ?? '') ||
     !Array.isArray(root.item)) {
  throw Error('Pilih koleksi Postman Collection v2.1 JSON atau cadangan CeliOmniAPI.');
 }
 const scopes = [], requests = [], issues = [], pendingVars = [];
 const blocked = new Set();
 const hasScripts = entry => Array.isArray(entry?.event) &&
  entry.event.some(event => !event?.disabled && ['prerequest','test'].includes(event?.listen));
 const auth = (value,fallback) => {
  if (value == null) return {mode:fallback};
  for (const [,name] of JSON.stringify(value).matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) blocked.add(name);
  const type = value.type || 'unsupported';
  const parameters = Array.isArray(value[type]) ? Object.fromEntries(value[type].filter(x => typeof x?.key === 'string').map(x => [x.key,x.value])) : value[type];
  return makeImportedAuth(type,parameters?.username,type === 'basic' ? parameters?.password : parameters?.token,fallback);
 };
 const collection = newScope(String(root.info.name || 'Koleksi Postman').slice(0,200));
 collection.auth = auth(root.auth,'none');
 scopes.push(collection);
 pendingVars.push([collection,root.variable]);
 let leaves = 0;
 function walk(items, scope, labels, scripted) {
  if (labels.length > 20) throw Error('Folder Postman terlalu dalam (maksimal 20 tingkat).');
  for (const item of items) {
   const name = String(item?.name || 'Request baru').slice(0,200);
   const path = [...labels,name];
   const containsScript = scripted || hasScripts(item);
   if (Array.isArray(item?.item)) {
    const folder = newScope(name,scope.id);
    folder.auth = auth(item.auth,'inherit');
    scopes.push(folder);
    pendingVars.push([folder,item.variable]);
    walk(item.item,folder,path,containsScript);
    continue;
   }
   if (++leaves > 200) throw Error('Maksimal 200 request per file.');
   let raw = item?.request;
   if (typeof raw === 'string') raw = {method:'GET',url:raw};
   try {
    if (containsScript) throw Error('skrip aktif');
    const method = typeof raw?.method === 'string' ? raw.method.toUpperCase() : '';
    if (!methods.includes(method)) throw Error('metode/format');
    const d = blank(name);
    d.scopeId = scope.id;
    d.method = method;
    d.auth = auth(raw.auth,'inherit');
    if (resolveAuth(d,scopes).auth.mode === 'unsupported') throw Error('mode auth belum didukung');
    const url = typeof raw.url === 'string' ? raw.url : raw.url?.raw;
    if (typeof url !== 'string' || !url.trim() || raw.url?.query?.some?.(q => q?.disabled) || raw.url?.variable?.length) {
     throw Error('URL/parameter nonaktif atau path variable belum didukung');
    }
    d.url = url;
    if (raw.body && !raw.body.disabled && raw.body.mode) {
     if (raw.body.mode !== 'raw') throw Error('mode body belum didukung');
     d.body = String(raw.body.raw ?? '');
    }
    if (raw.header !== undefined && !Array.isArray(raw.header)) throw Error('format header');
    d.headers = (raw.header ?? []).filter(h => !h?.disabled).map(h => {
     if (!h || typeof h.key !== 'string' || typeof h.value !== 'string' || /[\r\n:]/.test(h.key) || /[\r\n]/.test(h.value)) {
      throw Error('format header');
     }
     return h.key+': '+h.value;
    }).join('\n');
    requests.push(normalize(d));
   } catch (e) {
    issues.push(path.join(' / ')+' — '+errMsg(e));
   }
  }
 }
 walk(root.item,collection,[],hasScripts(root));
 for (const [scope,entries] of pendingVars) if (Array.isArray(entries)) {
  const values = importedVars(entries,blocked);
  scope.vars = values.vars;
  if (values.skipped) issues.push(scope.name+' — '+values.skipped+' variabel rahasia atau tidak didukung dilewati');
 }
 return {scopes,requests,issues,profiles:[],skipped:leaves-requests.length};
}

function parsePostmanEnvironment(input, blocked) {
 if (input?._postman_variable_scope !== 'environment' || typeof input.name !== 'string' ||
     !input.name.trim() || !Array.isArray(input.values)) {
  throw Error('Pilih file environment yang diekspor dari Postman.');
 }
 const {vars,skipped} = importedVars(input.values,blocked);
 return {profile:{id:uid(),name:input.name.trim(),vars},skipped};
}

function bruBlocks(raw) {
 const source = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
 const pattern = /^([a-z][\w:-]*)[ \t]*\{(?:[ \t]*\n([\s\S]*?)^\}[ \t]*$|([^\r\n]*)\}[ \t]*$)/gm;
 const blocks = new Map();
 let position = 0;
 for (const match of source.matchAll(pattern)) {
  if (source.slice(position,match.index).trim() || blocks.has(match[1])) throw Error('Ada blok .bru yang tidak didukung atau berulang.');
  blocks.set(match[1],match[2] ?? match[3]);
  position = match.index+match[0].length;
 }
 if (source.slice(position).trim()) throw Error('Ada konten .bru yang tidak didukung.');
 return blocks;
}

function bruAuth(blocks, type, fallback) {
 const basic = Object.fromEntries(pairs(blocks.get('auth:basic') || '',':'));
 const bearer = Object.fromEntries(pairs(blocks.get('auth:bearer') || '',':'));
 const mode = type || Object.fromEntries(pairs(blocks.get('auth') || '',':')).mode || fallback;
 return makeImportedAuth(mode,basic.username,mode === 'basic' ? basic.password : bearer.token,fallback);
}

function bruVars(blocks) {
 return pairs(blocks.get('vars:pre-request') || blocks.get('vars') || '',':')
  .filter(([name]) => !name.startsWith('~')).map(([key,value]) => ({key,value}));
}

function parseBru(raw, filename, scopeId = localScopeId, defaultAuth = 'none', blocked = new Set()) {
 const blocks = bruBlocks(raw);
 const method = [...blocks.keys()].filter(kind => methods.includes(kind.toUpperCase()));
 if (method.length !== 1) throw Error('File .bru harus memiliki satu request HTTP yang didukung.');
 const definition = Object.fromEntries(pairs(blocks.get(method[0]),':'));
 const meta = Object.fromEntries(pairs(blocks.get('meta') || '',':'));
 if (meta.type && meta.type !== 'http') throw Error('Hanya request HTTP .bru yang didukung.');
 if (!definition.url || Object.keys(definition).some(key => !['url','body','auth'].includes(key)) ||
     (definition.body && !['none','json','text'].includes(definition.body))) {
  throw Error('Pengaturan URL atau body .bru belum didukung.');
 }
 const allowed = [method[0],'meta','headers','params:query','body:json','body:text','auth','auth:basic','auth:bearer','vars:pre-request','docs'];
 for (const kind of blocks.keys()) {
  if (!allowed.includes(kind)) throw Error('Blok .bru belum didukung: '+kind+'.');
 }
 const draft = blank(meta.name || filename.replace(/\.bru$/i,''));
 draft.scopeId = scopeId;
 draft.auth = bruAuth(blocks,definition.auth,defaultAuth);
 if (draft.auth.mode === 'unsupported') throw Error('Mode auth .bru belum didukung.');
 if (scopeId === localScopeId && draft.auth.mode === 'inherit') throw Error('Impor folder induk .bru agar auth warisan dapat dibaca.');
 draft.method = method[0].toUpperCase();
 const query = pairs(blocks.get('params:query') || '',':');
 draft.url = query.length ? splitBruQuery(definition.url,query) : definition.url;
 draft.params = query.filter(([name]) => !name.startsWith('~')).map(([name,value]) => name+'='+value).join('\n');
 draft.headers = pairs(blocks.get('headers') || '',':').filter(([name]) => !name.startsWith('~')).map(([name,value]) => name+': '+value).join('\n');
 const body = (blocks.get('body:json') || blocks.get('body:text') || '').trimEnd();
 if (body) {
  const lines = body.split('\n');
  const indent = Math.min(...lines.filter(line => line.trim()).map(line => line.match(/^\s*/)[0].length));
  draft.body = lines.map(line => line.slice(indent)).join('\n');
 }
 const vars = importedVars(bruVars(blocks),new Set([...blocked,...authVariableNames([draft])]));
 draft.env = vars.vars;
 return {...normalize(draft),skippedVars:vars.skipped};
}

function parseBruScope(raw, scope) {
 const blocks = bruBlocks(raw);
 const allowed = ['meta','auth','auth:basic','auth:bearer','vars:pre-request','docs'];
 const extra = [...blocks.keys()].find(kind => !allowed.includes(kind));
 if (extra) throw Error('Metadata folder/koleksi memakai blok yang belum didukung: '+extra+'.');
 scope.auth = bruAuth(blocks,undefined,scope.parentId ? 'inherit' : 'none');
 const meta = Object.fromEntries(pairs(blocks.get('meta') || '',':'));
 if (meta.name) scope.name = meta.name;
 return bruVars(blocks);
}

function parseBruEnvironment(raw, name, blocked) {
 const secrets = new Set(blocked);
 const stripped = raw.replace(/^\uFEFF/, '').replace(/\r\n/g,'\n').replace(/^vars:secret\s*\[([^\]]*)\][ \t]*$/gm, (_match, list) => {
  for (const key of list.split(/[\s,]+/)) if (key) secrets.add(key);
  return '';
 });
 const blocks = bruBlocks(stripped);
 if ([...blocks.keys()].some(kind => kind !== 'vars')) throw Error('Format environment .bru belum didukung.');
 const vars = importedVars(bruVars(blocks),secrets);
 return {profile:{id:uid(),name,vars:vars.vars},skipped:vars.skipped};
}

function parseCollectionFolder(files) {
 if (!files.length || !files[0].path[0] || files.some(file =>
  file.path.length < 2 || file.path[0] !== files[0].path[0] || file.path.some(part=>!part||part==='.'||part==='..'))) {
  throw Error('Path folder koleksi tidak valid.');
 }
 const root = newScope(files[0].path[0]);
 const scopes = [root], requests = [], profiles = [], issues = [];
 const scopesByLocation = new Map([[JSON.stringify([files[0].path[0]]),root]]);
 const blockedScopes = new Set();
 const pendingVars = [];
 const ensureScope = parts => {
  const key = JSON.stringify(parts);
  if (!scopesByLocation.has(key)) {
   const scope = newScope(parts.at(-1),ensureScope(parts.slice(0,-1)).id);
   scopesByLocation.set(key,scope);
   scopes.push(scope);
  }
  return scopesByLocation.get(key);
 };
 const sourcePath = file => file.path.join('/');
 const isEnvironment = file => file.path[1]?.toLowerCase() === 'environments' && file.path.length > 2;
 let rootName;
 for (const file of files) {
  const name = file.path.at(-1).toLowerCase();
  if (name === 'bruno.json' && file.path.length > 2) throw Error('Pilih satu folder koleksi Bruno per impor.');
  if (name === 'bruno.json') {
   const metadata = JSON.parse(file.raw);
   if (typeof metadata?.name === 'string' && metadata.name.trim()) rootName = metadata.name.trim();
  }
  if (!['collection.bru','folder.bru'].includes(name) || isEnvironment(file)) continue;
  const scope = ensureScope(file.path.slice(0,-1));
  try {
   const entries = parseBruScope(file.raw,scope);
   pendingVars.push([scope,entries]);
  } catch (e) {
   blockedScopes.add(scope.id);
   scope.auth = {mode:'unsupported'};
   issues.push(sourcePath(file)+' — '+errMsg(e));
  }
 }
 if (rootName) root.name = rootName;
 let skipped = 0;
 for (const file of files) {
  const filename = file.path.at(-1);
  if (isEnvironment(file) || /^(collection|folder)\.bru$|^bruno\.json$/i.test(filename)) continue;
  try {
   const scope = ensureScope(file.path.slice(0,-1));
   const trail = scopeTrail(scopes,scope.id);
   if (trail.some(item => blockedScopes.has(item.id))) throw Error('metadata folder/koleksi belum didukung');
   const parsed = /\.bru$/i.test(filename) ?
    [parseBru(file.raw,filename,scope.id,'inherit',authVariableNames(scopes))] :
    parseHTTP(file.raw,filename).map(d => ({...d,scopeId:scope.id,auth:{mode:'inherit'}}));
   for (const draft of parsed) {
    if (resolveAuth(draft,scopes).auth.mode === 'unsupported') throw Error('mode auth warisan belum didukung');
   }
   requests.push(...parsed);
   if (parsed.some(d => d.skippedVars)) issues.push(sourcePath(file)+' — variabel rahasia atau tidak didukung dilewati');
  } catch (e) {
   skipped++;
   issues.push(sourcePath(file)+' — '+errMsg(e));
  }
  if (requests.length > 200) throw Error('Koleksi maksimal 200 request.');
 }
 const blocked = authVariableNames([...scopes,...requests]);
 for (const draft of requests) {
  const vars = importedVars(pairs(draft.env,'=').map(([key,value])=>({key,value})),blocked);
  draft.env = vars.vars;
  delete draft.skippedVars;
 }
 for (const [scope,entries] of pendingVars) {
  const vars = importedVars(entries,blocked);
  scope.vars = vars.vars;
  if (vars.skipped) issues.push(scope.name+' — '+vars.skipped+' variabel rahasia atau tidak didukung dilewati');
 }
 for (const file of files.filter(isEnvironment)) {
  try {
   const value = parseBruEnvironment(file.raw,file.path.at(-1).replace(/\.bru$/i,''),blocked);
   profiles.push({...value.profile,collectionId:root.id});
   if (value.skipped) issues.push(sourcePath(file)+' — '+value.skipped+' variabel rahasia atau tidak didukung dilewati');
  } catch (e) {issues.push(sourcePath(file)+' — '+errMsg(e));}
 }
 return {scopes,requests,profiles,issues,skipped};
}
