'use strict';

let queryTable=[];
let headerTable=[];
let pathValues={};

function fieldInput(name,value,onInput,placeholder='') {
 const input=document.createElement('input');
 input.setAttribute('aria-label',name);
 input.value=value;
 input.placeholder=placeholder;
 input.spellcheck=false;
 input.autocomplete='off';
 input.oninput=()=>onInput(input.value);
 return input;
}

function renderFieldTable(id,entries,onChange,onRemove) {
 const body=$(id);
 body.replaceChildren();
 for(const [index,entry] of entries.entries()){
  const row=document.createElement('tr');
  row.className=entry.enabled?'':'field-off';
  const toggle=document.createElement('input');
  toggle.type='checkbox';
  toggle.checked=entry.enabled;
  toggle.setAttribute('aria-label','Aktifkan baris '+(index+1));
  toggle.onchange=()=>{
   entry.enabled=toggle.checked;
   row.className=entry.enabled?'':'field-off';
   onChange();
  };
  const toggleCell=document.createElement('td');
  toggleCell.append(toggle);
  row.append(toggleCell);
  for(const [field,label] of [['key','Key'],['value','Value'],['description','Description']]){
   const cell=document.createElement('td');
   cell.append(fieldInput(label+' '+(index+1),entry[field],value=>{entry[field]=value;onChange();},label));
   row.append(cell);
  }
  const removeCell=document.createElement('td');
  const remove=document.createElement('button');
  remove.className='field-remove';
  remove.textContent='×';
  remove.setAttribute('aria-label','Hapus baris '+(index+1));
  remove.onclick=()=>onRemove(index);
  removeCell.append(remove);
  row.append(removeCell);
  body.append(row);
 }
}

function appendField(entries,render,id) {
 if(entries.length>=fieldLimit)return;
 entries.push(emptyField());
 render();
 $(id).querySelector('tr:last-child td:nth-child(2) input')?.focus();
}

function syncURLFromQuery() {
 $('url').value=withQueryFields($('url').value,queryTable);
 updateURLStatus();
}

function renderQueryTable() {
 renderFieldTable('queryRows',queryTable,syncURLFromQuery,index=>{
  queryTable.splice(index,1);
  syncURLFromQuery();
  renderQueryTable();
 });
}

function renderHeaderTable() {
 renderFieldTable('headerRows',headerTable,()=>{},index=>{
  headerTable.splice(index,1);
  renderHeaderTable();
 });
}

function syncQueryFromURL(previous=queryTable) {
 const current=mergeFieldDetails(queryFields($('url').value),previous.filter(row=>row.enabled&&row.key));
 const merged=[];
 let index=0;
 for(const existing of previous){
  if(!existing.key&&!existing.value&&!existing.description)continue;
  if(!existing.enabled||!existing.key){merged.push(existing);continue;}
  if(index<current.length)merged.push(current[index++]);
 }
 queryTable=[...merged,...current.slice(index)];
 if(!queryTable.length)queryTable.push(emptyField());
 renderQueryTable();
 queryBulk.refresh();
}

function connectBulkEditor(prefix,section,add,read,apply) {
 const headers=section==='Headers';
 const button=$(prefix+'BulkToggle');
 const editor=$(prefix+'BulkPanel');
 const table=$(prefix+'TablePanel');
 const text=$(prefix+'BulkText');
 const error=$(prefix+'BulkError');
 const messagePrefix='Bulk Edit '+section+' · ';
 let previous=[];
 function setMode(bulk){
  editor.hidden=!bulk;
  table.hidden=bulk;
  $(add).hidden=bulk;
  button.textContent=bulk?'Kembali ke tabel':'Bulk Edit';
  button.setAttribute('aria-expanded',String(bulk));
 }
 function clearError(){
  const notice=$('notice');
  if(notice.textContent?.startsWith(messagePrefix))notice.textContent='';
  error.textContent='';
  text.setAttribute('aria-invalid','false');
 }
 function refresh(){
  if(editor.hidden)return;
  previous=read();
  if(!error.textContent)text.value=formatBulkFields(previous,headers);
 }
 button.onclick=()=>{
  if(editor.hidden){
   setMode(true);
   refresh();
   text.focus();
  }else if(error.textContent){
   text.focus();
  }else{
   setMode(false);
  }
 };
 text.oninput=()=>{
  try{
   const entries=mergeFieldDetails(parseBulkFields(text.value,headers),previous,headers);
   clearError();
   apply(entries);
  }catch(err){
   error.textContent=errMsg(err);
   text.setAttribute('aria-invalid','true');
  }
 };
 return {
  refresh,
  reset(){setMode(false);clearError();text.value='';previous=[];},
  validate(){if(error.textContent)throw Error(messagePrefix+error.textContent);}
 };
}

const queryBulk=connectBulkEditor('query','Params','addQuery',()=>queryTable,entries=>{
 const url=withQueryFields($('url').value,entries);
 queryTable=entries.length?entries:[emptyField()];
 $('url').value=url;
 renderQueryTable();
 updateURLStatus();
});
const headerBulk=connectBulkEditor('header','Headers','addHeader',()=>headerTable,entries=>{
 headerTable=entries.length?entries:[emptyField()];
 renderHeaderTable();
});

function validateBulkEditors() {
 queryBulk.validate();
 headerBulk.validate();
}

function renderPathFields() {
 const names=pathVariableNames($('url').value);
 $('pathVariables').hidden=!names.length;
 $('pathRows').replaceChildren();
 for(const name of names){
  const row=document.createElement('tr');
  const key=document.createElement('th');
  key.scope='row';
  key.textContent=name;
  const value=document.createElement('td');
  value.append(fieldInput('Path '+name,Object.hasOwn(pathValues,name)?pathValues[name]:'',value=>{
   pathValues={...pathValues,[name]:value};
   updateURLStatus();
  },name));
  row.append(key,value);
  $('pathRows').append(row);
 }
 renderPathPreview();
}

function renderPathPreview() {
 const url=$('url').value;
 const resolved=withPathVariables(url,pathValues,value=>value);
 $('pathPreview').textContent=resolved===url?'':resolved;
}

function loadFieldTables(draft) {
 queryBulk.reset();
 headerBulk.reset();
 queryTable=normalizeFields(draft.queryRows);
 if(draft.params){
  const legacy=pairs(draft.params,'=').map(([key,value])=>({...emptyField(),key,value}));
  $('url').value=withQueryFields(draft.url,[...queryFields(draft.url),...legacy]);
 }
 syncQueryFromURL(queryTable);
 pathValues=normalizePathValues(draft.pathValues);
 headerTable=Array.isArray(draft.headerRows)?normalizeFields(draft.headerRows)
  :pairs(draft.headers,':').map(([key,value])=>({...emptyField(),key,value}));
 if(!headerTable.length)headerTable.push(emptyField());
 renderHeaderTable();
 renderPathFields();
}

$('addQuery').onclick=()=>appendField(queryTable,renderQueryTable,'queryRows');
$('addHeader').onclick=()=>appendField(headerTable,renderHeaderTable,'headerRows');
