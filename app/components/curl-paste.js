'use strict';

function openCurlDraft(parsed){
 validateBulkEditors();
 const previous=request();
 const tab=activeTab();
 const {url,method,body,headerRows,auth,timeout,notices}=parsed;
 const draft={
  ...blank('Request cURL'),scopeId:previous.scopeId,url,method,body,headerRows,auth:{mode:auth.mode},timeout
 };
 rememberCredentials({auth:draft.auth,source:draft,shared:false},auth.user,auth.secret);
 const working=tab.controller||workspace.requests.some(item=>item.id===previous.id)||
  previous.url||previous.body||previous.headerRows.length||previous.env||previous.assertions||
  previous.preScript||previous.postScript||!['none','inherit'].includes(previous.auth.mode);
 if(working){
  tab.request=previous;
  openTab(draft);
 }else{
  tab.result=null;
  tab.display='body';
  tab.pane='params';
  loadIntoUI(draft);
  renderResult();
 }
 $('url').focus();
 show(['cURL diimpor sebagai draft. Klik Kirim untuk menjalankannya.',...notices].join(' '));
}

$('url').addEventListener('paste',event=>{
 const command=curlCommand(event.clipboardData?.getData('text/plain')??'');
 if(!curlExecutable.test(command))return;
 event.preventDefault();
 try{openCurlDraft(parseCurl(command));}
 catch(error){show(errMsg(error));}
});
