'use strict';

const curlExecutable=/^curl(?:\.exe)?(?:\s|$)/i;

function curlCommand(text){
 const fenced=/^\s*\x60{3}[^\r\n]*\r?\n([\s\S]*?)\r?\n\x60{3}\s*$/.exec(text);
 return (fenced?.[1]??text).trim().replace(/^\$\s+(?=curl\b)/i,'');
}

function cmdCurlWords(command){
 let literal=false;
 let expanded='';
 for(let i=0;i<command.length;i++){
  const char=command[i];
  if(char==='^'&&!literal){
   const next=command[++i];
   if(next===undefined)throw Error('Kelanjutan baris CMD belum lengkap.');
   if(next==='\r'&&command[i+1]==='\n'){i++;continue;}
   if(next!=='\n')expanded+=next;
   continue;
  }
  if(char==='"')literal=!literal;
  expanded+=char;
 }
 const words=[];
 let quoted=false,started=false,word='';
 for(let i=0;i<expanded.length;i++){
  const char=expanded[i];
  if(char==='\\'){
   let end=i;
   while(expanded[end]==='\\')end++;
   const slashes=end-i;
   started=true;
   if(expanded[end]==='"'){
    word+='\\'.repeat(Math.floor(slashes/2));
    if(slashes%2)word+='"';
    else quoted=!quoted;
    i=end;
   }else{
    word+='\\'.repeat(slashes);
    i=end-1;
   }
  }else if(char==='"'){quoted=!quoted;started=true;}
  else if(!quoted&&/\s/.test(char)){
   if(started){words.push(word);word='';started=false;}
  }else{word+=char;started=true;}
 }
 if(quoted)throw Error('Tanda kutip ganda CMD belum ditutup.');
 if(started)words.push(word);
 return words;
}

