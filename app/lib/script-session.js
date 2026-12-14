'use strict';

function runIsolatedScript(script,input,signal){
 return new Promise((resolve,reject)=>{
  signal.throwIfAborted();
  const frame=document.createElement('iframe');
  const id=uid();
  frame.hidden=true;
  frame.title='Runtime skrip';
  frame.setAttribute('sandbox','allow-scripts');
  frame.src='/script-sandbox';
  function finish(callback,value){
   clearTimeout(timer);
   window.removeEventListener('message',received);
   signal.removeEventListener('abort',abort);
   frame.remove();
   callback(value);
  }
  function received(event){
   if(event.source!==frame.contentWindow||event.origin!=='null'||event.data?.type!=='celi-script-result'||event.data.id!==id)return;
   finish(resolve,event.data.result);
  }
  function abort(){finish(reject,signal.reason);}
  const timer=setTimeout(()=>finish(reject,Error('Runtime skrip tidak merespons.')),8000);
  window.addEventListener('message',received);
  signal.addEventListener('abort',abort,{once:true});
  frame.onload=()=>frame.contentWindow.postMessage({type:'celi-run-script',id,script,input},'*');
  document.body.append(frame);
 });
}

function applyGlobalChanges(changes){
 if(!changes.length)return;
 const next=new Map(globalFields.map(row=>[row.key,row]));
 for(const [key,value] of changes){
  if(!variableNamePattern.test(key)||secretKey(key))throw Error('Nama global variable tidak valid: '+key);
  if(value===null)next.delete(key);
  else next.set(key,{...emptyField(),...next.get(key),key,value,enabled:true});
 }
 if(next.size>fieldLimit)throw Error('Maksimal '+fieldLimit+' global variable.');
 saveGlobalFields([...next.values()]);
}

function scriptPairs(source,allowUnset=false){
 if(!Array.isArray(source))throw Error('Output skrip tidak valid.');
 return source.slice(0,fieldLimit).map(pair=>{
  if(!Array.isArray(pair)||typeof pair[0]!=='string'||(typeof pair[1]!=='string'&&!(allowUnset&&pair[1]===null)))throw Error('Output skrip tidak valid.');
  return [pair[0].slice(0,512),pair[1]?.slice(0,16000)??null];
 });
}

async function executeRequest(draft,signal,iteration={}){
 const rules=parseAssertions(draft.assertions);
 const environment=requestEnvironment(draft);
 const scopes=workspace.scopes;
 const originalHeaders=headerPairs(draft);
 let headers=originalHeaders;
 let locals=[];
 const scriptDetails=[];
 const scriptChecks=[];
 const iterationData=Object.entries(iteration).filter(([key])=>variableNamePattern.test(key))
  .map(([key,value])=>[key,typeof value==='string'?value:JSON.stringify(value??null)]);
 function requestVariables(globals){
  const vars=collectVariables(scopes,draft.scopeId,environment,draft.env,globals);
  for(const [key,value] of iterationData)vars.set(key,{value,source:'data'});
  for(const [key,value] of pairs(draft.env,'='))vars.set(key,{value,source:'request'});
  return vars;
 }
 const run=async(script,stage,response)=>{
  const result=await runIsolatedScript(script,{
   globals:activeGlobals(),locals,environment:environment?readProfileVars(environment.vars):[],
   variables:[...requestVariables([])].map(([key,{value}])=>[key,value]),iterationData,
   request:{method:draft.method,url:draft.url,headers:headers.filter(([name])=>!secretKey(name))},
   response
  },signal);
  if(!result||typeof result!=='object')throw Error('Output skrip tidak valid.');
  if(Array.isArray(result.logs)){
   for(const log of result.logs.slice(0,30)){
    if(typeof log==='string')scriptDetails.push(stage+' · '+log.slice(0,1000));
   }
  }
  if(result.error)throw Error(String(result.error).slice(0,400));
  const nextLocals=scriptPairs(result.locals).filter(([key])=>variableNamePattern.test(key)&&!secretKey(key));
  const nextHeaders=response?headers:scriptPairs(result.headers)
   .filter(([key])=>!secretKey(key)).concat(originalHeaders.filter(([key])=>secretKey(key)));
  const checks=Array.isArray(result.checks)?result.checks.slice(0,50).map(check=>({
   rule:String(check?.rule??'Skrip').slice(0,240),
   passed:check?.passed===true,
   detail:String(check?.detail??'').slice(0,400)
  })):[];
  applyGlobalChanges(scriptPairs(result.globalChanges,true));
  locals=nextLocals;
  headers=nextHeaders;
  scriptChecks.push(...checks);
 };
 if(draft.preScript?.trim()){
  try{await run(draft.preScript,'Pre-request');}
  catch(error){
   signal.throwIfAborted();
   throw Error('Pre-request: '+errMsg(error));
  }
 }
 const vars=requestVariables(activeGlobals());
 const payload=buildRequest(draft,locals,headers,vars);
 const response=await fetch('/api/request',{
  method:'POST',headers:{'Content-Type':'application/json','X-Celi-Token':token},
  body:JSON.stringify(payload),signal
 });
 const data=await response.json().catch(()=>({error:'Server lokal tidak merespons dengan benar.'}));
 if(!response.ok)throw Error(data.error||'Request gagal.');
 if(draft.postScript?.trim()){
  try{await run(draft.postScript,'Setelah respons',data);}
  catch(error){
   signal.throwIfAborted();
   scriptChecks.push({rule:'Skrip setelah respons',passed:false,detail:errMsg(error)});
  }
 }
 return {...data,checks:[...evaluateAssertions(rules,data),...scriptChecks],scriptChecks,scriptDetails};
}
