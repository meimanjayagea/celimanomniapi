'use strict';

const fieldLimit = 200;
const variableNamePattern = /^[\w.-]+$/;
const headerNamePattern = /^[!#$%&'*+.^_`|~\w-]+$/;
const templatePart = /(\{\{\s*[\w.-]+\s*\}\})/;

function emptyField() {
 return {key:'',value:'',description:'',enabled:true};
}

function formatBulkFields(entries,headers) {
 return entries.filter(row=>row.key).map(({key,value,enabled})=>{
  // Escape separators in query names so a round trip retains the original key.
  const name=headers?key:key.replace(/[\\:=]|^\/(?=\/)/g,'\\$&');
  return (enabled?'':'//')+name+': '+value;
 }).join('\n');
}

function parseBulkFields(text,headers) {
 const pattern=headers?/^([^:]+):(.*)$/:/^((?:\\[\\:/=]|\\(?![\\:/=])|[^\\:=])+?)[:=](.*)$/;
 const entries=[];
 for(const [index,source] of text.split(/\r\n?|\n/).entries()){
  const line=source.trimStart();
  if(!line)continue;
  const enabled=!line.startsWith('//');
  const match=pattern.exec(enabled?line:line.slice(2));
  const rawKey=match?.[1].trim()??'';
  const key=headers?rawKey:rawKey.replace(/\\([\\:/=])/g,'$1');
  if(!key){
   throw Error('Baris '+(index+1)+' harus memakai format '+(headers?'Header: value.':'key: value atau key=value.'));
  }
  if(headers&&!headerNamePattern.test(key.replace(/\{\{\s*[\w.-]+\s*\}\}/g,'x'))){
   throw Error('Nama header tidak valid di baris '+(index+1)+'.');
  }
  entries.push({...emptyField(),key,value:match[2].replace(/^ /,''),enabled});
 }
 return entries;
}

function mergeFieldDetails(entries,previous,ignoreCase=false) {
 const available=[...previous];
 const name=key=>ignoreCase?key.toLowerCase():key;
 function take(row,match){
  const index=available.findIndex(old=>name(old.key)===name(row.key)&&match(old));
  return index<0?undefined:available.splice(index,1)[0];
 }
 const exact=entries.map(row=>take(row,old=>old.value===row.value&&old.enabled===row.enabled));
 return entries.map((row,index)=>{
  const old=exact[index]??take(row,entry=>entry.value===row.value)??take(row,()=>true);
  return old?{...old,...row,description:old.description}:row;
 });
}

function normalizeFields(source) {
 if(!Array.isArray(source))return [];
 return source.map(row=>({
  key:typeof row?.key==='string'?row.key.replace(/[\r\n]/g,'').slice(0,512):'',
  value:typeof row?.value==='string'?row.value.replace(/[\r\n]/g,'').slice(0,16000):'',
  description:typeof row?.description==='string'?row.description.replace(/[\r\n]/g,'').slice(0,1000):'',
  enabled:row?.enabled!==false
 })).filter(row=>row.key||row.value||row.description);
}

function splitRequestURL(url) {
 const hash=url.indexOf('#');
 const fragment=hash<0?'':url.slice(hash);
 const address=hash<0?url:url.slice(0,hash);
 const query=address.indexOf('?');
 return {base:query<0?address:address.slice(0,query),query:query<0?'':address.slice(query+1),fragment};
}

function queryFields(url) {
 return splitRequestURL(url).query.split('&').filter(Boolean).map(raw=>{
  const [[key,value]=['','']]=new URLSearchParams(raw);
  return {...emptyField(),key,value,raw,rawKey:key,rawValue:value};
 });
}

function encodeURLField(value) {
 return value.split(templatePart).map((part,index)=>index%2?part.replace(/\s/g,''):encodeURIComponent(part)).join('');
}

function withQueryFields(url,entries) {
 const {base,fragment}=splitRequestURL(url);
 const query=entries.filter(row=>row.enabled&&row.key).map(row=>{
  if(row.raw!==undefined&&row.rawKey===row.key&&row.rawValue===row.value)return row.raw;
  return encodeURLField(row.key)+'='+encodeURLField(row.value);
 }).join('&');
 return base+(query?'?'+query:'')+fragment;
}

function pathVariableNames(url) {
 const {base}=splitRequestURL(url);
 const pathname=base.replace(/^(?:https?:\/\/[^/]*|\{\{\s*[\w.-]+\s*\}\})(?=\/|$)/i,'');
 return [...new Set([...pathname.matchAll(/(?:^|\/):([\w.-]+)(?=\/|$)/g)].map(match=>match[1]))];
}

function withPathVariables(url,values,resolve,strict=false) {
 const {base,query,fragment}=splitRequestURL(url);
 const names=new Set(pathVariableNames(url));
 const result=base.replace(/(^|\/):([\w.-]+)(?=\/|$)/g,(match,slash,key)=>{
  if(!names.has(key))return match;
  const value=Object.hasOwn(values,key)?values[key]:'';
  if(value)return slash+encodeURIComponent(resolve(value));
  if(strict)throw Error('Isi path variable: '+key);
  return match;
 });
 return result+(query?'?'+query:'')+fragment;
}

function normalizePathValues(values) {
 if(!values||typeof values!=='object')return {};
 return Object.fromEntries(Object.entries(values).slice(0,fieldLimit)
  .filter(([key,value])=>variableNamePattern.test(key)&&typeof value==='string')
  .map(([key,value])=>[key,value.slice(0,16000)]));
}

function headerPairs(draft) {
 return Array.isArray(draft.headerRows)
  ?draft.headerRows.filter(row=>row.enabled&&row.key).map(row=>[row.key.trim(),row.value])
  :pairs(draft.headers,':');
}