function curlShellWords(command){
 if(/(?:^|\s)\^"|\^\r?\n/.test(command))return cmdCurlWords(command);
 const powershell=/\x60(?:\r?\n|["\x60])/.test(command)||(/^curl\.exe\b/i.test(command)&&/[^']''[^']/.test(command));
 const escape=powershell?'\x60':'\\';
 const escapes={n:'\n',r:'\r',t:'\t',b:'\b',f:'\f',v:'\v',a:'\x07',e:'\x1b','0':'\0'};
 const words=[];
 let word='',quote='',started=false,ansi=false;
 for(let i=0;i<command.length;i++){
  const char=command[i],next=command[i+1];
  if(quote===char){
   if(powershell&&char==="'"&&next==="'"){word+=char;i++;}
   else{quote='';ansi=false;}
   continue;
  }
  if(!quote&&char==='$'&&next==="'"&&!powershell){
   quote="'";ansi=true;started=true;i++;continue;
  }
  if(!quote&&(char==="'"||char==='"')){quote=char;started=true;continue;}
  if(char===escape&&(quote!=="'"||ansi)){
   if(next===undefined)throw Error('Kelanjutan baris cURL belum lengkap.');
   if(next==='\n'||(next==='\r'&&command[i+2]==='\n')){
    i+=next==='\n'?1:2;
    continue;
   }
   if(ansi&&/[xuU]/.test(next)){
    const length={x:2,u:4,U:8}[next];
    const digits=command.slice(i+2,i+2+length);
    if(digits.length!==length||!/^[\da-f]+$/i.test(digits))throw Error('Escape heksadesimal cURL tidak valid.');
    const code=Number.parseInt(digits,16);
    if(code>0x10ffff||(code>=0xd800&&code<=0xdfff))throw Error('Karakter Unicode cURL tidak valid.');
    word+=String.fromCodePoint(code);started=true;i+=length+1;continue;
   }
   if(quote==='"'&&!powershell&&!/["\\$\x60]/.test(next)){
    word+=char;started=true;continue;
   }
   word+=(ansi||(powershell&&quote==='"'))?(escapes[next]??next):next;
   started=true;i++;continue;
  }
  if(!quote&&/\s/.test(char)){
   if(started){words.push(word);word='';started=false;}
   continue;
  }
  if(!quote&&!started&&char==='#'){
   while(i+1<command.length&&command[i+1]!=='\n')i++;
   continue;
  }
  if(!quote&&/^[|;<>]$/.test(char))throw Error('Paste satu perintah cURL tanpa operator shell.');
  word+=char;started=true;
 }
 if(quote)throw Error('Tanda kutip cURL belum ditutup.');
 if(started)words.push(word);
 return words;
}

const curlShortFlags={
 H:'header',X:'request',d:'data',F:'form',u:'user',b:'cookie',A:'user-agent',e:'referer',m:'max-time',
 G:'get',I:'head',j:'junk-session-cookies',g:'globoff',L:'location',s:'silent',S:'show-error',v:'verbose',
 f:'fail',i:'include',N:'no-buffer',o:'output',O:'remote-name'
};
const curlValueFlags=new Set([
 'header','request','url','data','data-ascii','data-raw','data-binary','data-urlencode','url-query','json',
 'form','form-string','user','oauth2-bearer','cookie','user-agent','referer','max-time','connect-timeout','output'
]);
const curlNeutralFlags=new Set([
 'basic','globoff','compressed','silent','show-error','verbose','fail','fail-with-body','include',
 'no-buffer','junk-session-cookies','remote-name','disable','no-progress-meter','progress-bar'
]);

function curlArguments(words){
 const args=[];
 let positional=false;
 for(let index=1;index<words.length;index++){
  const word=words[index];
  if(!positional&&word==='--'){positional=true;continue;}
  if(positional||!word.startsWith('-')||word==='-'){args.push(['url',word]);continue;}
  if(word.startsWith('--')){
   const equals=word.indexOf('=');
   const flag=equals<0?word.slice(2):word.slice(2,equals);
   const value=curlValueFlags.has(flag)?(equals<0?words[++index]:word.slice(equals+1)):undefined;
   if((curlValueFlags.has(flag)&&value===undefined)||(!curlValueFlags.has(flag)&&equals>=0)){
    throw Error('Periksa nilai opsi '+curlFlagLabel(flag)+'.');
   }
   args.push([flag,value]);
   continue;
  }
  for(let i=1;i<word.length;i++){
   const flag=curlShortFlags[word[i]];
   if(!flag)throw Error('Opsi singkat cURL belum didukung.');
   if(curlValueFlags.has(flag)){
    const value=word.slice(i+1)||words[++index];
    if(value===undefined)throw Error('Isi nilai opsi '+curlFlagLabel(flag)+'.');
    args.push([flag,value]);
    break;
   }
   args.push([flag]);
  }
 }
 return args;
}

function curlFlagLabel(flag){
 return /^[a-z][a-z\d-]{0,35}$/.test(flag)?'--'+flag:'cURL';
}

function encodedCurlData(value){
 const separator=value.indexOf('=');
 if(separator>=0){
  const name=value.slice(0,separator);
  return (name?name+'=':'')+encodeURIComponent(value.slice(separator+1));
 }
 if(value.includes('@'))throw Error('Referensi file cURL perlu diisi sebagai data inline.');
 return encodeURIComponent(value);
}

function curlUser(value){
 const colon=value.indexOf(':');
 return {mode:'basic',user:colon<0?value:value.slice(0,colon),secret:colon<0?'':value.slice(colon+1)};
}

function curlAuthHeader(headers){
 const matches=headers.filter(row=>row.key.toLowerCase()==='authorization');
 if(matches.length!==1)return;
 const match=/^(Bearer|Basic)\s+(.+)$/i.exec(matches[0].value);
 if(!match)return;
 if(match[1].toLowerCase()==='bearer')return {mode:'bearer',user:'',secret:match[2]};
 try{
  const bytes=Uint8Array.from(atob(match[2]),char=>char.charCodeAt(0));
  const decoded=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  if(decoded.includes(':')&&!/[\r\n]/.test(decoded))return curlUser(decoded);
 }catch{}
}

function curlMultipart(fields){
 const boundary='celi-'+uid().replace(/-/g,'');
 const body=fields.map(({key,value,contentType})=>
  '--'+boundary+'\r\nContent-Disposition: form-data; name="'+key.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"\r\n'+
  (contentType?'Content-Type: '+contentType+'\r\n':'')+'\r\n'+value+'\r\n'
 ).join('')+'--'+boundary+'--\r\n';
 return {body,contentType:'multipart/form-data; boundary='+boundary};
}

function curlFormField(flag,value){
 const i=value.indexOf('=');
 if(i<1||/[\r\n\0]/.test(value.slice(0,i)))throw Error('Gunakan field form cURL dengan format nama=nilai.');
 const key=value.slice(0,i);
 const field=value.slice(i+1);
 if(flag==='form-string')return {key,value:field};
 const match=/^([\s\S]*?)(?:;type=([^;\r\n]+))?$/.exec(field);
 if(/^[@<]/.test(field)||/;(?:filename|headers|encoder)=/i.test(field)){
  throw Error('Impor form cURL mendukung nilai inline. Pilih isi file secara terpisah.');
 }
 return {key,value:match[1],contentType:match[2]};
}

function checkedCurlURL(target){
 if(!target||/\s/.test(target.replace(/\{\{\s*[\w.-]+\s*\}\}/g,''))){
  throw Error('cURL harus berisi satu URL HTTP(S) yang valid.');
 }
 let url=target;
 if(!/^(?:[a-z][a-z\d+.-]*:\/\/|\{\{)/i.test(url))url='http://'+url;
 let parsed;
 try{
  parsed=new URL(url.replace(/\{\{\s*[\w.-]+\s*\}\}/g,(_match,offset)=>offset===0?'https://example.invalid':'celi-var'));
 }catch{throw Error('URL cURL tidak valid.');}
 if(!['http:','https:'].includes(parsed.protocol)||!parsed.hostname)throw Error('Hanya URL HTTP(S) yang dapat diimpor dari cURL.');
 if(!parsed.username&&!parsed.password)return {url};
 try{
  const auth={mode:'basic',user:decodeURIComponent(parsed.username),secret:decodeURIComponent(parsed.password)};
  return {url:url.replace(/^(https?:\/\/)[^/?#]*@/i,'$1'),auth};
 }catch{throw Error('Kredensial pada URL cURL tidak valid.');}
}

function parseCurl(command){
 if(command.length>2*1024*1024)throw Error('Teks cURL melebihi 2 MiB.');
 const args=curlArguments(curlShellWords(command));
 const headers=[],data=[],query=[],form=[],targets=[],notices=[];
 let method='',get=false,head=false,json=false,userAuth,timeout=15;
 const header=(key,value)=>{
  const name=key.trim();
  if(!headerNamePattern.test(name)||/[\r\n\0]/.test(value))throw Error('Header cURL tidak valid.');
  headers.push({...emptyField(),key:name,value});
 };
 const defaultHeader=(name,value)=>{
  if(!headers.some(row=>row.key.toLowerCase()===name.toLowerCase()))header(name,value);
 };
 for(const [flag,value] of args){
  if(curlNeutralFlags.has(flag))continue;
  switch(flag){
   case 'url': targets.push(value);break;
   case 'request': method=value.trim().toUpperCase();break;
   case 'get': get=true;break;
   case 'head': head=true;break;
   case 'header':{
    const colon=value.indexOf(':');
    if(colon>=1)header(value.slice(0,colon),value.slice(colon+1).trim());
    else if(value.endsWith(';'))header(value.slice(0,-1),'');
    else throw Error('Gunakan format Nama: nilai untuk header cURL.');
    break;
   }
   case 'cookie':
    if(!value.includes('='))throw Error('Cookie cURL harus berupa nilai inline, misalnya nama=nilai.');
    header('Cookie',value);break;
   case 'referer': header('Referer',value);break;
   case 'user-agent': header('User-Agent',value);break;
   case 'user': userAuth=curlUser(value);break;
   case 'oauth2-bearer': userAuth={mode:'bearer',user:'',secret:value};break;
   case 'max-time':{
    const seconds=Number(value);
    if(!Number.isFinite(seconds)||seconds<0||!value.trim())throw Error('Nilai --max-time tidak valid.');
    timeout=seconds===0?60:Math.min(60,Math.ceil(seconds));
    if(timeout!==seconds)notices.push('Timeout disesuaikan ke '+timeout+' detik.');
    break;
   }
   case 'location':
   case 'connect-timeout':
   case 'output':
    notices.push('Pengaturan '+curlFlagLabel(flag)+' tidak diterapkan.');break;
   case 'url-query': query.push(value.startsWith('+')?value.slice(1):encodedCurlData(value));break;
   case 'data-urlencode': data.push(encodedCurlData(value));break;
   case 'form':
   case 'form-string': form.push(curlFormField(flag,value));break;
   case 'json':
   case 'data':
   case 'data-ascii':
   case 'data-binary':
   case 'data-raw':
    if(flag!=='data-raw'&&value.startsWith('@'))throw Error('Referensi file cURL perlu diisi sebagai data inline.');
    if(flag==='json')json=true;
    data.push(value);
    break;
   default: throw Error('Opsi '+curlFlagLabel(flag)+' belum didukung untuk impor cURL.');
  }
 }
 if(targets.length!==1)throw Error('Paste satu perintah cURL dengan satu URL.');
 const target=checkedCurlURL(targets[0]);
 if(form.length&&(data.length||get||head))throw Error('Pisahkan form multipart dari opsi query atau body cURL lainnya.');
 if(!method)method=head?'HEAD':get?'GET':data.length||form.length?'POST':'GET';
 if(!methods.includes(method))throw Error('Metode HTTP cURL belum didukung.');
 let body=data.join(json?'':'&');
 if(get&&data.length){query.push(body);body='';}
 if(form.length){
  const multipart=curlMultipart(form);
  body=multipart.body;
  const previous=headers.findIndex(row=>row.key.toLowerCase()==='content-type');
  if(previous>=0)headers.splice(previous,1);
  defaultHeader('Content-Type',multipart.contentType);
 }else if(json){
  defaultHeader('Content-Type','application/json');
  defaultHeader('Accept','application/json');
 }else if(data.length&&!get)defaultHeader('Content-Type','application/x-www-form-urlencoded');
 const {base,query:existing,fragment}=splitRequestURL(target.url);
 const combined=[existing,...query].filter(Boolean).join('&');
 const url=base+(combined?'?'+combined:'')+fragment;
 const inlineAuth=curlAuthHeader(headers);
 const hasAuthHeader=headers.some(row=>row.key.toLowerCase()==='authorization');
 const auth=inlineAuth??(!hasAuthHeader?(userAuth??target.auth):undefined)??{mode:'none'};
 const headerRows=inlineAuth?headers.filter(row=>row.key.toLowerCase()!=='authorization'):headers;
 return {method,url,body,headerRows,auth,timeout,notices:[...new Set(notices)]};
}
