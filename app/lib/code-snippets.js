'use strict';

function redactedSnippetAuth(draft){
 const context=resolveAuth(draft,workspace.scopes);
 const {auth}=context;
 if(auth.mode==='basic'||auth.mode==='digest')return {authMode:auth.mode,authUser:'USERNAME',secret:'PASSWORD'};
 if(['bearer','oauth2-cc','oauth2-code'].includes(auth.mode))return {authMode:'bearer',secret:'YOUR_TOKEN'};
 if(auth.mode==='api-key'){
  const {apiKeyName='X-API-Key',apiKeyIn='header'}=sessionCredentials.get(credentialKey(context))??{};
  return {authMode:'api-key-'+apiKeyIn,apiKeyName,secret:'YOUR_API_KEY'};
 }
 return {authMode:'none'};
}

function redactSnippetURL(url){
 const {base,query,fragment}=splitRequestURL(url);
 const values=query.split('&').map(pair=>{
  const name=new URLSearchParams(pair).keys().next().value;
  if(!name||!secretKey(name))return pair;
  return pair.split('=',1)[0]+'=REDACTED';
 });
 return base+(query?'?'+values.join('&'):'')+fragment;
}

function snippetRequest(draft,includeCredentials){
 const payload=buildRequest(draft,[],headerPairs(draft),effectiveVars(draft),includeCredentials?outgoingAuth:redactedSnippetAuth);
 const headers=payload.headerEntries.map(([key,value])=>[key,!includeCredentials&&secretKey(key)?'REDACTED':value]);
 let url=includeCredentials?payload.url:redactSnippetURL(payload.url);
 const setHeader=(key,value)=>{
  for(let index=headers.length-1;index>=0;index--){
   if(headers[index][0].toLowerCase()===key.toLowerCase())headers.splice(index,1);
  }
  headers.push([key,value]);
 };
 if(payload.authMode==='basic'){
  const bytes=new TextEncoder().encode(payload.authUser+':'+payload.secret);
  const encoded=btoa(Array.from(bytes,byte=>String.fromCharCode(byte)).join(''));
  setHeader('Authorization','Basic '+encoded);
 }else if(payload.authMode==='bearer')setHeader('Authorization','Bearer '+payload.secret);
 else if(payload.authMode==='api-key-header')setHeader(payload.apiKeyName,payload.secret);
 else if(payload.authMode==='api-key-query'){
  const target=new URL(url);
  target.searchParams.set(payload.apiKeyName,payload.secret);
  url=target.href;
 }
 return {...payload,url,headers};
}

function bashSnippetQuote(value){
 if(/[\r\n\t]/.test(value)){
  const escapes={'\r':'\\r','\n':'\\n','\t':'\\t','\\':'\\\\',"'":"\\'"};
  return "$'"+value.replace(/[\r\n\t\\']/g,char=>escapes[char])+"'";
 }
 return "'"+value.replaceAll("'","'\\''")+"'";
}

function curlSnippet(draft,powershell){
 const quote=powershell?value=>"'"+value.replaceAll("'","''")+"'":bashSnippetQuote;
 const args=[powershell?'curl.exe':'curl','--request '+draft.method,'--url '+quote(draft.url),'--max-time '+draft.timeout];
 for(const [name,value] of draft.headers)args.push('--header '+quote(name+': '+value));
 if(draft.authMode==='digest')args.push('--digest','--user '+quote(draft.authUser+':'+draft.secret));
 if(draft.body)args.push('--data-raw '+quote(draft.body));
 const continuation=powershell?'\x60':'\\';
 return args.join(' '+continuation+'\n  ');
}

function fetchSnippet(draft){
 if(draft.body&&['GET','HEAD'].includes(draft.method))throw Error('Fetch membatasi body pada GET dan HEAD. Pilih cURL, Python, atau Go.');
 const options={method:draft.method,headers:draft.headers,redirect:'manual'};
 if(draft.body)options.body=draft.body;
 const settings=JSON.stringify(options,null,2).replace(/\n}$/,',\n  signal: AbortSignal.timeout('+draft.timeout*1000+')\n}');
 return 'const response = await fetch('+JSON.stringify(draft.url)+', '+settings+');\nconsole.log(response.status, await response.text());';
}

function pythonSnippet(draft){
 const literal=JSON.stringify;
 const headers=draft.headers.filter(([name])=>name.toLowerCase()!=='content-length');
 return [
  'from http.client import HTTPConnection, HTTPSConnection','from urllib.parse import urlsplit','',
  'url = urlsplit('+literal(draft.url)+')',
  'conn_cls = HTTPSConnection if url.scheme == "https" else HTTPConnection',
  'conn = conn_cls(url.hostname, url.port, timeout='+draft.timeout+')',
  'target = url.path or "/"',
  'if url.query:', '    target += "?" + url.query',
  'body = '+literal(draft.body)+'.encode("utf-8")',
  'conn.putrequest('+literal(draft.method)+', target)',
  ...headers.map(([name,value])=>'conn.putheader('+literal(name)+', '+literal(value)+')'),
  'if body:', '    conn.putheader("Content-Length", str(len(body)))',
  'conn.endheaders(body)',
  'response = conn.getresponse()',
  'print(response.status, response.read().decode("utf-8", errors="replace"))','conn.close()'
 ].join('\n');
}

function goSnippet(draft){
 const literal=JSON.stringify;
 return [
  'package main','',
  'import (',' "fmt"',' "io"',' "log"',' "net/http"',' "os"',' "strings"',' "time"',')','',
  'func main() {',
  ' req, err := http.NewRequest('+literal(draft.method)+', '+literal(draft.url)+', strings.NewReader('+literal(draft.body)+'))',
  ' if err != nil { log.Fatal(err) }',
  ...draft.headers.map(([name,value])=>' req.Header.Add('+literal(name)+', '+literal(value)+')'),
  ' client := &http.Client{Timeout: '+draft.timeout+' * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error {',
  '  return http.ErrUseLastResponse',' }}',
  ' resp, err := client.Do(req)',' if err != nil { log.Fatal(err) }',
  ' defer resp.Body.Close()',' fmt.Println(resp.Status)',' if _, err := io.Copy(os.Stdout, resp.Body); err != nil { log.Fatal(err) }','}'
 ].join('\n');
}

function formatCodeSnippet(draft,format){
 if(draft.authMode==='digest'&&!['bash','powershell'].includes(format))throw Error('Snippet Digest Auth tersedia dalam format cURL.');
 switch(format){
  case 'bash': return curlSnippet(draft,false);
  case 'powershell': return curlSnippet(draft,true);
  case 'fetch': return fetchSnippet(draft);
  case 'python': return pythonSnippet(draft);
  case 'go': return goSnippet(draft);
  default: throw Error('Pilih format code snippet.');
 }
}
