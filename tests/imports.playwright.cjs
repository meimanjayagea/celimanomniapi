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
const receivedHeaders = [];
const receivedRequests = [];

function createFixture() {
 return http.createServer((request,response) => {
  const chunks=[];
  request.on('data',chunk=>chunks.push(chunk));
  request.on('end',()=>{
   calls.push({path:request.url,authorization:request.headers.authorization ?? null});
   receivedHeaders.push(request.headersDistinct);
   receivedRequests.push({method:request.method,body:Buffer.concat(chunks).toString('utf8')});
   response.writeHead(200,{'Content-Type':'application/json'});
   response.end(JSON.stringify({path:request.url}));
  });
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
  variable:[{key:'host',value:endpoint},{key:'layer',value:'collection'},{key:'loginValue',value:'discard-postman-secret'}],
  auth:{type:'bearer',bearer:[{key:'token',value:'{{loginValue}}'}]},
  item:[
   {name:'Shared Bearer',item:[request('PM Bearer','{{host}}/postman/bearer'),request('PM Bearer sibling','{{host}}/postman/bearer-sibling')]},
   {name:'Basic Parent',auth:{type:'basic',basic:[{key:'password',value:'discard-basic-password'}]},item:[
    {name:'Nested',variable:[{key:'layer',value:'folder'}],item:[request('PM Basic','{{host}}/postman/basic?layer={{layer}}')]}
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
 await page.getByLabel('Bearer token',{exact:true}).fill(bearer);
 await sendAndVerify(page,test.bearerPath,'Bearer '+bearer);
 await openRequest(page,test.sibling);
 await sendAndVerify(page,test.prefix+'/bearer-sibling','Bearer '+bearer);

 await openRequest(page,test.basic);
 await waitForText(page,'authSource','Basic Auth · folder '+test.basicFolder);
 await page.getByRole('button',{name:/^Kirim/}).click();
 await waitForText(page,'notice','Isi username Basic Auth');
 assert.equal(calls.length,count+2);
 await page.getByLabel('Username',{exact:true}).fill(username);
 await page.getByLabel('Password',{exact:true}).fill(password);
 await sendAndVerify(page,test.basicPath??test.prefix+'/basic',basicHeader);

 await openRequest(page,test.public);
 await waitForText(page,'authSource','No Auth · folder Public');
 await sendAndVerify(page,test.prefix+'/public',null);
 if(test.screenshotDir){
  await page.getByRole('button',{name:'Params',exact:true}).click();
  await page.screenshot({path:path.join(test.screenshotDir,'workspace-desktop.png')});
 }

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

async function verifyLayout(browser,url) {
 const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:'dark'});
 try {
  const page=await context.newPage();
  await page.goto(url);
  await page.getByRole('button',{name:'Tests',exact:true}).click();
  await page.getByRole('button',{name:'Buka Assert',exact:true}).click();
  assert.equal(await page.getByLabel('Assertion respons').isVisible(),true);
  await page.getByRole('button',{name:'Params',exact:true}).click();
  assert.equal(await page.getByRole('table',{name:'Query Params'}).isVisible(),true);
  const separator=page.getByRole('separator',{name:'Ubah tinggi panel respons'});
  const response=page.getByRole('region',{name:'Respons request'});
  const height=(await response.boundingBox()).height;
  await separator.press('ArrowUp');
  assert.ok((await response.boundingBox()).height>height);
  await page.getByLabel('Tema',{exact:true}).selectOption('light');
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===window.innerWidth));
  assert.ok(await page.locator('#tabs').evaluate(tabs=>tabs.scrollWidth>tabs.clientWidth));
  if(process.env.CELI_SCREENSHOT_DIR)await page.screenshot({fullPage:true,path:path.join(process.env.CELI_SCREENSHOT_DIR,'workspace-mobile.png')});
 }finally{
  await context.close();
 }
}

async function verifyRequestEditing(browser,url,endpoint) {
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 try{
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  const browserErrors=[];
  page.on('pageerror',error=>browserErrors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')browserErrors.push(message.text());});
  await page.goto(url);
  await page.getByRole('button',{name:'Globals',exact:true}).click();
  const globals=page.getByRole('table',{name:'Global Variables'});
  await globals.getByLabel('Key 1',{exact:true}).fill('baseUrl');
  await globals.getByLabel('Value 1',{exact:true}).fill(endpoint);
  await page.getByRole('button',{name:'Tambah variabel',exact:true}).click();
  await globals.getByLabel('Key 2',{exact:true}).fill('limit');
  await globals.getByLabel('Value 2',{exact:true}).fill('global');
  await page.getByRole('button',{name:'Simpan globals'}).click();

  const urlInput=page.getByLabel('URL request',{exact:true});
  await urlInput.fill('{{baseUrl}}/items/:id?q=first&q=second#client');
  const query=page.getByRole('table',{name:'Query Params'});
  assert.equal(await query.getByLabel('Key 2',{exact:true}).inputValue(),'q');
  await query.getByLabel('Value 2',{exact:true}).fill('{{limit}}');
  assert.equal(await urlInput.inputValue(),'{{baseUrl}}/items/:id?q=first&q={{limit}}#client');
  await page.getByLabel('Path id',{exact:true}).fill('A/B');
  await waitForText(page,'pathPreview','/items/A%2FB');
  await page.getByRole('button',{name:'Tambah param',exact:true}).click();
  await query.getByLabel('Key 3',{exact:true}).fill('omit');
  await query.getByLabel('Value 3',{exact:true}).fill('yes');
  await query.getByLabel('Aktifkan baris 3',{exact:true}).uncheck();
  assert.doesNotMatch(await urlInput.inputValue(),/omit/);

  await page.getByRole('region',{name:'Editor request'}).getByRole('button',{name:'Headers',exact:true}).click();
  const headers=page.getByRole('table',{name:'Request Headers'});
  await headers.getByLabel('Key 1',{exact:true}).fill('X-Repeat');
  await headers.getByLabel('Value 1',{exact:true}).fill('one');
  await page.getByRole('button',{name:'Tambah header',exact:true}).click();
  await headers.getByLabel('Key 2',{exact:true}).fill('X-Repeat');
  await headers.getByLabel('Value 2',{exact:true}).fill('two');
  await page.getByRole('button',{name:'Tambah header',exact:true}).click();
  await headers.getByLabel('Key 3',{exact:true}).fill('X-Omit');
  await headers.getByLabel('Aktifkan baris 3',{exact:true}).uncheck();

  await page.getByRole('button',{name:'Vars',exact:true}).click();
  await page.getByLabel('Variabel request').fill('limit=request');
  await page.getByRole('button',{name:'Pre-request',exact:true}).click();
  await page.getByLabel('Skrip sebelum request').fill([
   "if (pm.globals.get('limit') !== 'global' || pm.variables.get('limit') !== 'request') throw Error('Prioritas variabel keliru');",
   "let blocked = false;",
   "try { await fetch("+JSON.stringify(endpoint+'/worker-direct')+"); } catch { blocked = true; }",
   "if (!blocked) throw Error('Worker dapat mengirim request langsung');",
   "pm.variables.set('limit', 'a&b');",
   "pm.request.headers.upsert({key:'X-Stage',value:'pre'});",
   "console.log('pre selesai');"
  ].join('\n'));
  await page.getByRole('button',{name:'Tests',exact:true}).click();
  await page.getByLabel('Skrip setelah respons').fill([
   "pm.test('Respons berhasil', () => pm.response.to.have.status(200));",
   "pm.test('Body punya path', () => pm.expect(pm.response.json()).to.have.property('path'));",
   "pm.globals.unset('limit');",
   "pm.globals.set('previousPath', pm.response.json().path);",
   "console.log('post selesai');"
  ].join('\n'));
  await page.getByRole('button',{name:'Simpan',exact:true}).click();
  await waitForText(page,'notice','Disimpan lokal');
  try{await sendAndVerify(page,'/items/A%2FB?q=first&q=a%26b',null);}
  catch(error){
   console.error('Editor:',await page.locator('#notice').textContent(),browserErrors);
   throw error;
  }
  assert.deepEqual(receivedHeaders.at(-1)['x-repeat'],['one','two']);
  assert.deepEqual(receivedHeaders.at(-1)['x-stage'],['pre']);
  assert.equal(receivedHeaders.at(-1)['x-omit'],undefined);
  await page.getByRole('button',{name:'Skrip',exact:true}).click();
  await waitForText(page,'responseDetails','Respons berhasil');
  await waitForText(page,'responseDetails','Body punya path');
  await waitForText(page,'responseDetails','post selesai');
  assert.equal(await page.locator('#responseDetails .failure').count(),0);
  if(process.env.CELI_SCREENSHOT_DIR){
   await page.getByRole('button',{name:'Params',exact:true}).click();
   await page.screenshot({path:path.join(process.env.CELI_SCREENSHOT_DIR,'request-editor.png')});
  }

  await page.reload();
  assert.match(await urlInput.inputValue(),/q=\{\{limit\}\}/);
  assert.equal(await query.getByLabel('Aktifkan baris 3',{exact:true}).isChecked(),false);
  const count=calls.length;
  await page.getByRole('button',{name:'Pre-request',exact:true}).click();
  await page.getByLabel('Skrip sebelum request').fill('while (true) {}');
  await page.getByRole('button',{name:/^Kirim/}).click();
  await waitForText(page,'notice','Waktu eksekusi skrip melebihi 2 detik');
  assert.equal(calls.length,count);
  await page.getByRole('button',{name:'Globals',exact:true}).click();
  assert.equal(await globals.getByLabel('Key 2',{exact:true}).inputValue(),'previousPath');
  assert.equal(await globals.getByLabel('Value 2',{exact:true}).inputValue(),'/items/A%2FB?q=first&q=a%26b');
 }finally{
  await context.close();
 }
}

async function verifyBulkEditing(browser,url,endpoint) {
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const trace=process.env.CELI_TRACE_DIR;
 if(trace)await context.tracing.start({screenshots:true,snapshots:true});
 try{
  const page=await context.newPage();
  await page.goto(url);
  const editor=page.getByRole('region',{name:'Editor request'});
  const urlInput=editor.getByLabel('URL request',{exact:true});
  const bulk=editor.getByRole('button',{name:'Bulk Edit',exact:true});
  const backToTable=editor.getByRole('button',{name:'Kembali ke tabel',exact:true});
  const base=endpoint+'/bulk';
  await urlInput.fill(base+'?keep=original&flag#client');
  const params=editor.getByRole('table',{name:'Query Params'});
  await params.getByLabel('Description 1',{exact:true}).fill('Catatan query');
  await bulk.click();
  const queryText=editor.getByLabel('Bulk Edit Params');
  assert.equal(await queryText.inputValue(),'keep: original\nflag: ');
  const queryPaste=['keep: updated','q: two words','q=two&more','flag:','blank:','//skip: scratch'].join('\n');
  await queryText.fill(queryPaste);
  const expectedQuery='keep=updated&q=two%20words&q=two%26more&flag&blank=';
  assert.equal(await urlInput.inputValue(),base+'?'+expectedQuery+'#client');

  const count=calls.length;
  await queryText.fill(queryPaste+'\ninvalid query line');
  await editor.getByRole('status').filter({hasText:/Baris 7.*key=value/}).waitFor();
  assert.equal(await urlInput.inputValue(),base+'?'+expectedQuery+'#client');
  await backToTable.click();
  assert.equal(await queryText.isVisible(),true);
  await editor.getByRole('button',{name:/^Kirim/}).click();
  await waitForText(page,'notice','Bulk Edit Params');
  assert.equal(calls.length,count);
  await queryText.fill(queryPaste);
  assert.equal(await page.locator('#notice').textContent(),'');

  // A URL edit while Bulk Edit is open also updates the active text.
  const reordered='q=two%20words&keep=updated&q=two%26more&flag&blank=&view=grid';
  await urlInput.fill(base+'?'+reordered+'#client');
  assert.match(await queryText.inputValue(),/view: grid/);
  await backToTable.click();
  assert.equal(await params.getByLabel('Value 3',{exact:true}).inputValue(),'two&more');
  assert.equal(await params.getByLabel('Description 2',{exact:true}).inputValue(),'Catatan query');
  assert.equal(await params.getByLabel('Aktifkan baris 6',{exact:true}).isChecked(),false);
  await params.getByLabel('Value 1',{exact:true}).fill('edited in table');
  await bulk.click();
  assert.match(await queryText.inputValue(),/^q: edited in table/m);
  if(process.env.CELI_SCREENSHOT_DIR){
   await page.screenshot({path:path.join(process.env.CELI_SCREENSHOT_DIR,'bulk-edit-params.png')});
  }
  await backToTable.click();

  await editor.getByRole('button',{name:'Headers',exact:true}).click();
  const headers=editor.getByRole('table',{name:'Request Headers'});
  await headers.getByLabel('Key 1',{exact:true}).fill('X-Client');
  await headers.getByLabel('Value 1',{exact:true}).fill('before');
  await headers.getByLabel('Description 1',{exact:true}).fill('Catatan header');
  await bulk.click();
  const headerText=editor.getByLabel('Bulk Edit Headers');
  assert.equal(await headerText.inputValue(),'X-Client: before');
  const headerPaste=['X-Client: after','X-Repeat: one:two','X-Repeat: three','//X-Ignore: dummy'].join('\n');
  await headerText.fill(headerPaste+'\nInvalid Name: value');
  await editor.getByRole('status').filter({hasText:'Nama header tidak valid di baris 5.'}).waitFor();
  await headerText.fill(headerPaste);
  await backToTable.click();
  assert.equal(await headers.getByLabel('Description 1',{exact:true}).inputValue(),'Catatan header');
  assert.equal(await headers.getByLabel('Value 2',{exact:true}).inputValue(),'one:two');
  assert.equal(await headers.getByLabel('Aktifkan baris 4',{exact:true}).isChecked(),false);
  const finalURL='/bulk?'+reordered.replace('two%20words','edited%20in%20table');
  assert.equal(await urlInput.inputValue(),endpoint+finalURL+'#client');
  await editor.getByRole('button',{name:'Simpan',exact:true}).click();
  await waitForText(page,'notice','Disimpan lokal');
  await sendAndVerify(page,finalURL,null);
  assert.deepEqual(receivedHeaders.at(-1)['x-client'],['after']);
  assert.deepEqual(receivedHeaders.at(-1)['x-repeat'],['one:two','three']);
  assert.equal(receivedHeaders.at(-1)['x-ignore'],undefined);

  await page.reload();
  assert.equal(await urlInput.inputValue(),endpoint+finalURL+'#client');
  assert.equal(await params.getByLabel('Description 2',{exact:true}).inputValue(),'Catatan query');
  await editor.getByRole('button',{name:'Headers',exact:true}).click();
  await bulk.click();
  assert.equal(await headerText.inputValue(),headerPaste);
 }finally{
  if(trace)await context.tracing.stop({path:path.join(trace,'bulk-edit.zip')});
  await context.close();
 }
}

async function verifyWorkspaceResources(browser,url,endpoint) {
 const context=await browser.newContext({viewport:{width:1440,height:900},colorScheme:'dark'});
 const trace=process.env.CELI_TRACE_DIR;
 if(trace)await context.tracing.start({screenshots:true,snapshots:true});
 try{
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url);
  const nav=page.getByRole('navigation',{name:'Menu workspace'});
  assert.deepEqual(await nav.getByRole('button').allTextContents(),['Collections','Environments','Documents','Specs','Mocks','Datasets','Toolsets','Flows']);
  const menu=name=>nav.getByRole('button',{name,exact:true}).click();
  const item=()=>page.getByRole('button',{name:'Item baru',exact:true}).click();
  const name=()=>page.getByLabel('Nama',{exact:true});
  const workspace=page.locator('#resourceWorkbench');
  const request=page.getByRole('region',{name:'Editor request'});
  const status=text=>waitForText(page,'resourceNotice',text);
  const theme=page.getByLabel('Tema',{exact:true});
  const method=page.getByLabel('Metode HTTP',{exact:true});
  await theme.selectOption('dark');
  const dark=await method.evaluate(node=>getComputedStyle(node).backgroundColor);
  if(await page.evaluate(()=>CSS.supports('appearance','base-select'))){
   await method.click();
   await page.waitForFunction(()=>document.getElementById('method').matches(':open'));
   assert.equal(await method.evaluate(node=>getComputedStyle(node,'::picker(select)').backgroundColor),'rgb(26, 33, 46)');
   if(process.env.CELI_SCREENSHOT_DIR){
    await page.screenshot({path:path.join(process.env.CELI_SCREENSHOT_DIR,'dropdown-workspace.png')});
   }
   await page.keyboard.press('Escape');
  }
  await theme.selectOption('light');
  assert.notEqual(await method.evaluate(node=>getComputedStyle(node).backgroundColor),dark);
  await theme.selectOption('dark');

  await menu('Documents');
  await item();
  await name().fill('Panduan dummy');
  await page.getByLabel('Markdown',{exact:true}).fill('# Mulai\n\n- Kirim contoh\n\n<img src=x onerror=alert(1)>');
  await workspace.getByRole('heading',{name:'Mulai',exact:true}).waitFor();
  assert.equal(await workspace.locator('img').count(),0);
  await workspace.getByRole('button',{name:'Simpan',exact:true}).click();
  await status('Disimpan lokal');

  await menu('Environments');
  await item();
  const env=page.getByRole('dialog',{name:'Profil environment'});
  await env.getByLabel('Nama profil').fill('Lokal dummy');
  await env.getByLabel('Variabel profil').fill('baseUrl='+endpoint);
  await env.getByRole('button',{name:'Simpan',exact:true}).click();
  await workspace.getByRole('button',{name:'Nonaktifkan',exact:true}).waitFor();
  await workspace.getByRole('button',{name:'Nonaktifkan',exact:true}).click();
  await workspace.getByRole('button',{name:'Aktifkan',exact:true}).click();

  await menu('Specs');
  await item();
  await name().fill('Kontrak dummy');
  await page.getByLabel('OpenAPI JSON atau YAML',{exact:true}).fill(JSON.stringify({
   openapi:'3.1.0',info:{title:'Dummy',version:'1.0.0'},servers:[{url:endpoint}],
   paths:{'/users/{id}':{get:{summary:'Get user',responses:{200:{description:'OK'}}}}}
  }));
  await workspace.getByText('GET /users/{id}',{exact:true}).waitFor();
  await workspace.getByRole('button',{name:'Buat koleksi',exact:true}).click();
  assert.equal(await request.getByLabel('Nama request',{exact:true}).inputValue(),'Get user');
  await request.getByLabel('Path id',{exact:true}).fill('{{id}}');
  await request.getByRole('button',{name:'Simpan',exact:true}).click();
  await waitForText(page,'notice','Disimpan lokal');

  await menu('Datasets');
  await page.locator('#resourceFile').setInputFiles({
   name:'users.csv',mimeType:'text/csv',buffer:Buffer.from('id,label\r\n7,"one, two"\r\n8,"quoted ""eight"""')
  });
  await status('File diimpor');
  await workspace.getByRole('table',{name:'Data dataset'}).getByText('one, two',{exact:true}).waitFor();
  await menu('Collections');
  const datasetStart=calls.length;
  await page.getByRole('button',{name:'Jalankan koleksi'}).click();
  await page.getByLabel('Dataset',{exact:true}).selectOption({label:'users'});
  await page.getByRole('button',{name:'Mulai run',exact:true}).click();
  await waitForText(page,'runnerStatus','2 / 2 selesai');
  assert.deepEqual(calls.slice(datasetStart).map(call=>call.path),['/users/7','/users/8']);
  await page.locator('#closeRunner').click();

  await menu('Mocks');
  await item();
  await name().fill('Mock dummy');
  await page.getByLabel('Rute JSON',{exact:true}).fill(JSON.stringify({
   routes:[{method:'GET',path:'/health',status:201,body:{dummy:true}},
    {method:'GET',path:'/hello%20world',status:200,contentType:'text/plain',body:'mock text'}]
  }));
  await workspace.getByRole('button',{name:'Jalankan mock',exact:true}).click();
  await status('Mock berjalan');
  const mockLink=workspace.getByRole('link',{name:'GET /health',exact:true});
  const mockURL=await mockLink.getAttribute('href');
  const mockResponse=await page.request.get(mockURL);
  assert.equal(mockResponse.status(),201);
  assert.deepEqual(await mockResponse.json(),{dummy:true});
  const encodedMock=await workspace.getByRole('link',{name:'GET /hello%20world',exact:true}).getAttribute('href');
  assert.equal(await (await page.request.get(encodedMock)).text(),'mock text');
  await page.reload();
  await menu('Mocks');
  await mockLink.waitFor();
  if(process.env.CELI_SCREENSHOT_DIR){
   await page.screenshot({path:path.join(process.env.CELI_SCREENSHOT_DIR,'workspace-mocks.png')});
  }
  await workspace.getByRole('button',{name:'Hentikan',exact:true}).click();
  await status('Mock dihentikan');
  assert.equal((await page.request.get(mockURL)).status(),404);

  await menu('Toolsets');
  await item();
  await name().fill('Tools dummy');
  await page.getByLabel('Definisi tool JSON',{exact:true}).fill(JSON.stringify({
   tools:[{name:'get_item',description:'Ambil item',inputSchema:{type:'object',required:['id'],properties:{id:{type:'integer'}}},response:{id:7}}]
  }));
  await workspace.getByRole('button',{name:'Simpan',exact:true}).click();
  await workspace.getByRole('button',{name:'Uji tool',exact:true}).click();
  await status('Argumen wajib: id');
  await page.getByLabel('Argumen JSON',{exact:true}).fill('{"id":7}');
  await workspace.getByRole('button',{name:'Uji tool',exact:true}).click();
  await status('respons dummy');
  await workspace.getByText('"id": 7',{exact:false}).waitFor();

  await menu('Collections');
  await page.getByRole('button',{name:'Koleksi baru',exact:true}).click();
  await page.getByLabel('Nama koleksi',{exact:true}).fill('Flow dummy');
  await page.getByRole('button',{name:'Buat koleksi',exact:true}).click();
  await request.getByLabel('Nama request',{exact:true}).fill('Seed');
  await request.getByLabel('URL request',{exact:true}).fill(endpoint+'/seed');
  await request.getByRole('button',{name:'Simpan',exact:true}).click();
  await page.getByRole('button',{name:'Request baru',exact:true}).click();
  await request.getByLabel('Nama request',{exact:true}).fill('Follow');
  await request.getByLabel('URL request',{exact:true}).fill(endpoint+'/follow?q={{previous}}');
  await request.getByRole('button',{name:'Simpan',exact:true}).click();

  await menu('Flows');
  await item();
  await name().fill('Flow berurutan');
  await workspace.getByRole('button',{name:'Tambah langkah',exact:true}).click();
  await workspace.getByRole('button',{name:'Tambah langkah',exact:true}).click();
  await page.getByLabel('Request langkah 1',{exact:true}).selectOption({label:'GET Seed'});
  await page.getByLabel('Request langkah 2',{exact:true}).selectOption({label:'GET Follow'});
  await page.getByLabel('Simpan ke variabel langkah 1',{exact:true}).fill('previous');
  await page.getByLabel('Ambil dari langkah 1',{exact:true}).fill('body.path');
  await workspace.getByRole('button',{name:'Simpan',exact:true}).click();
  const flowStart=calls.length;
  await workspace.getByRole('button',{name:'Jalankan flow',exact:true}).click();
  await status('Flow selesai');
  assert.deepEqual(calls.slice(flowStart).map(call=>call.path),['/seed','/follow?q=%2Fseed']);
  await menu('Documents');
  await workspace.getByRole('heading',{name:'Panduan dummy',exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  await menu('Datasets');
  await workspace.getByRole('table',{name:'Data dataset'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
  assert.deepEqual(errors,[]);
 }finally{
  if(trace)await context.tracing.stop({path:path.join(trace,'workspace-resources.zip')});
  await context.close();
 }
}

async function verifyYAMLSpecs(browser,url,endpoint) {
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
 const trace=process.env.CELI_TRACE_DIR;
 if(trace)await context.tracing.start({screenshots:true,snapshots:true});
 try{
  const page=await context.newPage();
  await page.goto(url);
  const nav=page.getByRole('navigation',{name:'Menu workspace'});
  const selectSpecs=()=>nav.getByRole('button',{name:'Specs',exact:true}).click();
  await selectSpecs();
  const file=page.locator('#resourceFile');
  assert.match(await file.getAttribute('accept'),/\.yaml,\.yml/);
  const importSpec=(name,text)=>file.setInputFiles({name,mimeType:'application/yaml',buffer:Buffer.from(text)});
  const section=page.locator('#resourceWorkbench');
  const specText=page.getByLabel('OpenAPI JSON atau YAML',{exact:true});
  const source=[
   '# Spesifikasi dummy dengan alias dan blok multiline',
   'openapi: 3.1.0',
   'info: {title: API YAML dummy, version: "1.0"}',
   'servers:',
   '  - url: '+endpoint+'/yaml',
   'paths:',
   '  /widgets/{id}:',
   '    get:',
   '      summary: Lihat widget YAML',
   '      parameters: &filters',
   '        - name: q',
   '          in: query',
   '          description: |-',
   '            Filter widget',
   '            Baris kedua',
   '          schema: {type: string, default: "a & b"}',
   '      responses:',
   '        200: {description: OK}',
   '  /health:',
   '    get:',
   '      summary: Cek health YAML',
   '      parameters: *filters',
   '      responses:',
   '        200: {description: OK}',
   ''
  ].join('\n');
  const count=calls.length;
  await importSpec('rusak.yaml','openapi: [3.1.0\n');
  await waitForText(page,'resourceNotice','YAML tidak valid');
  assert.equal(await page.locator('#resourceList').getByRole('button',{name:'rusak',exact:true}).count(),0);
  assert.equal(calls.length,count);

  await importSpec('widgets.yaml',source);
  await waitForText(page,'resourceNotice','File diimpor');
  await section.getByText('GET /widgets/{id}',{exact:true}).waitFor();
  await section.getByText('GET /health',{exact:true}).waitFor();
  assert.deepEqual(await section.locator('#resourcePreviewContent p').allTextContents(),['GET /widgets/{id}','GET /health']);
  await page.reload();
  await selectSpecs();
  await section.getByText('GET /widgets/{id}',{exact:true}).waitFor();
  assert.equal(await specText.inputValue(),source);

  const exported=page.waitForEvent('download');
  await section.getByRole('button',{name:'Unduh',exact:true}).click();
  const downloaded=await exported;
  assert.equal(downloaded.suggestedFilename(),'widgets.yaml');
  assert.equal(await fs.readFile(await downloaded.path(),'utf8'),source);
  if(process.env.CELI_SCREENSHOT_DIR){
   await page.screenshot({path:path.join(process.env.CELI_SCREENSHOT_DIR,'openapi-yaml.png')});
  }

  const generate=()=>section.getByRole('button',{name:'Buat koleksi',exact:true}).click();
  await generate();
  assert.equal(calls.length,count);
  await page.locator('#collection').getByText('widgets',{exact:true}).waitFor();
  const request=page.getByRole('region',{name:'Editor request'});
  assert.equal(await request.getByLabel('Nama request',{exact:true}).inputValue(),'Lihat widget YAML');
  await request.getByLabel('Path id',{exact:true}).fill('42');
  await sendAndVerify(page,'/yaml/widgets/42?q=a%20%26%20b',null);
  await page.locator('#collection').getByRole('button',{name:'GET Cek health YAML',exact:true}).click();
  await sendAndVerify(page,'/yaml/health?q=a%20%26%20b',null);

  await selectSpecs();
  await importSpec('legacy.yml',[
   'swagger: "2.0"',
   'info: {title: Legacy YAML dummy, version: "1.0"}',
   'host: '+new URL(endpoint).host,
   'basePath: /legacy',
   'schemes: [http]',
   'paths:',
   '  /check:',
   '    get:',
   '      summary: Cek Swagger YAML',
   '      responses:',
   '        200: {description: OK}',
  ].join('\n'));
  await waitForText(page,'resourceNotice','File diimpor');
  await section.getByText('GET /check',{exact:true}).waitFor();
  await generate();
  await sendAndVerify(page,'/legacy/check',null);
 }finally{
  if(trace)await context.tracing.stop({path:path.join(trace,'openapi-yaml.zip')});
  await context.close();
 }
}

async function verifyCurlPaste(browser,url,endpoint) {
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const trace=process.env.CELI_TRACE_DIR;
 if(trace)await context.tracing.start({screenshots:true,snapshots:true});
 try{
  const page=await context.newPage();
  await page.addInitScript(()=>{
   Object.defineProperty(navigator,'clipboard',{value:{async writeText(text){window.copiedSnippet=text;}}});
  });
  await page.goto(url);
  const editor=page.getByRole('region',{name:'Editor request'});
  const urlInput=editor.getByLabel('URL request',{exact:true});
  const paste=text=>urlInput.evaluate((input,command)=>{
   const clipboardData=new DataTransfer();
   clipboardData.setData('text/plain',command);
   return !input.dispatchEvent(new ClipboardEvent('paste',{clipboardData,cancelable:true,bubbles:true}));
  },text);
  const pane=name=>editor.getByRole('button',{name,exact:true}).click();
  const before=calls.length;
  assert.equal(await paste(endpoint+'/plain'),false);
  const bash=[
   "curl '"+endpoint+"/curl/bash?tag=one&tag=two'",
   '-XPATCH',
   "-H 'X-Repeat: red:blue'",
   "-H 'X-Repeat: green'",
   "-H 'Authorization: Bearer "+bearer+"'",
   "--json '{\"message\":\"two words\"}' -m 21"
  ].join(' \\\n  ');
  assert.equal(await paste(bash),true);
  await waitForText(page,'notice','cURL diimpor sebagai draft');
  assert.equal(calls.length,before);
  assert.equal(await urlInput.inputValue(),endpoint+'/curl/bash?tag=one&tag=two');
  assert.equal(await editor.getByLabel('Metode HTTP').inputValue(),'PATCH');
  assert.equal(await editor.getByLabel('Timeout detik').inputValue(),'21');
  const params=editor.getByRole('table',{name:'Query Params'});
  assert.equal(await params.getByLabel('Value 2',{exact:true}).inputValue(),'two');
  await pane('Headers');
  const headers=editor.getByRole('table',{name:'Request Headers'});
  assert.equal(await headers.getByLabel('Value 1',{exact:true}).inputValue(),'red:blue');
  await pane('Body');
  assert.equal(await editor.locator('#body').inputValue(),'{"message":"two words"}');
  await pane('Auth');
  assert.equal(await editor.getByLabel('Bearer token',{exact:true}).inputValue(),bearer);
  await editor.getByRole('button',{name:'Simpan',exact:true}).click();
  await waitForText(page,'notice','Disimpan lokal');
  assert.equal(await page.evaluate(token=>JSON.stringify(localStorage).includes(token),bearer),false);
  await sendAndVerify(page,'/curl/bash?tag=one&tag=two','Bearer '+bearer);
  assert.deepEqual(receivedRequests.at(-1),{method:'PATCH',body:'{"message":"two words"}'});
  assert.deepEqual(receivedHeaders.at(-1)['x-repeat'],['red:blue','green']);
  assert.deepEqual(receivedHeaders.at(-1)['content-type'],['application/json']);

  const beforeSnippet=calls.length;
  await editor.getByRole('button',{name:'Code',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Code snippet'});
  const code=dialog.getByLabel('Kode request',{exact:true});
  const language=dialog.getByLabel('Format',{exact:true});
  const redacted=await code.inputValue();
  assert.match(redacted,/Bearer YOUR_TOKEN/);
  assert.equal(redacted.includes(bearer),false);
  await dialog.getByRole('button',{name:'Salin kode',exact:true}).click();
  await waitForText(page,'codeNotice','Kode disalin.');
  assert.equal(await page.evaluate(()=>window.copiedSnippet),redacted);
  if(process.env.CELI_SCREENSHOT_DIR){
   await page.screenshot({path:path.join(process.env.CELI_SCREENSHOT_DIR,'code-snippet.png')});
  }

  for(const [format,expected] of [
   ['powershell',/^curl\.exe/],['fetch',/const response = await fetch\(/],
   ['python',/conn\.putheader\("X-Repeat", "red:blue"\)/],['go',/req\.Header\.Add\("X-Repeat", "red:blue"\)/]
  ]){
   await language.selectOption(format);
   const source=await code.inputValue();
   assert.match(source,expected);
   assert.ok(source.includes('/curl/bash?tag=one&tag=two'));
   if(format==='fetch')assert.doesNotThrow(()=>new Function('return (async()=>{\n'+source+'\n})'));
  }
  await language.selectOption('bash');
  await dialog.getByLabel('Sertakan kredensial',{exact:true}).check();
  const generated=await code.inputValue();
  assert.ok(generated.includes('Bearer '+bearer));
  assert.equal(calls.length,beforeSnippet);
  await dialog.getByRole('button',{name:'Tutup',exact:true}).click();
  assert.equal(await paste(generated),true);
  await sendAndVerify(page,'/curl/bash?tag=one&tag=two','Bearer '+bearer);
  assert.deepEqual(receivedRequests.at(-1),{method:'PATCH',body:'{"message":"two words"}'});
  assert.deepEqual(receivedHeaders.at(-1)['x-repeat'],['red:blue','green']);

  const cmd=[
   'curl ^"'+endpoint+'/curl/cmd?p=first^&p=two^"',
   '-H ^"X-Client: cmd^"',
   '--data-raw ^"^{^\\^"x^\\^":^\\^"two words^\\^"^}^"'
  ].join(' ^\r\n  ');
  assert.equal(await paste(cmd),true);
  await sendAndVerify(page,'/curl/cmd?p=first&p=two',null);
  assert.deepEqual(receivedRequests.at(-1),{method:'POST',body:'{"x":"two words"}'});
  assert.deepEqual(receivedHeaders.at(-1)['x-client'],['cmd']);
  assert.equal(await page.locator('#collection').getByRole('button',{name:'PATCH Request cURL',exact:true}).count(),1);

  const powershell=[
   "curl.exe --url '"+endpoint+"/curl/powershell?keep=yes'",
   "-G --data-urlencode 'q=a & b' --url-query '+q=again'",
   "--user '"+username+":"+password+"' --header 'X-Client: it''s PowerShell'"
  ].join(' '+String.fromCharCode(96)+'\r\n  ');
  assert.equal(await paste(powershell),true);
  await pane('Auth');
  assert.equal(await editor.getByLabel('Username',{exact:true}).inputValue(),username);
  await sendAndVerify(page,'/curl/powershell?keep=yes&q=again&q=a%20%26%20b',basicHeader);
  assert.deepEqual(receivedRequests.at(-1),{method:'GET',body:''});
  assert.deepEqual(receivedHeaders.at(-1)['x-client'],["it's PowerShell"]);

  assert.equal(await paste("curl '"+endpoint+"/curl/form' --form 'name=hello world' --form-string 'note=@literal'"),true);
  await sendAndVerify(page,'/curl/form',null);
  const [contentType]=receivedHeaders.at(-1)['content-type'];
  assert.match(contentType,/^multipart\/form-data; boundary=celi-/);
  assert.equal(receivedRequests.at(-1).method,'POST');
  assert.match(receivedRequests.at(-1).body,/name="name"\r\n\r\nhello world\r\n/);
  assert.match(receivedRequests.at(-1).body,/name="note"\r\n\r\n@literal\r\n/);

  const finalCount=calls.length;
  assert.equal(await paste("curl '"+endpoint+"/curl/no-file' --data-binary @dummy-file.txt"),true);
  await waitForText(page,'notice','Referensi file cURL');
  assert.equal(await urlInput.inputValue(),endpoint+'/curl/form');
  assert.equal(calls.length,finalCount);
 }finally{
  if(trace)await context.tracing.stop({path:path.join(trace,'curl-paste.zip')});
  await context.close();
 }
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
   const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true,colorScheme:'dark'});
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
      prefix:'/postman',bearerPath:'/postman/bearer',basicPath:'/postman/basic?layer=folder',
      screenshotDir:process.env.CELI_SCREENSHOT_DIR,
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
  await verifyLayout(browser,url);
  console.log('LULUS UI: tab, resize respons via keyboard, tema, dan lebar mobile.');
  await verifyRequestEditing(browser,url,endpoint);
  console.log('LULUS editor: query dua arah, path, header berulang, globals dan skrip sebelum/sesudah respons.');
  await verifyBulkEditing(browser,url,endpoint);
  console.log('LULUS Bulk Edit: paste Params dan Headers, sinkronisasi dua arah, validasi baris, pengiriman, dan reload.');
  await verifyWorkspaceResources(browser,url,endpoint);
  console.log('LULUS workspace: delapan menu, dropdown tema, koleksi dari spec, dataset runner, mock HTTP, toolset, dan flow.');
  await verifyYAMLSpecs(browser,url,endpoint);
  console.log('LULUS Specs YAML: impor .yaml/.yml, validasi, preview, reload, unduh sumber, buat koleksi, dan pengiriman dummy.');
  await verifyCurlPaste(browser,url,endpoint);
  console.log('LULUS paste cURL dan Code: Bash, Windows CMD, PowerShell, data request, lima format snippet, salin, dan round-trip.');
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
