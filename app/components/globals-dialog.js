'use strict';

let globalsDraft=[];

function renderGlobalsTable() {
 renderFieldTable('globalsRows',globalsDraft,()=>{},index=>{
  globalsDraft.splice(index,1);
  renderGlobalsTable();
 });
}

$('manageGlobals').onclick=()=>{
 globalsDraft=globalFields.map(row=>({...row}));
 if(!globalsDraft.length)globalsDraft.push(emptyField());
 $('globalsNotice').textContent='';
 renderGlobalsTable();
 $('globalsDialog').showModal();
};
$('closeGlobals').onclick=()=>$('globalsDialog').close();
$('addGlobal').onclick=()=>appendField(globalsDraft,renderGlobalsTable,'globalsRows');
$('saveGlobals').onclick=()=>{
 try{
  saveGlobalFields(globalsDraft);
  $('globalsDialog').close();
  showVariableStatus();
  show('Global Variables disimpan.');
 }catch(error){$('globalsNotice').textContent=errMsg(error);}
};
