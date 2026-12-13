'use strict';
let runnerController=null;
$('runCollection').onclick=async()=>{
 const root=$('collectionScope').value;
 const requests=workspace.requests.filter(r=>{try{return scopeTrail(workspace.scopes,r.scopeId)[0].id===root;}catch{return false;}});
 if(!requests.length){show('Tidak ada request di koleksi ini.');return;}
 $('runnerResults').replaceChildren();
 $('runnerStatus').textContent='0 / '+requests.length+' selesai';
 $('cancelRunner').disabled=false;
 $('runnerDialog').showModal();
 runnerController=new AbortController();
 let done=0;
 for(const req of requests){
  if(runnerController.signal.aborted)break;
  const row=document.createElement('div');row.className='runner-row';
  const label=document.createElement('span');label.textContent=req.name;
  const badge=document.createElement('span');badge.textContent='…';
  row.append(label,badge);$('runnerResults').append(row);
  try{
   const data=await executeRequest(req,runnerController.signal);
   const checks=data.checks;
   const passed=checks.every(c=>c.passed);
   badge.textContent=data.status+(checks.length?(passed?' ✓':' ✗'):'');
   badge.className=passed?'pass':'failure';
  }catch(e){
   badge.textContent=e.name==='AbortError'?'Dibatalkan':errMsg(e);
   badge.className='failure';
  }
  done++;
  $('runnerStatus').textContent=done+' / '+requests.length+' selesai';
 }
 runnerController=null;$('cancelRunner').disabled=true;
};
$('cancelRunner').onclick=()=>{runnerController?.abort();};
$('closeRunner').onclick=()=>{runnerController?.abort();$('runnerDialog').close();};
