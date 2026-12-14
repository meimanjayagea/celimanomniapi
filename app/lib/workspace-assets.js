'use strict';

const assetStorageKey='celi-omniapi.assets.v1';
const prettyJSON=value=>JSON.stringify(value,null,2);
const assetTypes={
 documents:{label:'Documents',name:'Dokumen baru',source:'Markdown',preview:'Pratinjau',extension:'md',accept:'.md,.markdown,.txt',initial:'# Judul dokumen\n\nTuliskan panduan API di sini.'},
 specs:{label:'Specs',name:'Spesifikasi baru',source:'OpenAPI JSON atau YAML',preview:'Operasi API',extension:'json',accept:'.json,.yaml,.yml',action:'Buat koleksi',initial:prettyJSON({openapi:'3.1.0',info:{title:'API lokal',version:'1.0.0'},paths:{}})},
 mocks:{label:'Mocks',name:'Mock baru',source:'Rute JSON',preview:'Endpoint mock',extension:'json',accept:'.json',action:'Jalankan mock',initial:prettyJSON({routes:[{method:'GET',path:'/health',status:200,body:{ok:true}}]})},
 datasets:{label:'Datasets',name:'Dataset baru',source:'CSV atau JSON',preview:'Pratinjau data',extension:'csv',accept:'.csv,.json',initial:'id,name\n1,Contoh'},
 toolsets:{label:'Toolsets',name:'Toolset baru',source:'Definisi tool JSON',preview:'Uji tool',extension:'json',accept:'.json',action:'Uji tool',initial:prettyJSON({tools:[{name:'get_status',description:'Ambil status API',inputSchema:{type:'object',properties:{}},response:{ok:true}}]})},
 flows:{label:'Flows',name:'Flow baru',source:'Langkah request',preview:'Hasil eksekusi',extension:'json',accept:'.json',action:'Jalankan flow',initial:'[]'}
};

let workspaceAssets=[];
try{
 const stored=JSON.parse(localStorage.getItem(assetStorageKey)||'[]');
 if(Array.isArray(stored))workspaceAssets=stored.filter(item=>item&&Object.hasOwn(assetTypes,item.kind)&&
  typeof item.id==='string'&&typeof item.name==='string'&&typeof item.text==='string');
}catch{}

function saveWorkspaceAssets(next){
 localStorage.setItem(assetStorageKey,JSON.stringify(next));
 workspaceAssets=next;
}

function assetObject(value){
 return value!==null&&typeof value==='object'&&!Array.isArray(value);
}

function assetJSON(text){
 try{return JSON.parse(text);}
 catch{throw Error('Periksa format JSON.');}
}

function csvDataset(text){
 const grid=[];
 let row=[],value='',state='start';
 for(let i=0;i<text.length;i++){
  const char=text[i];
  if(state==='quoted'){
   if(char==='"'&&text[i+1]==='"'){value+='"';i++;}
   else if(char==='"')state='closed';
   else value+=char;
   continue;
  }
  if(char===','||char==='\r'||char==='\n'){
   row.push(value);value='';state='start';
   if(char===',')continue;
   if(row.some(cell=>cell!=='')||row.length>1)grid.push(row);
   row=[];
   if(char==='\r'&&text[i+1]==='\n')i++;
   continue;
  }
  if(state==='closed'||(char==='"'&&state!=='start'))throw Error('Periksa tanda kutip pada CSV.');
  if(char==='"')state='quoted';
  else{state='plain';value+=char;}
 }
 if(state==='quoted')throw Error('Ada kolom CSV dengan kutip yang belum ditutup.');
 row.push(value);
 if(row.some(cell=>cell!=='')||row.length>1)grid.push(row);
 const columns=(grid.shift()??[]).map(column=>column.trim());
 if(!columns.length||columns.some(column=>!column)||new Set(columns).size!==columns.length){
  throw Error('CSV memerlukan nama kolom yang unik.');
 }
 const rows=grid.map((cells,index)=>{
  if(cells.length!==columns.length)throw Error('Jumlah kolom berbeda pada baris data '+(index+1)+'.');
  return Object.fromEntries(columns.map((column,i)=>[column,cells[i]]));
 });
 return {columns,rows,format:'csv'};
}

