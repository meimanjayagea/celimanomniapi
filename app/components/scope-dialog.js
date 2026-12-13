'use strict';
function scopeDialogContext(){
 const scope=workspace.scopes.find(item=>item.id===$('selectedScope').value);
 const mode=$('scopeAuth').value;
 return {source:scope,shared:true,auth:normalizeAuth(mode===scope.auth.mode?scope.auth:{mode})};
}
function showScopeSettings(){
 const scope=workspace.scopes.find(item=>item.id===$('selectedScope').value);
 $('scopeVars').value=scope.vars;
 $('scopeAuth').value=scope.auth.mode;
 $('scopeAuth').querySelector('option[value=inherit]').disabled=scope.parentId===null;
 $('scopeNotice').textContent='';
 $('scopeRename').value=scope.name;
 authFields('scopeUser','scopeSecret',scopeDialogContext());
}
function closeScopeDialog(){
 $('scopeUser').value='';$('scopeSecret').value='';
 $('scopeDialog').close();
}
$('manageScope').onclick=()=>{
 try{
  const root=$('collectionScope').value;
  const scopes=workspace.scopes.filter(item=>scopeTrail(workspace.scopes,item.id)[0].id===root);
  $('selectedScope').replaceChildren(...scopes.map(scope=>new Option(scope.parentId===null?scope.name:scopePath(scopes,scope.id),scope.id)));
  $('selectedScope').value=draftScope(workspace.scopes,$('folder').value);
  showScopeSettings();$('scopeDialog').showModal();
 }catch(e){show(errMsg(e));}
};
$('selectedScope').onchange=showScopeSettings;
$('scopeAuth').onchange=()=>authFields('scopeUser','scopeSecret',scopeDialogContext());
$('scopeDialog').addEventListener('close',()=>{$('scopeUser').value='';$('scopeSecret').value='';});
$('closeScope').onclick=closeScopeDialog;
$('saveScope').onclick=()=>{
 try{
  const context=scopeDialogContext();
  const vars=$('scopeVars').value;
  readProfileVars(vars);
  const scope={...context.source,vars,auth:context.auth};
  const scopes=workspace.scopes.map(item=>item.id===scope.id?scope:item);
  persist({...workspace,scopes});
  if(context.source.auth.mode!==context.auth.mode)sessionCredentials.delete(credentialKey({...context,auth:context.source.auth}));
  rememberCredentials(context,$('scopeUser').value,$('scopeSecret').value);
  closeScopeDialog();showVariableStatus();authUI();show('Pengaturan tersimpan.');
 }catch(e){$('scopeNotice').textContent=errMsg(e);}
};

$('renameScope').onclick=()=>{
 const id=$('selectedScope').value;
 const name=$('scopeRename').value.trim();
 if(!name){$('scopeNotice').textContent='Masukkan nama baru.';return;}
 const scope=workspace.scopes.find(s=>s.id===id);
 if(!scope)return;
 if(workspace.scopes.some(s=>s.id!==id&&s.parentId===scope.parentId&&s.name===name)){$('scopeNotice').textContent='Nama sudah dipakai.';return;}
 const scopes=workspace.scopes.map(s=>s.id===id?{...s,name}:s);
 persist({...workspace,scopes});
 renderCollection();collectionSelect($('collectionScope').value);
 $('scopeNotice').textContent='Nama diperbarui.';
};
