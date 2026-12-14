'use strict';

const publishedMocks=new Map();
let mockStatusRequest=0;

function previewText(root,text,tag='p'){
 const element=document.createElement(tag);
 element.textContent=text;
 root.append(element);
 return element;
}

function previewMarkdown(root,source){
 let code=null,list=null;
 for(const line of source.split(/\r?\n/)){
  if(line.startsWith('\x60\x60\x60')){
   if(code){previewText(root,code.join('\n'),'pre');code=null;}
   else code=[];
   list=null;
   continue;
  }
  if(code){code.push(line);continue;}
  const bullet=/^\s*[-*] (.*)$/.exec(line);
  if(bullet){
   list??=root.appendChild(document.createElement('ul'));
   previewText(list,bullet[1],'li');
   continue;
  }
  list=null;
  const heading=/^(#{1,6})\s+(.*)$/.exec(line);
  if(heading)previewText(root,heading[2],'h'+Math.min(6,heading[1].length+1));
  else if(line.trim())previewText(root,line);
 }
 if(code)previewText(root,code.join('\n'),'pre');
}

function previewDataset(root,{columns,rows}){
 previewText(root,rows.length+' baris · '+columns.length+' kolom');
 if(!columns.length)return;
 const table=document.createElement('table');
 table.setAttribute('aria-label','Data dataset');
 const heading=document.createElement('thead');
 const headerRow=document.createElement('tr');
 for(const column of columns)previewText(headerRow,column,'th').scope='col';
 heading.append(headerRow);
 const body=document.createElement('tbody');
 for(const record of rows.slice(0,30)){
  const row=document.createElement('tr');
  for(const column of columns){
   const value=Object.hasOwn(record,column)?record[column]:'';
   previewText(row,typeof value==='string'?value:JSON.stringify(value),'td');
  }
  body.append(row);
 }
 table.append(heading,body);
 root.append(table);
 if(rows.length>30)previewText(root,'Menampilkan 30 baris pertama.');
}

function previewMock(root,id,draftRoutes){
 const active=publishedMocks.get(id);
 $('resourceStop').hidden=!active;
 $('resourceRun').textContent=active?'Perbarui mock':'Jalankan mock';
 if(!active){
  previewText(root,'Mock belum berjalan.');
  for(const route of draftRoutes)previewText(root,route.method+' '+route.path+' · '+route.status);
  return;
 }
 const origin=location.origin+'/mocks/'+id;
 previewText(root,origin,'code');
 for(const route of active){
  const row=document.createElement('p');
  if(route.method==='GET'){
   const link=document.createElement('a');
   link.textContent=route.method+' '+route.path;
   link.href=origin+route.path;
   link.target='_blank';
   link.rel='noopener';
   row.append(link);
  }else row.textContent=route.method+' '+route.path;
  row.append(' · '+route.status);
  root.append(row);
 }
}

async function mockRequest(id,method,routes){
 const response=await fetch('/api/mocks/'+id,{
  method,headers:{'X-Celi-Token':token,'Content-Type':'application/json'},
  body:routes?JSON.stringify(routes):undefined
 });
 if(!response.ok)throw Error((await response.text()).trim());
 if(method==='GET')return response.json();
}

async function showMockStatus(id){
 const sequence=++mockStatusRequest;
 try{
  const {active,routes}=await mockRequest(id,'GET');
  if(sequence!==mockStatusRequest)return;
  if(active)publishedMocks.set(id,routes);
  else publishedMocks.delete(id);
  if(resourceKind==='mocks'&&resourceDraft?.id===id)renderAssetPreview();
 }catch(error){if(resourceKind==='mocks'&&resourceDraft?.id===id)resourceNotice(errMsg(error));}
}

async function renderAssetPreview(){
 if(!resourceDraft)return;
 const root=$('resourcePreviewContent');
 root.replaceChildren();
 const text=$('resourceText').value;
 try{
  switch(resourceKind){
   case 'documents':
    previewMarkdown(root,text);
    break;
   case 'specs':{
    const id=resourceDraft.id;
    const sameSpec=()=>resourceKind==='specs'&&resourceDraft?.id===id&&$('resourceText').value===text;
    try{
     const {operations}=await parseSpec(text);
     if(!sameSpec())break;
     root.replaceChildren();
     if(!operations.length)previewText(root,'Belum ada operasi HTTP.');
     for(const {method,route} of operations)previewText(root,method+' '+route,'p');
    }catch(error){
     if(sameSpec())previewText(root,errMsg(error));
    }
    break;
   }
   case 'mocks': previewMock(root,resourceDraft.id,mockRoutes(text));break;
   case 'datasets': previewDataset(root,parseDataset(text));break;
   case 'toolsets':{
    const tools=parseToolset(text);
    const select=$('resourceTool');
    const selected=select.value;
    select.replaceChildren(...tools.map(tool=>new Option(tool.name,tool.name)));
    const tool=tools.find(tool=>tool.name===selected)??tools[0];
    select.value=tool.name;
    previewText(root,tool.description);
    previewText(root,prettyJSON(tool.inputSchema),'pre');
    break;
   }
   case 'flows':
    renderFlowSteps(assetJSON(text));
    previewText(root,'Jalankan flow untuk melihat hasil tiap langkah.');
    break;
  }
 }catch(error){previewText(root,errMsg(error));}
}

$('resourceRun').onclick=async()=>{
 let item;
 try{
  item=currentAsset();
  const data=await validateAsset(item.kind,item.text);
  if(!isCurrentAsset(item))return;
  switch(item.kind){
   case 'specs':{
    const batch=collectionFromSpec(item.name,data);
    persistAsset(item);
    commitImport(batch);
    switchWorkspace('collections');
    break;
   }
   case 'mocks':
    persistAsset(item);
    await mockRequest(item.id,'POST',data);
    await showMockStatus(item.id);
    if(resourceDraft?.id===item.id)resourceNotice('Mock berjalan di loopback.');
    break;
   case 'toolsets':{
    const tool=data.find(tool=>tool.name===$('resourceTool').value);
    if(!tool)throw Error('Pilih tool yang akan diuji.');
    validateToolArguments(tool.inputSchema,assetJSON($('resourceToolArgs').value));
    const root=$('resourcePreviewContent');
    root.replaceChildren();
    previewText(root,prettyJSON(tool.response),'pre');
    resourceNotice('Tool mengembalikan respons dummy.');
    break;
   }
   case 'flows':
    await runFlow(item,data);
    break;
  }
 }catch(error){if(!item||isCurrentAsset(item))resourceNotice(errMsg(error));}
};

$('resourceStop').onclick=async()=>{
 if(resourceKind==='flows'){stopFlow();return;}
 const id=resourceDraft?.id;
 if(!id)return;
 try{
  await mockRequest(id,'DELETE');
  await showMockStatus(id);
  if(resourceDraft?.id===id)resourceNotice('Mock dihentikan.');
 }catch(error){resourceNotice(errMsg(error));}
};
