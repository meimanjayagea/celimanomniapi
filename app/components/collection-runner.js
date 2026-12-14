'use strict';
let runnerController=null;
let runnerRequests=[];

$('runCollection').onclick=()=>{
 const root=$('collectionScope').value;
 runnerRequests=workspace.requests.filter(r=>scopeTrail(workspace.scopes,r.scopeId)[0].id===root);
 if(!runnerRequests.length){show('Tidak ada request di koleksi ini.');return;}
 const datasets=workspaceAssets.filter(item=>item.kind==='datasets');
 $('runnerDataset').replaceChildren(new Option('Tanpa dataset',''),...datasets.map(item=>new Option(item.name,item.id)));
 $('runnerResults').replaceChildren();
 $('runnerStatus').textContent=runnerRequests.length+' request tersimpan';
 $('cancelRunner').disabled=true;
 $('startRunner').disabled=false;
 $('runnerDataset').disabled=false;
 $('runnerDialog').showModal();
};

$('startRunner').onclick=async()=>{
 if(runnerController)return;
 const dataset=workspaceAssets.find(item=>item.kind==='datasets'&&item.id===$('runnerDataset').value);
 let iterations;
 try{
  iterations=dataset?parseDataset(dataset.text).rows:[{}];
  if(!iterations.length)throw Error('Dataset belum memiliki baris data.');
 }catch(error){$('runnerStatus').textContent=errMsg(error);return;}
 const controller=new AbortController();
 runnerController=controller;
 $('runnerResults').replaceChildren();
 $('cancelRunner').disabled=false;
 $('startRunner').disabled=true;
 $('runnerDataset').disabled=true;
 const requests=runnerRequests;
 const total=iterations.length*requests.length;
 let done=0;
 $('runnerStatus').textContent='0 / '+total+' selesai';
 try{
  for(const [index,iteration] of iterations.entries()){
   for(const req of requests){
    controller.signal.throwIfAborted();
    const row=document.createElement('div');row.className='runner-row';
    const label=document.createElement('span');label.textContent=(dataset?'Baris '+(index+1)+' · ':'')+req.name;
    const badge=document.createElement('span');badge.textContent='…';
    row.append(label,badge);$('runnerResults').append(row);
    try{
     const data=await executeRequest(req,controller.signal,iteration);
     const passed=Number(data.status.split(' ')[0])<400&&data.checks.every(check=>check.passed);
     badge.textContent=data.status+(data.checks.length?(passed?' ✓':' ✗'):'');
     badge.className=passed?'pass':'failure';
    }catch(error){
     badge.textContent=controller.signal.aborted?'Dibatalkan':errMsg(error);
     badge.className='failure';
    }
    if(controller.signal.aborted)break;
    done++;
    $('runnerStatus').textContent=done+' / '+total+' selesai';
   }
  }
 }catch(error){
  if(!controller.signal.aborted)$('runnerStatus').textContent=errMsg(error);
 }finally{
  if(runnerController===controller){
   runnerController=null;
   if(controller.signal.aborted)$('runnerStatus').textContent='Dibatalkan · '+done+' / '+total+' selesai';
   $('cancelRunner').disabled=true;
   $('startRunner').disabled=false;
   $('runnerDataset').disabled=false;
  }
 }
};
$('cancelRunner').onclick=()=>{runnerController?.abort();};
$('closeRunner').onclick=()=>{runnerController?.abort();$('runnerDialog').close();};
$('runnerDialog').addEventListener('close',()=>runnerController?.abort());
