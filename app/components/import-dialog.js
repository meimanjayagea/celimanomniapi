'use strict';
let pendingImport=null,importSequence=0;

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

$('export').onclick=()=>{try{
 const {scopes,requests}=normalizeWorkspace(workspace);
 download(JSON.stringify({format:'celiomniapi-v2',scopes,requests},null,2),'application/json','celiomniapi-collection.json');
 show('Ekspor dibuat. Periksa isi file sebelum membagikannya.');
 }catch(e){show(errMsg(e));}};
$('exportBru').onclick=()=>{try{
 const req=activeTab()?.request;
 if(!req)throw Error('Pilih request terlebih dahulu.');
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
