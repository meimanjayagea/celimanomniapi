'use strict';
let tabs=[];
let activeTabId=null;
function activeTab(){return tabs.find(tab=>tab.id===activeTabId);}
function newTab(request){
 return {id:uid(),request:request??blank(),result:null,display:'body',controller:null,pane:'params',dirty:false};
}
function openTab(request){
 const existing=tabs.find(t=>t.request?.id===request?.id);
 if(existing){activateTab(existing.id);return;}
 const tab=newTab(request);
 tabs.push(tab);
 activateTab(tab.id);
}
function activateTab(id){
 activeTabId=id;
 renderTabBar();
 const tab=activeTab();
 if(tab){
  loadIntoUI(tab.request);
  renderResult();
 }
}
function closeTab(id){
 const idx=tabs.findIndex(t=>t.id===id);
 if(idx<0)return;
 const tab=tabs[idx];
 if(tab.controller){tab.controller.abort();tab.controller=null;}
 tabs.splice(idx,1);
 if(!tabs.length){tabs.push(newTab());activeTabId=tabs[0].id;}
 else if(activeTabId===id){activeTabId=tabs[Math.min(idx,tabs.length-1)].id;}
 renderTabBar();
 const t=activeTab();
 if(t){loadIntoUI(t.request);renderResult();}
}
function renderTabBar(){
 const bar=$('reqTabBar');
 bar.replaceChildren();
 for(const tab of tabs){
  const item=document.createElement('div');
  item.className='req-tab'+(tab.id===activeTabId?' active':'');
  item.setAttribute('role','presentation');
  const btn=document.createElement('button');
  btn.className='tab-select';
  btn.setAttribute('role','tab');
  btn.setAttribute('aria-selected',tab.id===activeTabId?'true':'false');
  const req=tab.request;
  const methodEl=document.createElement('span');
  methodEl.className='tab-verb';
  methodEl.textContent=req?.method??'GET';
  methodEl.dataset.verb=req?.method??'GET';
  const nameEl=document.createElement('span');
  nameEl.className='tab-name';
  nameEl.textContent=(tab.dirty?'● ':'')+((req?.name&&req.name!=='Request baru')?req.name:(req?.url||'Request baru'));
  const close=document.createElement('button');
  close.className='tab-close';
  close.textContent='×';
  close.setAttribute('aria-label','Tutup tab '+(req?.name||'Request baru'));
  close.onclick=()=>closeTab(tab.id);
  btn.append(methodEl,nameEl);
  btn.onclick=()=>activateTab(tab.id);
  item.append(btn,close);
  bar.append(item);
 }
 const add=document.createElement('button');
 add.className='req-tab-add';
 add.textContent='+';
 add.setAttribute('aria-label','Tab baru');
 add.onclick=()=>openTab(blank());
 bar.append(add);
}
