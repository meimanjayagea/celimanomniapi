'use strict';

let flowController=null;

function stopFlow(){flowController?.abort();}

function updateFlow(steps){
 $('resourceText').value=prettyJSON(steps);
 resourceDirty=true;
}

function renderFlowSteps(steps){
 const list=$('flowSteps');
 list.replaceChildren();
 if(!steps.length){
  const empty=document.createElement('p');
  empty.textContent='Tambahkan request tersimpan untuk memulai flow.';
  list.append(empty);
 }
 steps.forEach((step,index)=>{
  const section=document.createElement('section');
  section.className='flow-step';
  const title=document.createElement('div');
  title.className='field-heading';
  const heading=document.createElement('h3');
  heading.textContent='Langkah '+(index+1);
  const actions=document.createElement('div');
  actions.className='resource-actions';
  for(const [text,label,offset] of [['↑','Naik',-1],['↓','Turun',1],['×','Hapus',0]]){
   const button=document.createElement('button');
   button.textContent=text;
   button.setAttribute('aria-label',label+' langkah '+(index+1));
   button.disabled=offset!==0&&!steps[index+offset];
   button.onclick=()=>{
    const [selected]=steps.splice(index,1);
    if(offset)steps.splice(index+offset,0,selected);
    updateFlow(steps);
    renderFlowSteps(steps);
   };
   actions.append(button);
  }
  title.append(heading,actions);
  const select=document.createElement('select');
  select.setAttribute('aria-label','Request langkah '+(index+1));
  const available=workspace.requests.some(req=>req.id===step.requestId);
  if(!available)select.append(new Option('Request sudah dihapus',step.requestId));
  for(const request of workspace.requests)select.append(new Option(request.method+' '+request.name,request.id));
  select.value=step.requestId;
  select.onchange=()=>{step.requestId=select.value;updateFlow(steps);};
  const binding=document.createElement('div');
  binding.className='flow-binding';
  for(const [key,label,placeholder] of [['bind','Simpan ke variabel','itemId'],['path','Ambil dari','body.id']]){
   const field=document.createElement('label');
   field.textContent=label;
   field.append(fieldInput(label+' langkah '+(index+1),step[key],value=>{step[key]=value.trim();updateFlow(steps);},placeholder));
   binding.append(field);
  }
  section.append(title,select,binding);
  list.append(section);
 });
}

$('addFlowStep').onclick=()=>{
 try{
  if(!workspace.requests.length)throw Error('Simpan request di Collections terlebih dahulu.');
  const steps=assetJSON($('resourceText').value);
  steps.push({requestId:workspace.requests[0].id,bind:'',path:''});
  updateFlow(steps);
  renderFlowSteps(steps);
 }catch(error){resourceNotice(errMsg(error));}
};

function extractFlowValue(result,path){
 if(path==='status')return result.status.split(' ')[0];
 const route=path.replace(/\[(\d+)\]/g,'.$1').split('.').slice(1);
 let value=JSON.parse(result.body);
 for(const key of route){
  if(value===null||typeof value!=='object'||!Object.hasOwn(value,key))throw Error('Nilai '+path+' tidak ditemukan.');
  value=value[key];
 }
 return typeof value==='string'?value:JSON.stringify(value);
}

async function runFlow(item,steps){
 if(!steps.length)throw Error('Tambahkan langkah request terlebih dahulu.');
 const requests=steps.map(step=>{
  const request=workspace.requests.find(data=>data.id===step.requestId);
  if(!request)throw Error('Ada request flow yang sudah dihapus.');
  return request;
 });
 const controller=new AbortController();
 flowController=controller;
 const output=document.createElement('ol');
 $('resourcePreviewContent').replaceChildren(output);
 $('resourceRun').disabled=true;
 $('resourceStop').hidden=false;
 resourceNotice('Flow berjalan.');
 const data=Object.create(null);
 const active=()=>resourceKind==='flows'&&resourceDraft?.id===item.id&&flowController===controller;
 try{
  for(const [index,step] of steps.entries()){
   controller.signal.throwIfAborted();
   const request=requests[index];
   const row=document.createElement('li');
   row.textContent=request.name+' · Mengirim…';
   output.append(row);
   try{
    const result=await executeRequest(request,controller.signal,data);
    if(Number(result.status.split(' ')[0])>=400||result.checks.some(check=>!check.passed)){
     throw Error(result.status+(result.checks.some(check=>!check.passed)?' · Assertion gagal':''));
    }
    if(step.bind)data[step.bind]=extractFlowValue(result,step.path);
    row.textContent=request.name+' · '+result.status+(step.bind?' · Menyimpan '+step.bind:'');
    row.className='pass';
   }catch(error){
    row.textContent=request.name+' · '+errMsg(error);
    row.className='failure';
    throw error;
   }
  }
  if(active())resourceNotice('Flow selesai.');
 }catch(error){
  if(active())resourceNotice(controller.signal.aborted?'Flow dibatalkan.':'Flow berhenti · '+errMsg(error));
 }finally{
  if(active()){$('resourceRun').disabled=false;$('resourceStop').hidden=true;}
  if(flowController===controller)flowController=null;
 }
}
