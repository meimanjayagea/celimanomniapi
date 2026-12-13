const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const readline = require('node:readline');
const {chromium} = require(process.env.CELI_PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname,'..');
const scratch = path.join(root,'dist');
const goApp = process.env.CELI_APP || path.join(scratch,process.platform === 'win32' ? 'CeliOmniAPI.exe' : 'CeliOmniAPI');
const bearer = 'dummy-browser-bearer';
const username = 'dummy-browser-user';
const password = 'dummy-browser-password';
const basicHeader = 'Basic '+Buffer.from(username+':'+password).toString('base64');
const calls = [];

function createFixture() {
 return http.createServer((request,response) => {
  calls.push({path:request.url,authorization:request.headers.authorization ?? null});
  response.writeHead(200,{'Content-Type':'application/json'});
  response.end(JSON.stringify({path:request.url}));
 });
}

async function startApp(app) {
 const lines = readline.createInterface({input:app.stdout});
 const timer = AbortSignal.timeout(10000);
 try {
  const [url] = await Promise.race([
   once(lines,'line',{signal:timer}),
   once(app,'exit',{signal:timer}).then(([code])=>{throw Error('CeliOmniAPI keluar saat startup: '+code);})
  ]);
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
  return url;
 } finally { lines.close(); }
}

function postmanFixture(endpoint) {
 const request=(name,url)=>({name,request:{method:'GET',url}});
 return {
  info:{name:'Postman dummy',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},
  variable:[{key:'host',value:endpoint},{key:'loginValue',value:'discard-postman-secret'}],
  auth:{type:'bearer',bearer:[{key:'token',value:'{{loginValue}}'}]},
  item:[
   {name:'Shared Bearer',item:[request('PM Bearer','{{host}}/postman/bearer'),request('PM Bearer sibling','{{host}}/postman/bearer-sibling')]},
   {name:'Basic Parent',auth:{type:'basic',basic:[{key:'password',value:'discard-basic-password'}]},item:[
    {name:'Nested',item:[request('PM Basic','{{host}}/postman/basic')]}
   ]},
   {name:'Public',auth:{type:'noauth'},item:[request('PM Public','{{host}}/postman/public')]}
  ]
 };
}

async function brunoFixture(endpoint) {
 const folder=await fs.mkdtemp(path.join(scratch,'bruno-playwright-'));
 const get=(name,url)=>'meta {\n  name: '+name+'\n  type: http\n}\nget {\n  url: '+url+'\n  auth: inherit\n}\n';
 const fixtureFiles={
  'bruno.json':JSON.stringify({name:'Bruno dummy',type:'collection',version:'1'}),
  'collection.bru':'auth { mode: bearer }\nauth:bearer { token: {{loginValue}} }\nvars:pre-request {\n  host: '+endpoint+'\n  loginValue: discard-bruno-secret\n}\n',
  'Shared/bearer.bru':get('Bru Bearer','{{host}}/bruno/bearer?tag=a')+'params:query {\n  tag: a\n  tag: a\n}\n',
  'Shared/sibling.bru':get('Bru Bearer sibling','{{host}}/bruno/bearer-sibling'),
  'Accounts/folder.bru':'meta { name: Bruno Accounts }\nauth { mode: basic }\nauth:basic { password: discard-bru-password }\n',
  'Accounts/Nested/basic.bru':get('Bru Basic','{{host}}/bruno/basic'),
  'Public/folder.bru':'auth { mode: none }\n',
  'Public/public.bru':get('Bru Public','{{host}}/bruno/public')
 };
 for(const [filename,contents] of Object.entries(fixtureFiles)){
  const target=path.join(folder,filename);
  await fs.mkdir(path.dirname(target),{recursive:true});
  await fs.writeFile(target,contents);
 }
 return folder;
}

async function see(page,id,text) {
 await page.locator('#'+id).getByText(text,{exact:false}).waitFor();
}

async function waitForText(page,id,text) {
 await page.waitForFunction(([selector,expected])=>{
  const element=document.querySelector(selector);
  return element?.textContent.includes(expected);
 },['#'+id,text]);
}

async function openRequest(page,name) {
 await page.getByRole('button',{name:'GET '+name,exact:true}).click();
 assert.equal(await page.getByRole('textbox',{name:'Nama request'}).inputValue(),name);
 await page.getByRole('button',{name:'Auth',exact:true}).click();
 assert.equal(await page.locator('section[data-section=auth]').getByRole('combobox').inputValue(),'inherit');
}

async function sendAndVerify(page,expectedPath,expectedHeader) {
 const count=calls.length;
 const [response]=await Promise.all([
  page.waitForResponse(reply=>reply.request().method()==='POST'&&new URL(reply.url()).pathname==='/api/request'),
  page.getByRole('button',{name:/^Kirim/}).click()
 ]);
 assert.equal(response.status(),200);
 await waitForText(page,'badge','200 OK');
 assert.equal(calls.length,count+1);
 assert.deepEqual(calls.at(-1),{path:expectedPath,authorization:expectedHeader});
}

