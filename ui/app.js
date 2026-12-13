'use strict';
const $=id=>document.getElementById(id);
const fields=['name','method','url','params','headers','body','env','timeout'];
const methods=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'];
const key='celi-omniapi.collections.v1';
const token=document.querySelector('meta[name=celi-token]').content;
const uid=()=>crypto.randomUUID();
const blank=(name='Request baru')=>({id:uid(),name,method:'GET',url:'',params:'',headers:'',body:'',env:'',timeout:15});
const errMsg=e=>e instanceof Error?e.message:String(e);
const rows=s=>s.split(/\r?\n/).filter(x=>x.trim()&&!x.trim().startsWith('#'));
function pairs(s,separator){
 return rows(s).map(line=>{const i=line.indexOf(separator);if(i<1||!line.slice(0,i).trim())throw Error('Periksa format baris: gunakan pemisah '+separator+'.');return [line.slice(0,i).trim(),line.slice(i+1).trim()];});
}
const secretKey=k=>/(^|[-_. ])(api[-_ ]?key|key|token|secret|passwd|password|cookie|session|signature|credential)([-_. ]|$)|authorization/i.test(k);
function makeSafe(d){
 const refused=pairs(d.headers,':').some(([k])=>secretKey(k))||[d.params,d.env].some(s=>pairs(s,'=').some(([k])=>secretKey(k)));
 const q=d.url.split('?')[1]?.split('#')[0]||'';
 if(refused||[...new URLSearchParams(q).keys()].some(secretKey)||/^https?:\/\/[^/?#]*@/i.test(d.url))throw Error('Jangan simpan kredensial di koleksi. Gunakan tab Auth untuk Bearer atau Basic.');
 return d;
}
function normalize(x){
 if(!x||typeof x!=='object'||!methods.includes(x.method)||typeof x.name!=='string'||typeof x.url!=='string')throw Error('Format request tidak didukung.');
 const d=blank();
 for(const f of fields) if(f!=='timeout'&&typeof x[f]==='string')d[f]=x[f];
 const t=Number(x.timeout??15);d.timeout=Number.isInteger(t)&&t>=1&&t<=60?t:15;
 return makeSafe(d);
}
let collection=[],active='',controller=null,result=null,display='body';
try{collection=(JSON.parse(localStorage.getItem(key)||'[]')).slice(0,200).map(x=>({...normalize(x),id:typeof x.id==='string'?x.id:uid()}));}catch{console.warn('Koleksi tersimpan tidak bisa dibaca.');}
const show=s=>{$('notice').textContent=s;};
function persist(next){localStorage.setItem(key,JSON.stringify(next));collection=next;}
function request(){
 const d={id:active};
 for(const k of fields)d[k]=k==='timeout'?Number($(k).value):$(k).value;
 d.name=d.name.trim()||'Request tanpa nama';return d;
}
function switchPane(panel){
 for(const b of $('tabs').querySelectorAll('[data-pane]'))b.classList.toggle('active',b.dataset.pane===panel);
 for(const x of document.querySelectorAll('[data-section]'))x.hidden=x.dataset.section!==panel;
}
function authUI(){const a=$('auth').value;$('user').hidden=a!=='basic';$('secret').hidden=a==='none';}
function renderCollection(){
 const list=$('collection');list.replaceChildren();
 const filter=$('search').value.toLowerCase();
 for(const d of collection.filter(x=>(x.name+' '+x.method).toLowerCase().includes(filter))){
  const b=document.createElement('button');b.className='entry'+(d.id===active?' current':'');
  const m=document.createElement('span');m.className='verb'+(d.method==='GET'?'':' write');m.textContent=d.method;
  const n=document.createElement('span');n.textContent=d.name;b.append(m,n);b.onclick=()=>load(d);list.append(b);
 }
}
function load(d){
 if(controller){controller.abort();controller=null;$('send').textContent='Kirim ↗';}
 active=d.id;for(const k of fields)$(k).value=d[k];
 $('auth').value='none';$('user').value='';$('secret').value='';authUI();
 $('del').disabled=!collection.some(x=>x.id===active);
 result=null;renderResult();renderCollection();show('');
}
function renderResult(){
 $('bodyTab').classList.toggle('active',display==='body');$('headTab').classList.toggle('active',display==='headers');
 $('badge').textContent=result?result.status:'Belum ada request';
 $('respMeta').textContent=result?result.duration+' ms · '+result.bytes.toLocaleString('id-ID')+' byte'+(result.truncated?' · dipotong pada 2 MiB':''):'Kirim request untuk melihat hasilnya di sini.';
 let out='';
 if(result){
  if(display==='headers')out=Object.entries(result.headers).flatMap(([k,vs])=>vs.map(v=>k+': '+v)).join('\n');
  else {out=result.body;try{out=JSON.stringify(JSON.parse(out),null,2);}catch{}}
 }
 $('output').textContent=out;
}
function buildRequest(d){
 const vars=new Map(pairs(d.env,'='));
 const tpl=v=>v.replace(/\{\{\s*([\w.-]+)\s*\}\}/g,(_,k)=>{if(!vars.has(k))throw Error('Variabel belum diisi: '+k);return vars.get(k);});
 let url;try{url=new URL(tpl(d.url));}catch(e){if(errMsg(e).startsWith('Variabel'))throw e;throw Error('Masukkan URL HTTP(S) yang lengkap.');}
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('Gunakan HTTP(S) tanpa username atau password di URL.');
 for(const [k,v] of pairs(d.params,'='))url.searchParams.append(tpl(k),tpl(v));
 if(!Number.isInteger(d.timeout)||d.timeout<1||d.timeout>60)throw Error('Timeout harus antara 1 dan 60 detik.');
 const headers=Object.fromEntries(pairs(d.headers,':').map(([k,v])=>[k,tpl(v)]));
 const body=tpl(d.body);
 if(body.trim().match(/^[{\[]/) && !Object.keys(headers).some(x=>x.toLowerCase()==='content-type')){
  try{JSON.parse(body);headers['Content-Type']='application/json';}catch{}
 }
 return {method:d.method,url:url.href,headers,body,timeout:d.timeout,authMode:$('auth').value,authUser:$('user').value,secret:$('secret').value};
}
async function send(){
 if(controller){controller.abort();return;}
 let body;
 try{body=JSON.stringify(buildRequest(request()));}catch(e){show(errMsg(e));return;}
 const current=new AbortController();controller=current;$('send').textContent='Batalkan';show('Mengirim…');result=null;renderResult();
 try{
  const resp=await fetch('/api/request',{method:'POST',headers:{'Content-Type':'application/json','X-Celi-Token':token},body,signal:current.signal});
  const data=await resp.json().catch(()=>({error:'Server lokal tidak merespons dengan benar.'}));
  if(!resp.ok)throw Error(data.error||'Request gagal.');
  if(controller===current){result=data;renderResult();show('Respons diterima.');}
 }catch(e){if(controller===current)show(e.name==='AbortError'?'Request dibatalkan.':errMsg(e));}
 finally{if(controller===current){controller=null;$('send').textContent='Kirim ↗';}}
}
function parseBru(raw,filename){
 const d=blank(filename.replace(/\.bru$/i,''));
 const src=raw.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
 let action=false,pos=0;
 const blocks=/^([a-z][\w:-]*)[ \t]*\{[ \t]*\n([\s\S]*?)^\}[ \t]*$/gm;
 for(const m of src.matchAll(blocks)){
  if(src.slice(pos,m.index).trim())throw Error('Ada konten .bru yang tidak didukung.');
  pos=m.index+m[0].length;
  const [,kind,value]=m;
  if(kind==='meta'){const o=Object.fromEntries(pairs(value,':'));if(o.name)d.name=o.name;if(o.type&&o.type!=='http')throw Error('Hanya request HTTP .bru yang didukung.');}
  else if(methods.includes(kind.toUpperCase())){
   if(action)throw Error('Satu file .bru harus berisi satu request.');action=true;
   const o=Object.fromEntries(pairs(value,':'));
   if(Object.keys(o).some(k=>!['url','body','auth'].includes(k))||!o.url||(o.auth&&o.auth!=='none')||(o.body&&!['none','json','text'].includes(o.body)))throw Error('Request .bru ini memakai pengaturan atau auth yang belum didukung.');
   d.method=kind.toUpperCase();d.url=o.url;
  } else if(kind==='headers'||kind==='params:query'){
   const isHeaders=kind==='headers';const dst=isHeaders?'headers':'params';
   d[dst]=pairs(value,':').filter(([k])=>!k.startsWith('~')).map(([k,v])=>k+(isHeaders?': ':'=')+v).join('\n');
  } else if(kind==='body:json'||kind==='body:text'){
   const lines=value.trimEnd().split('\n');const pad=Math.min(...lines.filter(x=>x.trim()).map(x=>x.match(/^\s*/)[0].length));
   d.body=lines.map(x=>x.slice(pad)).join('\n');
  } else throw Error('Blok .bru belum didukung: '+kind+'. File asli tidak diubah.');
 }
 if(!action||src.slice(pos).trim())throw Error('File .bru HTTP tidak lengkap atau belum didukung.');
 return normalize(d);
}

function parsePostman(root){
 if(!root||!/^https:\/\/schema\.getpostman\.com\/json\/collection\/v2\.1(?:\.0)?\/collection\.json$/.test(root.info?.schema??'')||!Array.isArray(root.item)){
  throw Error('Pilih JSON CeliOmniAPI atau koleksi Postman yang diekspor sebagai v2.1.');
 }
 const requests=[],skipped=new Map();
 const reject=reason=>skipped.set(reason,(skipped.get(reason)??0)+1);
 const scripts=x=>Array.isArray(x?.event)&&x.event.some(e=>!e?.disabled&&(e?.listen==='prerequest'||e?.listen==='test'));
 let leaves=0;
 function walk(items,prefix='',auth=root.auth?.type??'noauth',scripted=scripts(root),depth=0){
  if(depth>20)throw Error('Folder Postman terlalu dalam (maksimal 20 tingkat).');
  for(const i of items){
   if(!i||typeof i!=='object'){reject('format');continue;}
   const name=String(i.name||'Request baru').slice(0,200);
   const label=prefix?prefix+' / '+name:name;
   const hasScript=scripted||scripts(i);
   const inherited=i.auth?.type??auth;
   if(Array.isArray(i.item)){walk(i.item,label,inherited,hasScript,depth+1);continue;}
   leaves++;if(leaves>200)throw Error('Maksimal 200 request per file.');
   const r=i.request;
   if(hasScript){reject('skrip');continue;}
   if(!r||typeof r!=='object'||!methods.includes(r.method)){reject('metode/format');continue;}
   if((r.auth?.type??inherited)!=='noauth'){reject('auth Postman');continue;}
   const raw=typeof r.url==='string'?r.url:r.url?.raw;
   if(typeof raw!=='string'||!raw.trim()||r.url?.query?.some?.(q=>q.disabled)||r.url?.variable?.length){reject('URL/parameter nonaktif');continue;}
   if(r.body&&!r.body.disabled&&r.body.mode&&r.body.mode!=='raw'){reject('mode body');continue;}
   const d=blank(label.slice(0,300));d.method=r.method;d.url=raw;
   if(r.body?.mode==='raw'&&!r.body.disabled)d.body=String(r.body.raw??'');
   if(r.header!==undefined&&!Array.isArray(r.header)){reject('format header');continue;}
   let invalidHeader=false;
   d.headers=(r.header??[]).filter(h=>!h?.disabled).map(h=>{
    if(!h||typeof h.key!=='string'||typeof h.value!=='string'||/[\r\n:]/.test(h.key)||/[\r\n]/.test(h.value))invalidHeader=true;
    return String(h?.key??'')+': '+String(h?.value??'');
   }).join('\n');
   if(invalidHeader){reject('format header');continue;}
   try{requests.push(normalize(d));}catch{reject('indikasi kredensial atau format tidak didukung');}
  }
 }
 walk(root.item);
 const report=[...skipped].map(([k,n])=>n+' '+k).join(', ');
 return {requests,report,count:[...skipped.values()].reduce((a,b)=>a+b,0)};
}

$('tabs').onclick=e=>{if(e.target.dataset.pane)switchPane(e.target.dataset.pane);};
$('auth').onchange=authUI;$('search').oninput=renderCollection;
$('new').onclick=()=>{load(blank());switchPane('params');$('name').select();};
$('save').onclick=()=>{try{
 const d=makeSafe(request());const i=collection.findIndex(x=>x.id===d.id);
 if(i<0&&collection.length>=200)throw Error('Koleksi maksimal 200 request.');
 const next=[...collection];if(i<0)next.push(d);else next[i]=d;
 persist(next);$('name').value=d.name;$('del').disabled=false;renderCollection();show('Disimpan lokal. Jangan simpan secret di URL, Body, atau Vars.');
 }catch(e){show(errMsg(e));}};
$('del').onclick=()=>{if(!confirm('Hapus request ini dari koleksi lokal?'))return;try{persist(collection.filter(x=>x.id!==active));load(collection[0]??blank());show('Request dihapus.');}catch(e){show(errMsg(e));}};
$('send').onclick=send;$('url').onkeydown=e=>{if(e.key==='Enter')send();};
$('bodyTab').onclick=()=>{display='body';renderResult();};$('headTab').onclick=()=>{display='headers';renderResult();};
$('import').onclick=()=>$('pick').click();
$('pick').onchange=async()=>{const [file]=$('pick').files;$('pick').value='';if(!file)return;
 try{
  if(file.size>2*1024*1024)throw Error('File impor terlalu besar (maksimal 2 MiB).');
  const raw=await file.text();let data,report='';
  if(/\.bru$/i.test(file.name))data=[parseBru(raw,file.name)];
  else{
   const obj=JSON.parse(raw);
   if(obj?.format==='celiomniapi-v1'){
    if(!Array.isArray(obj.requests)||obj.requests.length<1||obj.requests.length>200)throw Error('Koleksi JSON tidak valid.');
    data=obj.requests.map(normalize);
   }else{
    const result=parsePostman(obj);
    data=result.requests;
    report=(result.count?' Dilewati '+result.count+' ('+result.report+').':'')+' Nilai variabel Postman tidak disalin; isi di Vars.';
    if(!data.length)throw Error('Tidak ada request yang bisa diimpor.'+report);
   }
  }
  if(collection.length+data.length>200)throw Error('Koleksi maksimal 200 request.');
  if(report&&!confirm(data.length+' request siap diimpor.'+report+' Gunakan hanya file yang bebas kredensial. Tidak ada request yang akan dikirim.')){show('Impor dibatalkan.');return;}
  persist([...collection,...data]);load(data[0]);show(data.length+' request diimpor.'+(report||' File asli tidak diubah.'));
 }catch(e){show(errMsg(e));}
};
$('export').onclick=()=>{try{
 const requests=collection.map(({id,...x})=>makeSafe(x));
 const href=URL.createObjectURL(new Blob([JSON.stringify({format:'celiomniapi-v1',requests},null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=href;a.download='celiomniapi-collection.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
 show('Ekspor dibuat. Periksa isi file sebelum membagikannya.');
 }catch(e){show(errMsg(e));}};
load(collection[0]??blank('Request pertama'));
