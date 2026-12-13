'use strict';
const collapsedFolders=new Set();

function renderCollection(){
 const list=$('collection');list.replaceChildren();
 const active=activeTab()?.request;
 const filter=$('search').value.trim().toLowerCase();
 const renderScope=(scope,parentMatches=false)=>{
  const matches=parentMatches||!filter||scope.name.toLowerCase().includes(filter);
  const children=document.createElement('div');children.className='folder-items';
  for(const child of workspace.scopes.filter(item=>item.parentId===scope.id)){
   const entry=renderScope(child,matches);
   if(entry)children.append(entry);
  }
  const path=scopePath(workspace.scopes,scope.id);
  const prefix=path+' / ';
  for(const d of workspace.requests.filter(item=>item.scopeId===scope.id)){
   if(!matches&&!(d.name+' '+d.method).toLowerCase().includes(filter))continue;
   const b=document.createElement('button');b.className='entry'+(d.id===active?.id?' current':'');
   const m=document.createElement('span');m.className='verb'+(d.method==='GET'?'':' write');m.textContent=d.method;m.dataset.verb=d.method;
   const name=document.createElement('span');name.textContent=path&&d.name.startsWith(prefix)?d.name.slice(prefix.length):d.name;
   b.append(m,name);b.onclick=()=>load(d);children.append(b);
  }
  if(!matches&&!children.children.length)return null;
  const node=document.createElement('details');node.className='collection-folder';
  node.open=!!filter||!collapsedFolders.has(scope.id);
  node.addEventListener('toggle',()=>{
   if(!node.isConnected||$('search').value.trim())return;
   if(node.open)collapsedFolders.delete(scope.id);
   else collapsedFolders.add(scope.id);
  });
  const label=document.createElement('summary');label.textContent=scope.name;
  node.append(label,children);
  return node;
 };
 for(const scope of workspace.scopes.filter(item=>item.parentId===null)){
  const group=renderScope(scope);
  if(group)list.append(group);
 }
}

$('search').oninput=renderCollection;
