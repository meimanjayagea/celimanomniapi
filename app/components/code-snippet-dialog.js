'use strict';

let codeToCopy='';

function renderCodeSnippet(){
 codeToCopy='';
 $('codeNotice').textContent='';
 try{
  validateBulkEditors();
  codeToCopy=formatCodeSnippet(snippetRequest(request(),$('includeCodeCredentials').checked),$('codeLanguage').value);
 }catch(error){$('codeNotice').textContent=errMsg(error);}
 $('codeOutput').value=codeToCopy;
 $('copyCode').disabled=!codeToCopy;
}

$('codeSnippet').onclick=()=>{
 $('includeCodeCredentials').checked=false;
 renderCodeSnippet();
 $('codeDialog').showModal();
};
$('closeCode').onclick=()=>$('codeDialog').close();
$('codeLanguage').onchange=renderCodeSnippet;
$('includeCodeCredentials').onchange=renderCodeSnippet;
$('copyCode').onclick=async()=>{
 if(!codeToCopy)return;
 try{
  await navigator.clipboard.writeText(codeToCopy);
  $('codeNotice').textContent='Kode disalin.';
 }catch{
  $('codeOutput').select();
  $('codeNotice').textContent='Pilih salin melalui keyboard.';
 }
};
$('codeDialog').addEventListener('close',()=>{
 codeToCopy='';
 $('codeOutput').value='';
 $('includeCodeCredentials').checked=false;
});
