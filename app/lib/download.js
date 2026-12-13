'use strict';
function download(content,type,name){
 const href=URL.createObjectURL(new Blob([content],{type}));
 const anchor=document.createElement('a');anchor.href=href;anchor.download=name;anchor.click();
 setTimeout(()=>URL.revokeObjectURL(href),1000);
}
