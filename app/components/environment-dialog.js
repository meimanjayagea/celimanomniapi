'use strict';
let editingProfile='';

function renderEnvironments(){
 const {profiles}=workspace;
 const select=$('environment');
 const available=profiles.items.filter(x=>!x.collectionId||x.collectionId===$('collectionScope').value);
 select.replaceChildren(new Option('Tanpa environment',''),...available.map(x=>new Option(x.name,x.id)));
 select.value=available.some(x=>x.id===profiles.active)?profiles.active:'';
 showVariableStatus();
}
function saveProfiles(next){
 persist({...workspace,profiles:next});
 renderEnvironments();
 refreshResourceEnvironments();
}
function openProfile(id){
 const profile=workspace.profiles.items.find(x=>x.id===id);
 editingProfile=profile?.id??'';
 $('envName').value=profile?.name??'';
 $('envVars').value=profile?.vars??'';
 $('deleteEnv').disabled=!profile;
 $('envNotice').textContent='';
}

$('environment').onchange=()=>{
 const {profiles}=workspace;
 try{saveProfiles({...profiles,active:$('environment').value});}catch(e){renderEnvironments();show(errMsg(e));}
};
$('manageEnv').onclick=()=>{openProfile($('environment').value);$('envDialog').showModal();$('envName').focus();};
$('closeEnv').onclick=()=>$('envDialog').close();
$('newEnv').onclick=()=>{openProfile('');$('envName').focus();};
$('deleteEnv').onclick=()=>{
 const {profiles}=workspace;
 const profile=profiles.items.find(x=>x.id===editingProfile);
 if(!profile||!confirm('Hapus profil '+profile.name+'?'))return;
 try{
  saveProfiles({active:profiles.active===profile.id?'':profiles.active,items:profiles.items.filter(x=>x.id!==profile.id)});
  $('envDialog').close();
 }catch(e){$('envNotice').textContent=errMsg(e);}
};
$('saveEnv').onclick=()=>{
 try{
  const {profiles}=workspace;
  const name=$('envName').value.trim();
  if(!name)throw Error('Masukkan nama profil.');
  const original=profiles.items.find(x=>x.id===editingProfile);
  if(profiles.items.some(x=>x.id!==editingProfile&&x.collectionId===original?.collectionId&&x.name.toLowerCase()===name.toLowerCase()))throw Error('Nama profil sudah dipakai.');
  const vars=$('envVars').value;
  readProfileVars(vars);
  const profile={...original,id:editingProfile||uid(),name,vars};
  const items=editingProfile?profiles.items.map(x=>x.id===editingProfile?profile:x):[...profiles.items,profile];
  saveProfiles({active:profile.id,items});
  $('envDialog').close();
 }catch(e){$('envNotice').textContent=errMsg(e);}
};