async function verifyCollection(page,test) {
 const count=calls.length;
 await test.openImport();
 await see(page,'importDialog','4 request siap diimpor');
 assert.equal(calls.length,count);
 await page.locator('#applyImport').click();
 await see(page,'collection',test.collection);

 await openRequest(page,test.bearer);
 await waitForText(page,'authSource','Bearer Token · koleksi '+test.collection);
 await page.getByRole('button',{name:/^Kirim/}).click();
 await waitForText(page,'notice','Isi Bearer token');
 assert.equal(calls.length,count,'Request tanpa kredensial tidak boleh sampai ke fixture');
 await page.getByLabel('Token atau password',{exact:true}).fill(bearer);
 await sendAndVerify(page,test.bearerPath,'Bearer '+bearer);
 await openRequest(page,test.sibling);
 await sendAndVerify(page,test.prefix+'/bearer-sibling','Bearer '+bearer);

 await openRequest(page,test.basic);
 await waitForText(page,'authSource','Basic Auth · folder '+test.basicFolder);
 await page.getByRole('button',{name:/^Kirim/}).click();
 await waitForText(page,'notice','Isi username Basic Auth');
 assert.equal(calls.length,count+2);
 await page.getByLabel('Username',{exact:true}).fill(username);
 await page.getByLabel('Token atau password',{exact:true}).fill(password);
 await sendAndVerify(page,test.prefix+'/basic',basicHeader);

 await openRequest(page,test.public);
 await waitForText(page,'authSource','No Auth · folder Public');
 await sendAndVerify(page,test.prefix+'/public',null);

 const download=page.waitForEvent('download');
 await page.getByRole('button',{name:'Ekspor JSON'}).click();
 const backup=await fs.readFile(await (await download).path(),'utf8');
 const storage=await page.evaluate(()=>JSON.stringify(localStorage));
 for(const secret of [bearer,username,password,'discard-postman-secret','discard-basic-password','discard-bruno-secret','discard-bru-password']){
  assert.equal(backup.includes(secret),false);
  assert.equal(storage.includes(secret),false);
 }
 await page.reload();
 await openRequest(page,test.bearer);
 await page.getByRole('button',{name:/^Kirim/}).click();
 await waitForText(page,'notice','Isi Bearer token');
 assert.equal(calls.length,count+4);
}

async function main() {
 await fs.mkdir(scratch,{recursive:true});
 const fixture=createFixture();
 fixture.listen(0,'127.0.0.1');
 await once(fixture,'listening');
 const endpoint='http://127.0.0.1:'+fixture.address().port;
 const app=spawn(goApp,['-no-open','-listen','127.0.0.1:0'],{stdio:['ignore','pipe','inherit'],windowsHide:true});
 let browser,folder;
 try {
  const url=await startApp(app);
  const launchOptions={headless:true,timeout:20000};
  if(process.env.CHROMIUM)launchOptions.executablePath=process.env.CHROMIUM;
  if(process.env.CELI_CHROMIUM_SANDBOX==='1')launchOptions.chromiumSandbox=true;
  browser=await chromium.launch(launchOptions);
  console.log('Chromium '+browser.version());
  for(const kind of ['postman','bruno']){
   const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
   const trace=process.env.CELI_TRACE_DIR;
   if(trace)await context.tracing.start({screenshots:true,snapshots:true});
   try {
    const page=await context.newPage();
    const pageErrors=[];
    page.on('pageerror',error=>pageErrors.push(error.message));
    const diagnostics = await context.newCDPSession(page);
    const jsErrors = [];
    diagnostics.on('Runtime.exceptionThrown',({exceptionDetails:details})=>{
     const asset=details.url?new URL(details.url).pathname:'';
     jsErrors.push(asset+':'+(details.lineNumber+1)+':'+(details.columnNumber+1)+' '+(details.exception?.description??details.text));
    });
    await diagnostics.send('Runtime.enable');
    page.setDefaultTimeout(10000);
    await page.goto(url);
    assert.equal(await page.title(),'CeliOmniAPI');
    assert.deepEqual([...pageErrors,...jsErrors],[]);
    if(kind==='postman'){
     await verifyCollection(page,{
      collection:'Postman dummy',bearer:'PM Bearer',sibling:'PM Bearer sibling',
      basic:'PM Basic',basicFolder:'Basic Parent',public:'PM Public',
      prefix:'/postman',bearerPath:'/postman/bearer',
      openImport:()=>page.locator('#pick').setInputFiles({
       name:'postman-dummy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(postmanFixture(endpoint)))
      })
     });
    }else{
     folder=await brunoFixture(endpoint);
     await verifyCollection(page,{
      collection:'Bruno dummy',bearer:'Bru Bearer',sibling:'Bru Bearer sibling',
      basic:'Bru Basic',basicFolder:'Bruno Accounts',public:'Bru Public',
      prefix:'/bruno',bearerPath:'/bruno/bearer?tag=a&tag=a',
      openImport:()=>page.locator('#pickFolder').setInputFiles(folder)
     });
    }
    assert.deepEqual(pageErrors,[]);
    console.log('LULUS '+kind+': impor, Bearer warisan, Basic warisan, No Auth, dan sesi kredensial.');
   }finally{
    if(trace)await context.tracing.stop({path:path.join(trace,kind+'.zip')});
    await context.close();
   }
  }
 }finally{
  if(browser)await browser.close();
  if(app.exitCode===null&&app.signalCode===null){
   const stopped=once(app,'exit');
   app.kill();
   await stopped;
  }
  await new Promise(resolve=>fixture.close(resolve));
  if(folder){
   const resolved=await fs.realpath(folder);
   if(path.dirname(resolved)!==await fs.realpath(scratch)||!path.basename(resolved).startsWith('bruno-playwright-')){
    throw Error('Direktori fixture berada di luar lokasi yang diharapkan.');
   }
   await fs.rm(resolved,{recursive:true,force:true});
  }
 }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
