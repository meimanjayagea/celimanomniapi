'use strict';

let resourceKind='collections';
let resourceDraft=null;
let resourceDirty=false;
let selectedEnvironment='';
let specPreviewTimer;
let resourceImportVersion=0;

function resourceNotice(text){$('resourceNotice').textContent=text;}

function workspaceItems(){
 return resourceKind==='environments'?workspace.profiles.items:workspaceAssets.filter(item=>item.kind===resourceKind);
}

function workspaceLabel(){
 return resourceKind==='environments'?'Environments':assetTypes[resourceKind].label;
}

function renderWorkspaceItems(){
 const selected=resourceKind==='environments'?selectedEnvironment:resourceDraft?.id;
 const filter=$('searchResources').value.trim().toLowerCase();
 const list=$('resourceList');
 list.replaceChildren();
 for(const item of workspaceItems()){
  if(!item.name.toLowerCase().includes(filter))continue;
  const button=document.createElement('button');
  button.textContent=item.name;
  if(item.id===selected)button.setAttribute('aria-current','true');
  button.onclick=()=>openWorkspaceItem(item);
  list.append(button);
 }
}

function canLeaveResource(){
 return !resourceDirty||confirm('Buang perubahan item yang belum disimpan?');
}

function switchWorkspace(kind){
 if(resourceKind===kind||!canLeaveResource())return;
 stopFlow();
 resourceKind=kind;
 resourceDraft=null;
 resourceDirty=false;
 $('collectionSidebar').hidden=kind!=='collections';
 $('requestWorkbench').hidden=kind!=='collections';
 $('resourceSidebar').hidden=kind==='collections';
 $('resourceWorkbench').hidden=kind==='collections';
 for(const button of $('workspaceNavigation').querySelectorAll('button')){
  if(button.dataset.workspace===kind)button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 }
 if(kind==='collections')return;
 $('searchResources').value='';
 $('resourceListHeading').textContent=workspaceLabel();
 $('importResource').hidden=kind==='environments';
 $('resourceFile').accept=assetTypes[kind]?.accept??'';
 openWorkspaceItem(workspaceItems()[0]);
}

function openWorkspaceItem(item){
 if(!canLeaveResource())return;
 stopFlow();
 resourceDirty=false;
 resourceNotice('');
 const environment=resourceKind==='environments';
 $('resourceHeading').textContent=item?.name??workspaceLabel();
 $('resourceEmpty').hidden=!!item;
 $('resourceEmptyText').textContent='Belum ada item di '+workspaceLabel()+'.';
 $('environmentWorkbench').hidden=!environment||!item;
 $('resourceActions').hidden=environment||!item;
 $('resourceEditor').hidden=environment||!item;
 if(environment){
  selectedEnvironment=item?.id??'';
  if(item){
   const active=workspace.profiles.active===item.id;
   $('workspaceEnvironmentVars').textContent=item.vars||'Belum ada variabel.';
   $('useWorkspaceEnvironment').textContent=active?'Nonaktifkan':'Aktifkan';
  }
 }else{
  resourceDraft=item??null;
  if(item){
   const config=assetTypes[resourceKind];
   const saved=workspaceAssets.some(entry=>entry.id===item.id);
   $('resourceName').value=item.name;
   $('resourceText').value=item.text;
   $('resourceTextLabel').textContent=config.source;
   $('resourcePreviewTitle').textContent=config.preview;
   $('resourceRun').textContent=config.action??'';
   $('resourceRun').disabled=false;
   $('resourceRun').hidden=!config.action;
   $('resourceStop').hidden=true;
   $('deleteResource').disabled=!saved;
   $('resourceToolArgs').value='{}';
   $('resourceToolInput').hidden=resourceKind!=='toolsets';
   $('flowBuilder').hidden=resourceKind!=='flows';
   $('resourceSource').hidden=resourceKind==='flows';
   renderAssetPreview();
   if(resourceKind==='mocks')showMockStatus(item.id);
  }
 }
 renderWorkspaceItems();
}

function startWorkspaceItem(){
 if(!canLeaveResource())return;
 if(resourceKind==='environments'){
  openProfile('');
  $('envDialog').showModal();
  $('envName').focus();
  return;
 }
 resourceDirty=false;
 const {name,initial}=assetTypes[resourceKind];
 openWorkspaceItem({id:uid(),kind:resourceKind,name,text:initial});
 $('resourceName').select();
}

function currentAsset(){
 const name=$('resourceName').value.trim();
 if(!resourceDraft||!name)throw Error('Isi nama item.');
 return {...resourceDraft,name,text:$('resourceText').value};
}

function isCurrentAsset(item){
 return resourceDraft?.id===item.id&&$('resourceName').value.trim()===item.name&&$('resourceText').value===item.text;
}

function persistAsset(item){
 const next=workspaceAssets.filter(other=>other.id!==item.id);
 const index=workspaceAssets.findIndex(other=>other.id===item.id);
 next.splice(index<0?next.length:index,0,item);
 saveWorkspaceAssets(next);
 if(isCurrentAsset(item)){
  resourceDraft=item;
  resourceDirty=false;
  $('resourceHeading').textContent=item.name;
  $('deleteResource').disabled=false;
 }
 renderWorkspaceItems();
}

