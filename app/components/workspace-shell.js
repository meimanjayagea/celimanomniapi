'use strict';
const themeKey='celi-omniapi.theme';

function setTheme(theme){
 if(theme==='light'||theme==='dark')document.documentElement.dataset.theme=theme;
 else delete document.documentElement.dataset.theme;
 $('theme').value=theme;
}
let theme='system';
try{const stored=localStorage.getItem(themeKey);if(stored==='light'||stored==='dark')theme=stored;}catch{}
setTheme(theme);
$('theme').onchange=()=>{
 const next=$('theme').value;
 setTheme(next);
 try{localStorage.setItem(themeKey,next);}catch(e){show(errMsg(e));}
};
