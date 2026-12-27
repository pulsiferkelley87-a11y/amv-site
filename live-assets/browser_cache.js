/* Disposable, authenticated display copies only. No service worker or offline bypass. */
(() => {
 'use strict';
 const DB='one-amv-display-cache-v1',LIMIT=64*1024*1024,COUNT=128;
 const routes=new Set(['curve','quote','evolution','major-index']),iso=/^\d{4}-\d{2}-\d{2}$/,sha=/^[a-f0-9]{64}$/;
 const encode=new TextEncoder(),stable=o=>JSON.stringify(Object.entries(o).sort(([a],[b])=>a.localeCompare(b)));
 let dbPromise=null,createdDatabase=false,disabled=false,owner='',epoch=0,lastProof=null,authFlight=null;
 const groups=new Map();let invalidate=()=>{};
 const channel=typeof BroadcastChannel==='function'?new BroadcastChannel(DB):null;
 const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(text))),x=>x.toString(16).padStart(2,'0')).join('');
 function database(){
  if(disabled||!globalThis.indexedDB||!globalThis.crypto?.subtle)return Promise.resolve(null);
  if(dbPromise)return dbPromise;
  dbPromise=new Promise(resolve=>{
   let settled=false,request;const finish=value=>{if(settled){value?.close();return;}settled=true;clearTimeout(timer);resolve(value);};
   const timer=setTimeout(()=>finish(null),1500);
   try{request=indexedDB.open(DB,1);}catch{finish(null);return;}
   request.onupgradeneeded=event=>{createdDatabase=event.oldVersion===0;for(const name of ['entries','lru'])if(!request.result.objectStoreNames.contains(name))request.result.createObjectStore(name,{keyPath:'key'});};
   request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>db.close();finish(db);};
   request.onerror=request.onblocked=()=>finish(null);
  });return dbPromise;
 }
 async function transaction(mode,operation){
  const db=await database();if(!db)return null;
  return new Promise(resolve=>{
   let tx,value=null,done=false;const finish=result=>{if(done)return;done=true;clearTimeout(timer);resolve(result);};
   const timer=setTimeout(()=>{try{tx?.abort();}catch{}finish(null);},1500);
   try{tx=db.transaction(['entries','lru'],mode);tx.oncomplete=()=>finish(value);tx.onerror=tx.onabort=()=>finish(null);operation(tx,v=>{value=v;});}catch{finish(null);}
  });
 }
 async function removeOwner(who){
  if(!who)return;
  await transaction('readwrite',tx=>{if(who==='*'){tx.objectStore('entries').clear();tx.objectStore('lru').clear();return;}const r=tx.objectStore('lru').getAll();r.onsuccess=()=>{for(const row of r.result)if(row.owner===who){tx.objectStore('entries').delete(row.key);tx.objectStore('lru').delete(row.key);}};});
 }
 function invalidateOwner(broadcast=true){
  const prior=owner;owner='';++epoch;lastProof=null;groups.clear();invalidate();
  void removeOwner(prior||'*');if(broadcast)channel?.postMessage({type:'invalidate',owner:prior||'*'});
 }
 async function authorize(signal){
  if(!await database())return null;
  if(!authFlight){
   const attemptEpoch=epoch;
   const task=fetch('/account/menu/',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{Accept:'application/json'}}).then(async response=>{
    if(response.status===401||response.status===403){invalidateOwner();throw Error('登录已失效，请重新登录');}
    if(!response.ok)return null;
    const data=await response.json(),uid=String(data.uid||'');
    if(attemptEpoch!==epoch||!/^[1-9][0-9]{0,19}$/.test(uid))return null;
    if(owner&&owner!==uid)invalidateOwner();
    owner=uid;return {owner:uid,epoch};
   }).catch(error=>{if(error.message==='登录已失效，请重新登录')throw error;return null;});
   authFlight=task;task.finally(()=>{if(authFlight===task)authFlight=null;}).catch(()=>{});
  }
  const context=await authFlight;if(signal?.aborted)throw signal.reason||new DOMException('请求已取消','AbortError');return valid(context)?context:null;
 }
 const valid=t=>Boolean(t&&t.owner===owner&&t.epoch===epoch);
 const guarded=(tx,fn)=>()=>{try{fn();}catch{try{tx.abort();}catch{}}};
 async function get(key,ticket){
  if(!valid(ticket))return null;
  const entry=await transaction('readwrite',(tx,set)=>{
   const r=tx.objectStore('entries').get(key);r.onsuccess=()=>{set(r.result||null);const m=tx.objectStore('lru').get(key);m.onsuccess=()=>{if(m.result)tx.objectStore('lru').put({...m.result,used:Date.now()});};};
  });
  if(!entry||!valid(ticket))return null;
  try{if(entry.owner!==ticket.owner||entry.key!==key||await digest(entry.body)!==entry.digest)throw Error('invalid cache');const result=JSON.parse(entry.body);return valid(ticket)?result:null;}catch{await transaction('readwrite',tx=>{tx.objectStore('entries').delete(key);tx.objectStore('lru').delete(key);});return null;}
 }
 async function put(key,data,ticket){
  if(!valid(ticket))return;
  let body,hash,bytes;try{body=JSON.stringify(data);bytes=encode.encode(body).byteLength;if(bytes>LIMIT)return;hash=await digest(body);}catch{return;}
  if(!valid(ticket))return;
  await transaction('readwrite',tx=>{
   const r=tx.objectStore('lru').getAll();r.onsuccess=guarded(tx,()=>{
    if(!valid(ticket)){tx.abort();return;}
    const rows=r.result.filter(x=>x.key!==key).sort((a,b)=>a.used-b.used||a.key.localeCompare(b.key));let total=rows.reduce((n,r)=>n+r.bytes,bytes),count=rows.length+1;
    while(rows.length&&(total>LIMIT||count>COUNT)){const old=rows.shift();total-=old.bytes;--count;tx.objectStore('entries').delete(old.key);tx.objectStore('lru').delete(old.key);}
    tx.objectStore('entries').put({key,owner:ticket.owner,body,digest:hash});tx.objectStore('lru').put({key,owner:ticket.owner,bytes,used:Date.now()});
   });
  });
 }
 const metaKey=params=>stable({view:params.startup==='1'?'startup':params.view||'history',date:params.date||''});
 const proofKey=params=>params.cache_window==='1'?JSON.stringify([metaKey(params),'closed-window']):metaKey(params);
 async function beginMetadata(params,signal,held,prefetch){
  function start(token){
   if(!prefetch||signal?.aborted)return;
   const started=epoch;
   prefetch(token,()=>started===epoch);
  }
  // A held token or a newly created database can choose the request up front.
  // Catalog contents still require the freshly confirmed owner and generation.
  if(owner&&held?.owner===owner)start(held.token);
  else if(!dbPromise&&await database()&&createdDatabase)start();
  const ticket=await authorize(signal);if(!ticket)return null;
  const key=JSON.stringify([ticket.owner,'catalog',metaKey(params)]),catalog=held?.owner===ticket.owner&&held.storageKey===key?held:await get(key,ticket);
  return {...ticket,key,catalog:catalog&&Array.isArray(catalog.entities)&&catalog.token&&catalog.generation?catalog:null};
 }
 async function acceptMetadata(ticket,params,data){
  if(!valid(ticket))return;
  lastProof={ticket,params:proofKey(params),version:data.liveVersion||params.version||'',data,batch:null,confirmed:performance.now()};
  if(!data.catalogUnchanged&&Array.isArray(data.entities)&&data.catalogToken&&data.generation)await put(ticket.key,{token:data.catalogToken,generation:data.generation,entities:data.entities},ticket);
 }
 function denied(){invalidateOwner();}
 async function prepare(route,query,batch,fetchMetadata,signal){
  if(!routes.has(route)||!iso.test(query.start||'')||!iso.test(query.end||'')||query.start>query.end||(query.period||'D')!=='D')return null;
  const multi=Boolean(query.days&&query.days!=='1');
  if(multi&&(
   !['3','5'].includes(query.days)||route!=='evolution'||query.view!=='intraday'||query.intraday!=='1'||
   query.date!==query.end||query.sample!==query.days||(query.adjust||'qfq')!=='qfq'||!sha.test(query.archive_generation||'')||
   !['sw2','dcConcept','dcStyle'].includes(query.tax)||!['net','active_pct'].includes(query.metric)||
   (query.auto||'1')!=='1'||(query.direction||'both')!=='both'||query.keys||query.prices
  ))return null;
  if(!await database())return null;
  const params={view:query.view||'history',...(query.date?{date:query.date}:{}),...(query.version?{version:query.version}:{}),...(multi?{cache_window:'1'}:{})};
  const identity=proofKey(params),group=JSON.stringify([batch,identity,params.version||'']);let pending=groups.get(group);
  if(pending?.confirmed!=null&&performance.now()-pending.confirmed>1000){groups.delete(group);pending=null;}
  if(!pending){
   if(lastProof&&valid(lastProof.ticket)&&lastProof.params===identity&&lastProof.version===(params.version||'')&&lastProof.batch===null&&performance.now()-lastProof.confirmed<=1000){lastProof.batch=group;pending=Promise.resolve(lastProof);}
   else if(multi)return null; // Only piggyback on the archive navigation already required for this view.
   else pending=(async()=>{const result=await fetchMetadata(params,AbortSignal.timeout(10000));if(!result.response.ok){if([401,403].includes(result.response.status))denied();throw Error(result.data.error||'无法确认数据版本，请重试');}const proof=lastProof;return proof&&proof.data===result.data&&valid(proof.ticket)&&proof.params===identity&&proof.version===(params.version||'')?proof:null;})();
   const task=pending;task.then(proof=>{if(proof){proof.batch=group;task.confirmed=proof.confirmed;}else if(groups.get(group)===task)groups.delete(group);},()=>{if(groups.get(group)===task)groups.delete(group);});
   groups.set(group,pending);while(groups.size>12)groups.delete(groups.keys().next().value);
  }
  const proof=await pending;if(signal?.aborted)throw signal.reason||new DOMException('请求已取消','AbortError');
  if(!proof||!valid(proof.ticket))return null;
  const meta=proof.data,hint=meta.displayCache;if(!hint||hint.schema!==1||!hint.tokens?.[route]||meta.generation!==query.generation)return null;
  if(query.start<(hint.historyStart||''))return null;
  const q={...query};let persistent=false,token=hint.tokens[route],closedDays;
  if(multi){
   const closed=hint.closedWindows?.[q.days];
   if(!hint.archived||q.version!==meta.liveVersion||!iso.test(hint.serviceDay||'')||q.end>=hint.serviceDay||!closed||
      q.archive_generation!==meta.intradayArchiveGeneration||q.archive_generation!==closed.archiveGeneration||
      (q.board_quote_revision||'')!==closed.boardQuoteRevision||q.start!==closed.start||q.end!==closed.end||
      !sha.test(closed.token||'')||!Array.isArray(closed.days)||closed.days.length!==Number(q.days)||
      closed.days[0]!==q.start||closed.days.at(-1)!==q.end||
      !closed.days.every((day,i)=>iso.test(day)&&(!i||day>closed.days[i-1])))return null;
   token=closed.token;closedDays=closed.days;persistent=true;
  }else if(q.view==='intraday'){
   if(!hint.archived||q.date!==q.start||q.start!==q.end||q.version!==meta.liveVersion)return null;
   persistent=q.end<hint.serviceDay;
  }else{
   const closed=q.end<hint.serviceDay&&q.end<=hint.closedThrough&&q.generation===hint.historyGeneration&&!(route==='evolution'&&q.intraday!=='0'||route==='major-index'&&q.intraday==='1');
   if(closed){q.view='history';delete q.version;persistent=true;}
   else if(q.view!=='live'||!q.version||q.version!==meta.liveVersion)return null;
   // An explicitly pinned live frame may be reused in this session only.
   // Never relabel it as accepted history or persist a provisional observation.
  }
  const ticket={...proof.ticket,key:JSON.stringify([proof.ticket.owner,'display',token,route,stable(q)])};
  return {query:q,ticket,persistent,closedDays,data:null};
 }
 function validDisplay(prepared,data){
  if(!data||data.error||data.provisional||data.provisional_date||data.generation!==prepared.query.generation)return false;
  if(!prepared.closedDays)return true;
  const {closedDays,query}=prepared;
  return data.kind==='intraday'&&data.window_days===closedDays.length&&data.sampling_minutes===Number(query.sample)&&
   data.liveVersion===query.version&&typeof data.last==='string'&&data.last.startsWith(query.end+'T15:00:00')&&
   Array.isArray(data.days)&&data.days.length===closedDays.length&&closedDays.every((day,i)=>day===data.days[i]);
 }
 async function read(prepared){
  if(!prepared.persistent)return null;
  const cached=await get(prepared.ticket.key,prepared.ticket);
  return validDisplay(prepared,cached)?cached:null;
 }
 async function save(prepared,data){
  if(!prepared?.persistent||!valid(prepared.ticket)||!validDisplay(prepared,data))return;
  await put(prepared.ticket.key,data,prepared.ticket);
 }
 channel?.addEventListener('message',e=>{if(e.data?.type==='invalidate'&&(e.data.owner===owner||e.data.owner==='*'))invalidateOwner(false);});
 addEventListener('focus',()=>{lastProof=null;groups.clear();});
 addEventListener('submit',event=>{const form=event.target;if(form instanceof HTMLFormElement&&new URL(form.action,location.href).pathname==='/logout/')invalidateOwner();},true);
 addEventListener('pagehide',()=>{++epoch;lastProof=null;groups.clear();});
 window.OneAMVDisplayCache={beginMetadata,acceptMetadata,prepare,read,save,denied,isCurrent:valid,setInvalidator:callback=>{invalidate=callback;}};
})();