function refreshResourceEnvironments(){
 if(resourceKind!=='environments')return;
 const items=workspace.profiles.items;
 openWorkspaceItem(items.find(item=>item.id===workspace.profiles.active)??items.find(item=>item.id===selectedEnvironment)??items[0]);
}

for(const button of $('workspaceNavigation').querySelectorAll('button')){
 button.onclick=()=>switchWorkspace(button.dataset.workspace);
}
$('searchResources').oninput=renderWorkspaceItems;
$('newResource').onclick=startWorkspaceItem;
$('createResource').onclick=startWorkspaceItem;
$('resourceName').oninput=()=>{resourceDirty=true;};
$('resourceText').oninput=()=>{
 resourceDirty=true;
 clearTimeout(specPreviewTimer);
 if(resourceKind==='specs'){
  const id=resourceDraft?.id;
  specPreviewTimer=setTimeout(()=>{if(resourceDraft?.id===id)renderAssetPreview();},220);
 }else renderAssetPreview();
};
$('resourceTool').onchange=()=>renderAssetPreview();
$('editWorkspaceEnvironment').onclick=()=>{openProfile(selectedEnvironment);$('envDialog').showModal();$('envName').focus();};
$('useWorkspaceEnvironment').onclick=()=>{
 try{
  const {profiles}=workspace;
  saveProfiles({...profiles,active:profiles.active===selectedEnvironment?'':selectedEnvironment});
 }catch(error){resourceNotice(errMsg(error));}
};
$('saveResource').onclick=async()=>{
 let item;
 try{
  item=currentAsset();
  await validateAsset(item.kind,item.text);
  if(!isCurrentAsset(item))return;
  persistAsset(item);
  resourceNotice('Disimpan lokal.');
 }catch(error){if(!item||isCurrentAsset(item))resourceNotice(errMsg(error));}
};
$('deleteResource').onclick=async()=>{
 const item=resourceDraft;
 if(!item||!confirm('Hapus '+item.name+'?'))return;
 try{
  if(item.kind==='mocks')await mockRequest(item.id,'DELETE');
  saveWorkspaceAssets(workspaceAssets.filter(entry=>entry.id!==item.id));
  if(resourceDraft?.id!==item.id)return;
  resourceDirty=false;
  openWorkspaceItem(workspaceItems()[0]);
  resourceNotice('Item dihapus.');
 }catch(error){resourceNotice(errMsg(error));}
};
$('exportResource').onclick=async()=>{
 try{
  const item=currentAsset();
  const parsed=await validateAsset(item.kind,item.text);
  if(!isCurrentAsset(item))return;
  const extension=parsed?.format??assetTypes[item.kind].extension;
  const safeName=item.name.replace(/[<>:"/\\|?*\x00-\x1F]/g,'-').replace(/[ .]+$/g,'')||item.kind;
  download(item.text,'text/plain',safeName+'.'+extension);
 }catch(error){resourceNotice(errMsg(error));}
};
$('importResource').onclick=()=>$('resourceFile').click();
$('resourceFile').onchange=async()=>{
 const file=$('resourceFile').files[0];
 $('resourceFile').value='';
 if(!file||!canLeaveResource())return;
 const kind=resourceKind;
 const draft=resourceDraft;
 const nameAtStart=$('resourceName').value;
 const textAtStart=$('resourceText').value;
 const version=++resourceImportVersion;
 const isCurrent=()=>resourceKind===kind&&resourceDraft===draft&&resourceImportVersion===version&&
  $('resourceName').value===nameAtStart&&$('resourceText').value===textAtStart;
 try{
  if(file.size>2*1024*1024)throw Error('Ukuran file melebihi 2 MiB.');
  const text=(await file.text()).replace(/^\uFEFF/,'');
  if(!isCurrent())return;
  const item={id:uid(),kind,name:file.name.replace(/\.[^.]+$/,'').slice(0,80)||assetTypes[kind].name,text};
  await validateAsset(kind,text);
  if(!isCurrent())return;
  persistAsset(item);
  resourceDirty=false;
  openWorkspaceItem(item);
  resourceNotice('File diimpor.');
 }catch(error){if(isCurrent())resourceNotice(errMsg(error));}
};

$('newCollection').onclick=()=>{
 $('collectionName').value='';
 $('newCollectionNotice').textContent='';
 $('newCollectionDialog').showModal();
};
$('closeNewCollection').onclick=()=>$('newCollectionDialog').close();
$('newCollectionForm').onsubmit=event=>{
 event.preventDefault();
 const name=$('collectionName').value.trim();
 try{
  if(!name)throw Error('Isi nama koleksi.');
  if(workspace.scopes.some(scope=>scope.parentId===null&&scope.name.toLowerCase()===name.toLowerCase()))throw Error('Nama koleksi sudah dipakai.');
  const scope=newScope(name);
  persist({...workspace,scopes:[...workspace.scopes,scope]});
  $('newCollectionDialog').close();
  openTab({...blank(),scopeId:scope.id,auth:{mode:'inherit'}});
  show('Koleksi dibuat.');
 }catch(error){$('newCollectionNotice').textContent=errMsg(error);}
};
