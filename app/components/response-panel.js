'use strict';
const responseTabs={body:'bodyTab',headers:'headTab',timeline:'timelineTab',assertions:'assertTab',scripts:'scriptTab'};
const phaseLabels={start:'Mulai',connected:'Koneksi siap',reused:'Koneksi digunakan kembali',sent:'Request terkirim','first-byte':'Byte respons pertama',finished:'Respons selesai'};
function renderResponseDetails(result,display){
 const element=$('responseDetails');
 element.replaceChildren();
 if(!result)return;
 const list=document.createElement('ul');
 if(display==='timeline'){
  for(const timing of result.timeline??[]){
   const row=document.createElement('li');row.className='timeline-row';
   const caption=document.createElement('div');caption.className='timeline-caption';
   const label=document.createElement('span');label.textContent=phaseLabels[timing.phase]??timing.phase;
   const value=document.createElement('span');value.textContent=timing.ms+' ms';
   const bar=document.createElement('progress');bar.max=Math.max(1,result.duration);bar.value=timing.ms;bar.setAttribute('aria-label',label.textContent);
   caption.append(label,value);row.append(caption,bar);list.append(row);
  }
 }else{
  const checks=display==='scripts'?result.scriptChecks:result.checks;
  for(const check of checks){
   const row=document.createElement('li');row.className='assert-row';
   const status=document.createElement('strong');status.className=check.passed?'pass':'failure';status.textContent=check.passed?'Lulus':'Gagal';
   const text=document.createElement('code');text.textContent=check.rule;
   row.append(status,text);
   if(check.detail){const detail=document.createElement('div');detail.textContent=check.detail;row.append(detail);}
   list.append(row);
  }
 }
 if(list.children.length)element.append(list);
 if(display==='scripts'&&result.scriptDetails.length){
  const logs=document.createElement('pre');
  logs.textContent=result.scriptDetails.join('\n');
  element.append(logs);
 }else if(!list.children.length){
  element.textContent=display==='timeline'?'Timeline tidak tersedia.':display==='scripts'?'Belum ada hasil skrip.':'Belum ada assertion untuk request ini.';
 }
}
function renderResult(){
 const {result=null,display='body'}=activeTab()??{};
 for(const [tab,id] of Object.entries(responseTabs))$(id).classList.toggle('active',display===tab);
 $('assertTab').textContent=result?.checks.length?'Assert '+result.checks.filter(check=>check.passed).length+'/'+result.checks.length:'Assert';
 $('badge').textContent=result?result.status:'Belum ada request';
 $('badge').dataset.status=result?result.status[0]:'';
 $('respMeta').textContent=result?result.duration+' ms · '+result.bytes.toLocaleString('id-ID')+' byte'+(result.truncated?' · dipotong pada 2 MiB':''):'Kirim request untuk melihat hasilnya di sini.';
 let out='';
 if(result){
  if(display==='headers')out=Object.entries(result.headers).flatMap(([k,vs])=>vs.map(v=>k+': '+v)).join('\n');
  else if(display==='body'){out=result.body;try{out=JSON.stringify(JSON.parse(out),null,2);}catch{}}
 }
 const details=display==='timeline'||display==='assertions'||display==='scripts';
 $('output').hidden=details;
 $('responseDetails').hidden=!details;
 if(details)renderResponseDetails(result,display);
 $('output').textContent=out;
}

for(const [display,id] of Object.entries(responseTabs))$(id).onclick=()=>{
 activeTab().display=display;
 renderResult();
};

(()=>{
 const handle=$('dragHandle');
 const panel=$('responsePanel');
 let pointer=null,startY=0,startH=0;
 function resize(height){
  panel.classList.add('is-resized');
  panel.style.height=Math.max(180,Math.min(height,window.innerHeight*.8))+'px';
 }
 handle.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;
  pointer=e.pointerId;startY=e.clientY;
  startH=panel.getBoundingClientRect().height;
  handle.setPointerCapture(pointer);
  document.body.style.cursor='row-resize';
  document.body.style.userSelect='none';
 });
 handle.addEventListener('pointermove',e=>{
  if(e.pointerId===pointer)resize(startH+startY-e.clientY);
 });
 handle.addEventListener('lostpointercapture',()=>{
  pointer=null;
  document.body.style.cursor='';
  document.body.style.userSelect='';
 });
 handle.addEventListener('keydown',e=>{
  if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;
  e.preventDefault();
  resize(panel.getBoundingClientRect().height+(e.key==='ArrowUp'?24:-24));
 });
})();