function parseDataset(source){
 const text=source.replace(/^\uFEFF/,'');
 if(!text.trimStart().startsWith('['))return csvDataset(text);
 const rows=assetJSON(text);
 if(!rows.every(assetObject))throw Error('Dataset JSON harus berupa array objek.');
 return {columns:[...new Set(rows.flatMap(row=>Object.keys(row)))],rows,format:'json'};
}

let specCache;

function parseSpec(source){
 if(specCache?.source===source)return specCache.result;
 const result=readSpec(source);
 specCache={source,result};
 result.catch(()=>{if(specCache?.result===result)specCache=undefined;});
 return result;
}

async function readSpec(source){
 let spec,order,format='json';
 try{spec=JSON.parse(source.replace(/^\uFEFF/,''));}
 catch{
  const response=await fetch('/api/specs/yaml',{
   method:'POST',headers:{'X-Celi-Token':token,'Content-Type':'application/yaml'},body:source
  });
  if(!response.ok)throw Error((await response.text()).trim());
  const parsed=await response.json();
  spec=parsed.spec;
  order=parsed.order;
  format='yaml';
 }
 if(!assetObject(spec)||(!/^3\.\d+\.\d+(?:[-+].+)?$/.test(spec.openapi??'')&&spec.swagger!=='2.0')||
    !spec.info?.title||!assetObject(spec.paths)){
  throw Error('Gunakan OpenAPI 3.x atau Swagger 2.0 dengan info.title dan paths.');
 }
 const operations=[];
 for(const [route,definition] of Object.entries(spec.paths)){
  if(!route.startsWith('/')||!assetObject(definition))continue;
  for(const [verb,operation] of Object.entries(definition)){
   const method=verb.toUpperCase();
   if(methods.includes(method)&&assetObject(operation))operations.push({route,method,operation,definition});
  }
 }
 if(order?.length){
  const positions=new Map(order.map(([route,verb],index)=>[route+' '+verb.toUpperCase(),index]));
  const position=({route,method})=>positions.get(route+' '+method)??order.length;
  operations.sort((left,right)=>position(left)-position(right));
 }
 return {spec,operations,format};
}

