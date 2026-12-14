'use strict';

function scriptWorker(){
 'use strict';
 const publish=self.postMessage.bind(self);

 function variableStore(values,changes){
  return Object.freeze({
   get:key=>values.get(String(key)),
   has:key=>values.has(String(key)),
   set(key,value){values.set(String(key),String(value));changes?.set(String(key),String(value));},
   unset(key){values.delete(String(key));changes?.set(String(key),null);}
  });
 }

 function headerStore(entries,editable){
  const headers={
   get(name){return entries.filter(([key])=>key.toLowerCase()===String(name).toLowerCase()).map(([,value])=>value).join(', ')||undefined;},
   has(name){return entries.some(([key])=>key.toLowerCase()===String(name).toLowerCase());}
  };
  if(editable){
   headers.add=header=>{entries.push([String(header.key),String(header.value)]);};
   headers.remove=name=>{
    for(let index=entries.length-1;index>=0;index--){
     if(entries[index][0].toLowerCase()===String(name).toLowerCase())entries.splice(index,1);
    }
   };
   headers.upsert=header=>{headers.remove(header.key);headers.add(header);};
  }
  return Object.freeze(headers);
 }

 function expectation(actual){
  function verify(ok,message){if(!ok)throw Error(message);}
  const chain={
   equal(expected){verify(actual===expected,'Nilai berbeda dari yang diharapkan.');},
   eql(expected){verify(JSON.stringify(actual)===JSON.stringify(expected),'Nilai berbeda dari yang diharapkan.');},
   include(expected){verify(actual?.includes?.(expected),'Nilai yang dicari tidak ditemukan.');},
   property(key,value){
    verify(actual!=null&&Object.hasOwn(actual,key),'Properti tidak ditemukan: '+key);
    if(arguments.length===2)verify(actual[key]===value,'Nilai properti berbeda: '+key);
    return expectation(actual[key]);
   },
   get true(){verify(actual===true,'Nilai harus true.');},
   get false(){verify(actual===false,'Nilai harus false.');},
   get exist(){verify(actual!=null,'Nilai tidak ditemukan.');}
  };
  chain.to=chain;chain.be=chain;chain.have=chain;
  return Object.freeze(chain);
 }

 self.onmessage=async({data})=>{
  const {script,input}=data;
  const globals=new Map(input.globals);
  const locals=new Map(input.locals);
  const variables=new Map(input.variables);
  const environment=new Map(input.environment);
  const iteration=new Map(input.iterationData);
  const globalChanges=new Map();
  const headers=input.request.headers;
  const tests=[];
  const logs=[];
  function log(...values){
   if(logs.length>=30)return;
   logs.push(values.map(value=>{
    try{return typeof value==='string'?value:(JSON.stringify(value)??String(value));}
    catch{return String(value);}
   }).join(' ').slice(0,1000));
  }
  const response=input.response;
  const code=response?Number(response.status.split(' ')[0]):0;
  const pm=Object.freeze({
   globals:variableStore(globals,globalChanges),
   environment:Object.freeze({get:key=>environment.get(String(key)),has:key=>environment.has(String(key))}),
   iterationData:Object.freeze({get:key=>iteration.get(String(key)),has:key=>iteration.has(String(key))}),
   variables:Object.freeze({
    get:key=>locals.get(String(key))??variables.get(String(key))??globals.get(String(key)),
    has:key=>locals.has(String(key))||variables.has(String(key))||globals.has(String(key)),
    set:(key,value)=>locals.set(String(key),String(value)),
    unset:key=>locals.delete(String(key))
   }),
   request:Object.freeze({...input.request,headers:headerStore(headers,!response)}),
   response:response?Object.freeze({
    code,status:response.status.replace(/^\d+\s*/,''),responseTime:response.duration,
    text:()=>response.body,json:()=>JSON.parse(response.body),
    headers:headerStore(Object.entries(response.headers).flatMap(([key,values])=>values.map(value=>[key,value])),false),
    to:{have:{status(expected){if(code!==expected)throw Error('Status '+code+', diharapkan '+expected+'.');}}}
   }):undefined,
   expect:expectation,
   test(name,callback){
    if(tests.length>=50)return;
    const rule=String(name).slice(0,240);
    tests.push(Promise.resolve().then(callback).then(
     ()=>({rule,passed:true}),
     error=>({rule,passed:false,detail:String(error?.message??error).slice(0,400)})
    ));
   }
  });
  try{
   const run=new Function('pm','console','"use strict"; return (async()=>{\n'+script+'\n})();');
   await run(pm,Object.freeze({log,info:log,warn:log,error:log}));
   publish({globalChanges:[...globalChanges].slice(0,200),locals:[...locals].slice(0,200),headers:headers.slice(0,200),checks:await Promise.all(tests),logs});
  }catch(error){publish({error:String(error?.message??error).slice(0,400),logs});}
 };
}

window.addEventListener('message',event=>{
 if(event.source!==parent||event.data?.type!=='celi-run-script')return;
 const {id,script,input}=event.data;
 const source=URL.createObjectURL(new Blob(['('+scriptWorker.toString()+')()'],{type:'text/javascript'}));
 const worker=new Worker(source);
 let finished=false;
 function finish(result){
  if(finished)return;
  finished=true;
  clearTimeout(timer);
  worker.terminate();
  URL.revokeObjectURL(source);
  parent.postMessage({type:'celi-script-result',id,result},event.origin);
 }
 const timer=setTimeout(()=>finish({error:'Waktu eksekusi skrip melebihi 2 detik.'}),2000);
 worker.onmessage=message=>finish(message.data);
 worker.onerror=()=>finish({error:'Runtime skrip gagal dijalankan.'});
 worker.postMessage({script,input});
},{once:true});