function collectionFromSpec(name,{spec,operations}){
 if(!operations.length)throw Error('Spesifikasi belum memiliki operasi HTTP yang didukung.');
 const scope=newScope(name);
 const server=spec.servers?.[0];
 const origin=String(server?.url??(spec.host?(spec.schemes?.[0]??'https')+'://'+spec.host+(spec.basePath??''):''))
  .replace(/\{([^{}]+)\}/g,(_,key)=>String(server?.variables?.[key]?.default??''));
 if(/^https?:\/\/[^/?#]+/i.test(origin)&&!/[?#\r\n]/.test(origin)&&!/^https?:\/\/[^/]*@/i.test(origin))scope.vars='baseUrl='+origin.replace(/\/+$/,'');
 const requests=operations.map(({route,method,operation,definition})=>{
  const picked=new Map();
  for(const param of [...(Array.isArray(definition.parameters)?definition.parameters:[]),...(Array.isArray(operation.parameters)?operation.parameters:[])]){
   if(param?.in==='query'&&typeof param.name==='string'&&!secretKey(param.name)){
    picked.set(param.name,{...emptyField(),key:param.name,value:String(param.example??param.schema?.default??param.default??''),description:String(param.description??'')});
   }
  }
  const queryRows=[...picked.values()];
  const url=withQueryFields('{{baseUrl}}'+route.replace(/\{([\w.-]+)\}/g,':$1'),queryRows);
  return {...blank(String(operation.summary??operation.operationId??method+' '+route)),scopeId:scope.id,auth:{mode:'inherit'},method,url,queryRows};
 });
 return {scopes:[scope],requests,profiles:[],issues:[],skipped:0};
}

function mockRoutes(text){
 const config=assetJSON(text);
 if(!Array.isArray(config?.routes)||!config.routes.length)throw Error('Isi minimal satu rute dalam routes.');
 const seen=new Set();
 return config.routes.map(route=>{
  const method=String(route?.method??'').toUpperCase(), path=route?.path, status=route?.status??200;
  const contentType=route?.contentType??'application/json';
  const key=method+' '+path;
  if(!methods.includes(method)||typeof path!=='string'||!path.startsWith('/')||/[?#\s]/.test(path)||
     !Number.isInteger(status)||status<200||status>599||seen.has(key)){
   throw Error('Periksa method, path, status, dan duplikasi rute '+key+'.');
  }
  if(!['application/json','text/plain'].includes(contentType))throw Error('Gunakan contentType application/json atau text/plain.');
  seen.add(key);
  return {method,path,status,contentType,body:contentType==='text/plain'?String(route.body??''):JSON.stringify(route.body??null)};
 });
}

function parseToolset(text){
 const config=assetJSON(text);
 if(!Array.isArray(config?.tools)||!config.tools.length)throw Error('Isi minimal satu definisi dalam tools.');
 const names=new Set();
 for(const tool of config.tools){
  if(typeof tool?.name!=='string'||!/^[\w.-]{1,128}$/.test(tool.name)||names.has(tool.name)||
     typeof tool.description!=='string'||!assetObject(tool.inputSchema)||tool.inputSchema.type!=='object'||!Object.hasOwn(tool,'response')){
   throw Error('Tiap tool memerlukan name unik, description, inputSchema bertipe object, dan response.');
  }
  names.add(tool.name);
 }
 return config.tools;
}

function validateToolArguments(schema,args){
 if(!assetObject(args))throw Error('Argumen tool harus berupa objek JSON.');
 for(const key of Array.isArray(schema.required)?schema.required:[]){
  if(!Object.hasOwn(args,key))throw Error('Argumen wajib: '+key);
 }
 for(const [key,value] of Object.entries(args)){
  const properties=schema.properties??{};
  if(!Object.hasOwn(properties,key)){
   if(schema.additionalProperties===false)throw Error('Argumen tidak dikenali: '+key);
   continue;
  }
  const expected=properties[key]?.type;
  const types=Array.isArray(expected)?expected:[expected];
  const actual=value===null?'null':Array.isArray(value)?'array':typeof value;
  if(expected&&!types.includes(actual)&&!(types.includes('integer')&&Number.isInteger(value))){
   throw Error('Tipe argumen '+key+' harus '+types.join(' atau ')+'.');
  }
  if(Array.isArray(properties[key]?.enum)&&!properties[key].enum.includes(value))throw Error('Nilai argumen tidak valid: '+key);
 }
}

function parseFlow(text){
 const steps=assetJSON(text);
 if(!Array.isArray(steps))throw Error('Flow harus berisi daftar langkah.');
 return steps.map((step,index)=>{
  const {requestId,bind='',path=''}=step??{};
  if(typeof requestId!=='string'||!requestId||typeof bind!=='string'||typeof path!=='string'||
     (bind&&(!variableNamePattern.test(bind)||!/^(status|body(?:\.[\w-]+|\[\d+\])*)$/.test(path)))){
   throw Error('Periksa request dan variabel hasil di langkah '+(index+1)+'.');
  }
  return {requestId,bind,path};
 });
}

function validateAsset(kind,text){
 switch(kind){
  case 'specs': return parseSpec(text);
  case 'mocks': return mockRoutes(text);
  case 'datasets': return parseDataset(text);
  case 'toolsets': return parseToolset(text);
  case 'flows': return parseFlow(text);
 }
}
