/* One-AMV local workbench: no external scripts, fonts or network services. */
'use strict';
const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
$('time-controls-slot').append(document.querySelector('.price-time-controls'));
const TAX={sw2:'申万二级',dcConcept:'东财概念',dcStyle:'东财风格',stocks:'个股'},MET={net:'指数贡献',price:'涨跌贡献',shares:'流通股贡献',activity:'活跃度贡献',ipo:'新股上市贡献',active_pct:'AMV涨跌幅'};
const metricUnit=()=>S.metric==='active_pct'?'%':'‰';
const metricScale=()=>S.metric==='active_pct'?1:10;
const axisValue=v=>{const rounded=Number(v.toFixed(1));return (Object.is(rounded,-0)?0:rounded).toFixed(1);};
const metricValue=x=>x==null||!Number.isFinite(x)?'—':fmt(x*metricScale())+metricUnit();
const COLORS=['#a7a0f1','#6ec7d4','#dc98c6','#a3bc81','#dbab78','#90aed8'];
const INDEX_LABELS={'000001.SH':'上证指数','399006.SZ':'创业板指','000688.SH':'科创50','000300.SH':'沪深300','000852.SH':'中证1000','932000.CSI':'中证2000'},INDEX_COLORS={'000001.SH':'#bc94e8','399006.SZ':'#61c8c0','000688.SH':'#e387ac','000300.SH':'#74a8ed','000852.SH':'#a6ce72','932000.CSI':'#e88174'};
let EVOLUTION={kind:'daily'},hoverKey=null,hoverSeries=null;const hiddenAuto=new Set(),branchColors=new Map();
function branchColor(key){if(!branchColors.has(key)){const palette=[...COLORS,'#d1c66e','#72b79a','#bb9b85','#7ba8bc','#c193a7','#a4b3cf','#b8b37d','#a18fbe','#d4a58b','#88c0be'];branchColors.set(key,palette[branchColors.size%palette.length]);}return branchColors.get(key);}
const numberFormat=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2,useGrouping:false});
const rounded=x=>{const n=Number(Number(x).toFixed(2));return Object.is(n,-0)?0:n;};
const num=x=>x==null||!Number.isFinite(x)?'—':numberFormat.format(rounded(x));
const fmt=x=>x==null?'—':(rounded(x)>0?'+':rounded(x)<0?'−':'')+num(Math.abs(rounded(x)));
const hiddenMA=new Set();let overlayUid=0;
const hasMA=s=>!INTRADAY_VIEW&&S.ma10&&(s.id==='one'||s.id==='original')&&!hiddenMA.has(s.id);
const sign=x=>x>1e-10?'up':x< -1e-10?'down':'';
let META,ENT,DATA,seq=0,plotSeq=0,plotSig='',page=0,memberPage=0,overlays=[],fullRelations=false,charts={price:[],contribution:[]};
const S={start:'',end:'',tax:'sw2',metric:'net',focus:null,via:null,board:null,stock:null,boardOpen:false,stockOpen:false,period:'D',timePreset:'20',adjust:'qfq',one:true,ma10:true,intradayMean:true,original:false,originalType:'line',quoteType:'line',majorIndices:[],majorMetric:'active',evolutionDirection:'both'};
const responseCache=new Map(),inflightResponses=new Map();let responseEpoch=0,chartAbort=null,rankAbort=null,pendingRanks=null,chartLoading=false;
const paneStates={price:'loading',contribution:'loading'};let dailySnapshot=null,dailyBuffer=null,dailyWarmAbort=null,dailyWarmTimer=null,previewModel=null;
let periodTransition=null,stockRankingRead=null,selectionRead=null;
function lockPeriodResearch(locked){
 // Stale rows and exports cannot be acted on. The two classification
 // selectors and the directory search stay available while the date changes.
 for(const node of $('research').querySelectorAll('.research-period-data,.list-actions,#all-stocks,#stock-list-mode'))node.inert=locked;
}
function setPaneState(which,state,message=''){
 paneStates[which]=state;
 const el=$(which+'-load'),hasData=charts[which].some(s=>s.records.length);
 const switching=periodTransition&&!periodTransition.chartReady&&(which!=='price'||!periodTransition.keepPrice);
 const prior=switching&&hasData&&state==='loading'&&periodTransition.previous;
 el.hidden=state==='ready'||state==='loading'&&hasData&&!switching&&!message;
 el.classList.toggle('has-data',Boolean(hasData&&!switching||prior));
 el.querySelector('span').textContent=prior?(message||'正在更新')+'，图中仍为'+prior:message||(which==='price'?'正在加载行情…':'正在加载演变…');
 el.querySelector('button').hidden=state!=='error';$(which+'-pane').setAttribute('aria-busy',String(state==='loading'));
}
async function switchPeriod(key,change,{category=false,target=null}={}){
 if(!META){
  pendingStartupPeriod={key,change};
  flashNotice('正在读取目录，完成后切换周期');return;
 }
 pendingStartupPeriod=null;
 if(periodTransition?.accessDenied||periodTransition?.key===key&&periodTransition.loading)return;
 const started=readClock();
 const previous=periodTransition?.previous||(!panCommitPending&&plotSig&&!chartLoading&&
  [S.start===S.end?S.end:S.start+' 至 '+S.end,INTRADAY_VIEW?'分时':'日线',TAX[S.tax]].join(' · '));
 if(drag?.cancel)drag.cancel();clearTimeout(wheelTimer);wheelTimer=null;
 const stockScope=category&&!S.board&&STOCK_DATA&&stockListBindings.get(STOCK_DATA);
 const heldStock=stockScope&&stockScope===stockListScope(stockRankingParams(baseParams()))?STOCK_DATA:null;
 const keepPrice=category&&!panCommitPending&&reuseCategoryPrice();
 const priceBuffer=keepPrice&&dailyBuffer?.snapshot===dailySnapshot?dailyBuffer?.series:null;
 panCommitPending=false;
 const transition={key,change,category,keepPrice,priceBuffer,heldStock,stockScope,loading:true,chartReady:false,
  previous,target:target||(!category&&periodTransition?.target),queuedTax:!category&&periodTransition?.queuedTax};
 periodTransition=transition;++viewEpoch;++seq;++plotSeq;plotSig='';chartLoading=false;
 cancelResponseReads();DATA=BOARD_DATA=null;STOCK_DATA=heldStock;
 // A hidden pane may stay offscreen after this change. Its old rows must
 // never reappear under the new scope before the deferred read starts.
 clearResearch(Boolean(heldStock));
 const research=$('research'),status=$('research-period-status'),retry=$('research-period-retry');
 research.classList.add('period-loading');research.classList.remove('period-load-failed');
 research.classList.toggle('period-keep-stocks',Boolean(heldStock));
 lockPeriodResearch(true);
 status.textContent=category?'正在刷新板块榜单和详情…':'正在刷新榜单和详情…';retry.hidden=true;
 $('export-rank').disabled=$('export-members').disabled=true;
 if(!keepPrice)$('market-summary').innerHTML='';
 $('price-tip').hidden=$('contribution-tip').hidden=true;
 setPaneState('price',keepPrice?'ready':'loading');setPaneState('contribution','loading');
 try{
  const result=change();freezeViewRead(true);recordTiming('period-feedback',started);await result;
 }catch(error){
  if(periodTransition===transition)setStatus(error.message,true);
 }finally{
  recordTiming('period-chart',started,periodTransition!==transition?'cancelled':transition.chartReady&&!transition.accessDenied?'ok':'error');
  if(periodTransition===transition){
   transition.loading=false;freezeViewRead(false);
   if(transition.chartReady&&!transition.accessDenied){
    periodTransition=null;lockPeriodResearch(false);research.classList.remove('period-loading','period-keep-stocks');status.textContent='';
    if(!S.focus)renderDetailPanel();
    if(transition.target){
     const {generation,key,code}=transition.target;
     if(generation===LIVE_GENERATION&&ENT.get(key)?.code===code)navigateResearch(key);
     else flashNotice('数据目录已更新，请重新选择标的');
    }
   }else{
    if(transition.accessDenied){
     transition.keepPrice=false;transition.heldStock=transition.target=transition.previous=null;research.classList.remove('period-keep-stocks');
     clearViewData('登录或访问资格已变化，请重新登录确认');setDisplayAsOf('');transition.chartReady=false;
    }else{
     const keepStocks=transition.heldStock===STOCK_DATA&&transition.stockScope===stockListScope(stockRankingParams(baseParams()));
     if(!keepStocks){STOCK_DATA=null;research.classList.remove('period-keep-stocks');}
     clearResearch(keepStocks);
    }
    research.classList.remove('period-loading');research.classList.add('period-load-failed');status.textContent=transition.accessDenied?'登录或访问资格已变化':'榜单和详情暂未更新';retry.hidden=Boolean(transition.accessDenied);
    if(!transition.chartReady){
     if(!transition.keepPrice)setPaneState('price','error','行情暂未更新');
     setPaneState('contribution','error','演变暂未更新');
     if(!$('status').classList.contains('error'))setStatus(category?'板块分类暂未更新，请重试':'周期暂未更新，请重试',true);
    }
   }
  }
 }
}
function retryPeriodTransition(){
 if(periodTransition&&!periodTransition.loading&&!periodTransition.accessDenied)return switchPeriod(periodTransition.key,periodTransition.change,{category:periodTransition.category,target:periodTransition.target});
}
function applyBoardCategory(tax){
 S.tax=tax;S.focus=S.via=S.board=S.stock=null;S.boardOpen=S.stockOpen=false;researchNotice='';locateSelection=null;
 syncViewControls();
}
function changeBoardCategory(tax,target=null){
 const key='tax-'+tax;
 if(!['sw2','dcConcept','dcStyle'].includes(tax)||periodTransition?.accessDenied)return;
 if(!META){
  S.tax=tax;
  for(const button of document.querySelectorAll('[data-tax]')){
   const active=button.dataset.tax===tax;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
  }
  return;
 }
 if(periodTransition?.loading){
  periodTransition.target=target;
  if(!periodTransition.readingChart){
   // Keep the destination metadata read. Apply the last choice to its chart,
   // without starting a request against the prior date or prior generation.
   periodTransition.queuedTax=tax;
   syncViewControls();return;
  }
 }
 if(S.tax===tax&&periodTransition?.key!==key)return;
 return switchPeriod(key,()=>{applyBoardCategory(tax);return update();},{category:true,target});
}
function clearDailyBuffer(){clearTimeout(dailyWarmTimer);dailyWarmAbort?.abort();dailySnapshot=dailyBuffer=previewModel=null;}
function cancelResponseReads(){clearDailyBuffer();++responseEpoch;for(const entry of inflightResponses.values())entry.controller.abort();inflightResponses.clear();chartAbort?.abort();rankAbort?.abort();stockRankingRead?.controller.abort();selectionRead?.controller.abort();pendingRanks=null;}
function clearResponseCache(){stopStartupChart();cancelResponseReads();responseCache.clear();if(typeof clearCurveSnapshots==='function')clearCurveSnapshots();if(typeof clearInsightCache==='function')clearInsightCache();}
function subscribeResponse(entry,signal,onPending){
 return new Promise((resolve,reject)=>{let finished=false;const consumer={onPending};entry.consumers.add(consumer);
  const finish=(callback,value)=>{if(finished)return;finished=true;signal?.removeEventListener('abort',cancel);entry.consumers.delete(consumer);if(!entry.done&&!entry.consumers.size){entry.controller.abort();if(inflightResponses.get(entry.key)===entry)inflightResponses.delete(entry.key);}callback(value);};
  const cancel=()=>finish(reject,new DOMException('请求已取消','AbortError'));signal?.addEventListener('abort',cancel,{once:true});
  entry.promise.then(d=>finish(resolve,d),e=>finish(reject,e));if(signal?.aborted)cancel();
 });
}
let metadataCatalog=null,startupChartRead=null,startupBoardRead=null;
// Session-local timings only. Use fixed labels, never URLs, account IDs or symbols.
const workbenchTimings=[];
function readClock(){return globalThis.performance?.now()??Date.now();}
function recordTiming(stage,start,result='ok'){
 workbenchTimings.push({stage,ms:Math.round(readClock()-start),result});
 if(workbenchTimings.length>256)workbenchTimings.shift();
}
// A hint on deliberate navigation only. Never contact a third-party origin
// or prefetch a protected resource. Local previews and LAN readers stay local.
function prepareSiteNavigation(){
 if(globalThis.location?.origin!=='https://amv.onechartlab.com'||globalThis.navigator?.connection?.saveData)return;
 const header=document.querySelector('.site-header');
 if(!header)return;
 const allowed=new Set(['https://onechartlab.com','https://into.onechartlab.com','https://calc.onechartlab.com','https://simu.onechartlab.com']);
 function prepare(event){
  if(!event.isTrusted||!allowed.size)return;
  const origin=event.target.closest?.('a[href]')?.origin;
  if(!allowed.delete(origin))return;
  const hint=document.createElement('link');
  hint.rel='preconnect';hint.href=origin;document.head.appendChild(hint);
 }
 for(const event of ['pointerover','focusin'])header.addEventListener(event,prepare,{passive:true});
}
function workbenchStage(route,q){
 if(route==='rank-insights')return q.compact?'rows':'trend';
 if(route==='state')return q.detail_only?'detail':q.tax==='stocks'?'stocks':'boards';
 if(route==='meta')return q.startup?'startup-meta':q.cache_context?'cache-meta':'meta';
 return route;
}
// One recovery per original request, including every poll of its pending curve.
// Weak keys expire with the request and contain no URL or account information.
const recoveredTransports=new WeakSet();
// This label only groups reads from one page in the reader's anonymous counters.
// Never put it in a URL, auth decision, browser store or response cache key.
const readPageTag=globalThis.crypto?.randomUUID?.()?.replaceAll('-','')||'';
let lastDirectoryRetry=null;
function allowDirectoryRetry(generation){
 const now=readClock();
 if(lastDirectoryRetry&&lastDirectoryRetry.generation===generation&&now-lastDirectoryRetry.at<30000)return false;
 lastDirectoryRetry={generation,at:now};return true;
}
async function readWorkbenchJSON(route,q,signal,background=false){
 const stage=workbenchStage(route,q),url='/api/'+route+'?'+new URLSearchParams(q);
 // The existing request owns the timeout and all subscribers. Do not retry
 // background rows, rate limits, access denials, failed data or stale versions.
 const budget=['startup-meta','meta','cache-meta','evolution'].includes(stage)?2:
  ['boards','stocks','detail','trend'].includes(stage)||stage==='curve'&&q.key==='one'?1:0;
 for(let attempt=0;;attempt++){
  signal?.throwIfAborted();
  const start=readClock();
  let response,body;
  try{
   response=await fetch(url,{signal,...(readPageTag?{headers:{'X-AMV-Page':readPageTag}}:{})});
   recordTiming(stage,start,'headers');
   const received=readClock();
   try{body=await response.json();}
   catch(error){
    if(![401,403,502,504].includes(response.status))throw error;
    body={error:[401,403].includes(response.status)?'登录或访问资格已变化':'网关暂时不可用'};
   }
   recordTiming(stage,received,'body');
   signal?.throwIfAborted();
  }catch(error){
   recordTiming(stage,start,signal?.aborted?'cancelled':response?'body-failed':'connect-failed');
   // A failed fetch or interrupted successful response can be read again.
   // Parse failures, offline devices, status errors and aborts stay terminal.
   const safe=['meta','state','evolution','major-index','curve','quote','rank-insights'].includes(route);
   if(!signal||signal.aborted||background||!safe||stage==='rows'||globalThis.navigator?.onLine===false||
      error?.name!=='TypeError'||(response&&response.status!==200)||attempt>0||recoveredTransports.has(signal))throw error;
   recoveredTransports.add(signal);
   if(stage==='startup-meta'&&typeof setStatus==='function')setStatus('连接中断，正在重新连接…');
   const waiting=readClock();
   await waitCurve(350+Math.random()*300,signal);
   recordTiming(stage,waiting,'reconnect');
   continue;
  }
  recordTiming(stage,start,response.status||'ok');
  const transient=[502,504].includes(response.status)||response.status===503&&
   (body?.busy===true||/^(图表请求|待计算请求)较多/.test(body?.error));
  if(!transient||background||!signal||attempt>=budget||body?.refresh)return {response,data:body};
  const retry=response.headers?.get('Retry-After')?.trim();
  const minimum=!retry?0:/^\d+$/.test(retry)?Number(retry)*1000:Date.parse(retry)-Date.now();
  if(!Number.isFinite(minimum)||minimum>10000)return {response,data:body};
  const delay=Math.max(minimum,500*2**attempt)+Math.random()*350;
  if(stage==='startup-meta'&&typeof setStatus==='function')setStatus('服务繁忙，正在自动重试…');
  const waiting=readClock();
  await waitCurve(delay,signal);
  recordTiming(stage,waiting,'retry');
 }
}
const queryIdentity=query=>JSON.stringify(Object.entries(query).sort());
function stopStartupChart(){
 const pending=startupChartRead;startupChartRead=null;pending?.controller.abort();
 const board=startupBoardRead;startupBoardRead=null;board?.controller.abort();
}
function startupChartQuery(meta){
 const plan=meta.startupChart,status=meta.liveService;
 if(plan?.schema!==1||typeof plan.generation!=='string'||!plan.generation||
    plan.generation!==meta.generation||plan.generation!==status?.live_generation||
    typeof plan.version!=='string'||!plan.version||plan.version!==meta.liveVersion||plan.version!==status.version||
    typeof plan.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(plan.day)||plan.day!==status.session_date||
    typeof plan.board_quote_revision!=='string'||plan.board_quote_revision!==status.board_quote_revision||
    !status.history_generation||!Array.isArray(meta.intradayDates)||meta.intradayDates.at(-1)!==plan.day||
    (meta.intradayArchiveGeneration||'')!==(status.intraday_archive_generation||''))return null;
 return evolutionParams({view:'live',generation:plan.generation,version:plan.version,board_quote_revision:plan.board_quote_revision,
  start:plan.day,end:plan.day,period:'D',adjust:S.adjust,metric:S.metric,sample:'1'},true,false);
}
// A projected startup chart and every later subscriber share one clock.
// Only a verified pending response may renew the idle deadline.
function readDeadline(entry,route){
 const {controller,consumers}=entry,start=readClock();
 const detail=route==='selection-trend',asynchronous=detail||route==='evolution'||route==='major-index',idle=asynchronous&&!detail?60000:30000;
 const limit=start+(detail?120000:180000);
 const expire=()=>controller.abort(new DOMException('读取超时，请稍后重试','TimeoutError'));
 let expires=start+idle,timer=setTimeout(expire,idle);
 function check(){
  const now=readClock();
  if(now>=expires)expire();
  controller.signal.throwIfAborted();
  return now;
 }
 function pending(){
  const now=check(),elapsed=now-start;
  if(asynchronous&&expires<limit){
   clearTimeout(timer);expires=Math.min(limit,now+idle);timer=setTimeout(expire,expires-now);
  }
  if(detail||elapsed>=10000)for(const consumer of consumers)consumer.onPending?.(Math.floor(elapsed/1000));
  return elapsed;
 }
 return {check,pending,close:()=>clearTimeout(timer)};
}
// Only opt-in, single-symbol selections may follow a pending job. Reuse the
// same signal, selection and deadline. Never resubmit a whole ranking.
async function readSelectedTrend(query,history,signal,deadline,background){
 for(let poll=0;poll<50;poll++){
  deadline.check();
  const read=await readWorkbenchJSON('rank-insights',query,signal,background||poll>0);
  const {response,data}=read;
  if(response.status!==202){
   if(response.ok&&(data?.pending||!data?.items||typeof data.items!=='object'))throw Error('走势返回内容异常');
   return read;
  }
  if(data?.pending!==true||data.error||data.refresh||data.selection!==query.keys||
     data.generation!==query.generation||history&&data.quoteHistoryGeneration!==history||
     query.board_quote_revision&&data.boardQuoteRevision!==query.board_quote_revision||
     ['live','intraday'].includes(query.view)&&(!query.version||data.liveVersion!==query.version)||
     !Number.isSafeInteger(data.retryAfterMs)||data.retryAfterMs<1||data.retryAfterMs>10000)
    throw Error('详情版本或准备状态已变化，请重新选择');
  const elapsed=deadline.pending();
  const pause=Math.max(data.retryAfterMs,elapsed>=30000?4500:elapsed>=10000?2400:elapsed>=2000?1250:500);
  await waitCurve(pause+Math.random()*150,signal);
 }
 throw Error('详情计算尚未完成，请稍后重试');
}
function primeStartupChart(query){
 stopStartupChart();
 startupChartRead=projectedRead('evolution',query);
}
function primeStartupBoard(chart,status){
 // Only the default unselected board list. Do not guess a stock, a focus
 // or a historical window. Older readers may omit these revision proofs.
 if(!status?.minute_revision||!status.index_amv_revision||!chart.board_quote_revision||
    chart.tax!=='sw2'||chart.metric!=='net'||chart.keys||chart.prices)return;
 const {view,generation,version,board_quote_revision,start,end,tax,metric}=chart;
 const query={view,generation,version,board_quote_revision,start,end,tax,metric,focus:'',via:''};
 startupBoardRead=projectedRead('state',query);
 startupBoardRead.minute=status.minute_revision;
 startupBoardRead.amv=status.index_amv_revision;
}
function projectedRead(route,query){
 const controller=new AbortController(),pending={key:queryIdentity(query),controller,consumers:new Set(),promise:null};
 const deadline=readDeadline(pending,route);
 pending.promise=fetchCurve(route,query,controller.signal,{deferCache:true,deadline}).finally(deadline.close);
 pending.promise.catch(()=>{});
 return pending;
}
globalThis.OneAMVDisplayCache?.setInvalidator(()=>{
 metadataCatalog=null;completedPriceScope='';stockListBindings=new WeakMap();
 const transition=periodTransition?.loading?periodTransition:null;
 if(transition){transition.accessDenied=true;transition.previous=transition.target=null;}
 clearResponseCache();
 clearViewData('登录或访问资格已变化，请重新登录确认');
 setDisplayAsOf('');
});
async function fetchMetadata(params={},signal){
 const period=typeof periodTransition==='undefined'?null:periodTransition;
 const disk=globalThis.OneAMVDisplayCache;
 async function read(token,request=params){
  const query={...request,...(token?{catalog_token:token}:{})};
  const {response,data:body}=await readWorkbenchJSON('meta',query,signal);
  return {response,body};
 }
 let early;
 const ticket=disk?await disk.beginMetadata(params,signal,metadataCatalog,(token,current)=>{
  const pending=read(token);
  pending.catch(()=>{});
  early={current,pending};
 }):null;
 const prior=ticket?(ticket.catalog||(metadataCatalog?.owner===ticket.owner?metadataCatalog:null)):metadataCatalog;
 const matches=body=>prior&&body.catalogToken===prior.token&&body.generation===prior.generation;
 const useEarly=early?.current(),confirmedToken=ticket||!early?prior?.token:undefined;
 let {response,body}=await (useEarly?early.pending:read(confirmedToken));
 if(useEarly&&(!early.current()||response.ok&&body.catalogUnchanged&&(!matches(body)||prior.owner&&!ticket))){
  // An optimistic request may have overlapped an account change. Only a
  // request issued under the newly verified context may supply its catalog.
  ({response,body}=await read(confirmedToken));
 }
 if(ticket&&!disk.isCurrent(ticket))throw Error('登录状态已变化，请重新加载');
 if(response.ok&&params.startup==='1'&&params.projection==='chart'&&Object.hasOwn(body,'startupChart')){
  const thin=body,chart=startupChartQuery(thin);
  let fallback=!chart;
  if(chart){
   primeStartupChart(chart);
   const catalog=read(confirmedToken,{view:'live',version:chart.version,generation:chart.generation,
    board_quote_revision:chart.board_quote_revision,startup_pin:'1',cache_context:'1'});
   primeStartupBoard(chart,thin.liveService);
   ({response,body}=await catalog);
   if(ticket&&!disk.isCurrent(ticket))throw Error('登录状态已变化，请重新加载');
   if(response.ok&&body.generation===chart.generation&&body.liveVersion===chart.version&&body.maxDate===chart.end){
    body={...body,liveService:thin.liveService,intradayDates:thin.intradayDates,intradayArchiveGeneration:thin.intradayArchiveGeneration};
   }else{
    stopStartupChart();
    fallback=response.ok||response.status===409;
   }
  }
  if(fallback){
   const {projection,...legacy}=params;
   ({response,body}=await read(confirmedToken,legacy));
   if(ticket&&!disk.isCurrent(ticket))throw Error('登录状态已变化，请重新加载');
  }
 }
 let data=body;
 if(response.ok&&body.catalogToken){
  if(body.catalogUnchanged){
   if(!matches(body))throw Error('标的目录已变化，请重新刷新');
   data={...body,entities:prior.entities};
  }else if(!Array.isArray(body.entities))throw Error('标的目录不完整，请重新刷新');
  metadataCatalog={token:body.catalogToken,generation:body.generation,entities:data.entities,owner:ticket?.owner,storageKey:ticket?.key};
 }
 if(response.ok&&ticket){const proofParams=params.startup==='1'?{view:data.liveVersion?'live':'history',...(data.liveVersion?{version:data.liveVersion}:{})}:params;void disk.acceptMetadata(ticket,proofParams,data).catch(()=>{});}
 if(!response.ok&&[401,403].includes(response.status)){
  if(period&&period===periodTransition&&!signal?.aborted)period.accessDenied=true;
  disk?.denied();
 }
 return {response,data};
}
function fetchCacheMetadata(params,signal){
 return fetchMetadata(params.view==='intraday'?params:{...params,cache_context:'1'},signal);
}
async function api(route,params={},options={}){const expectedHistory=route==='rank-insights'?LIVE_STATUS?.history_generation:null,selection=route==='meta'&&params.startup==='1'?{}:liveQuery();let query={...selection,...params};if(options.signal?.aborted)throw new DOMException('请求已取消','AbortError');if(!query.days||query.days==='1'){delete query.days;delete query.archive_generation;}if(route!=='meta'&&!query.generation)throw Error('数据目录正在切换，请稍候');if(route==='quote'||route==='curve'&&query.key==='one')delete query.metric;
 const stockScope=route==='state'&&query.tax==='stocks'&&!query.via&&query.detail_only!=='1'&&typeof stockListScope==='function'?stockListScope(query):'';
 const started=readClock(),stage=workbenchStage(route,query);
 const result=(value,source)=>{recordTiming(stage,started,source);if(route!=='state')return value;const state=structuredClone(value);if(stockScope)stockListBindings.set(state,stockScope);return state;};
 // Index quote revisions are independent, but AMV publications also carry
 // shared halt evidence: retain their revision for every cached reader.
 const disk=globalThis.OneAMVDisplayCache;let prepared=null;
 let startup=route==='evolution'&&startupChartRead?.key===queryIdentity(query)?startupChartRead:null;
 if(startup)startupChartRead=null;
 else if(route==='evolution'&&startupChartRead)stopStartupChart();
 if(route==='state'&&startupBoardRead&&query.tax!=='stocks'&&!query.focus&&!query.via&&query.detail_only!=='1'){
  const board=startupBoardRead;startupBoardRead=null;
  if(board.key===queryIdentity(query)&&board.minute===LIVE_STATUS?.minute_revision&&
     board.amv===LIVE_STATUS?.index_amv_revision)startup=board;
  else board.controller.abort();
 }
 if(!startup&&disk&&['curve','quote','evolution','major-index'].includes(route)){prepared=await disk.prepare(route,query,[typeof seq==='undefined'?0:seq,typeof plotSeq==='undefined'?0:plotSeq,typeof viewEpoch==='undefined'?0:viewEpoch,responseEpoch].join(':'),fetchCacheMetadata,options.signal);if(options.signal?.aborted)throw new DOMException('请求已取消','AbortError');if(prepared)query=prepared.query;}
 const key=JSON.stringify([route,Object.entries(query).sort(),...(prepared?[prepared.ticket.key]:[LIVE_STATUS?.minute_revision,LIVE_STATUS?.index_amv_revision,...(route==='major-index'?[LIVE_STATUS?.index_quote_revision,LIVE_STATUS?.index_quote_protection?.state]:[])]),...(route==='rank-insights'?[LIVE_STATUS?.version,LIVE_STATUS?.history_generation]:[])]);
 if(!startup&&route!=='rank-insights'&&(!disk||!['curve','quote','evolution','major-index'].includes(route)||prepared)&&responseCache.has(key)){const d=responseCache.get(key);responseCache.delete(key);responseCache.set(key,d);return result(d,'memory');}
 let entry=inflightResponses.get(key);const shared=Boolean(entry);
 if(entry&&startup)startup.controller.abort();
 if(!entry){const epoch=responseEpoch,period=typeof periodTransition==='undefined'?null:periodTransition;entry={key,controller:startup?.controller||new AbortController(),consumers:startup?.consumers||new Set(),done:false};inflightResponses.set(key,entry);
  const selected=route==='rank-insights'&&query.wait_detail==='1'&&query.snapshot_only==='1'&&!query.compact&&/^[bs]:[0-9]+$/.test(query.keys);
  const deadline=startup?null:readDeadline(entry,selected?'selection-trend':route);
  entry.promise=(async()=>{
   if(prepared)prepared.data=await disk.read(prepared);
   const chart=['evolution','major-index','curve','quote','state'].includes(route);
   const {signal}=entry.controller;
   signal.throwIfAborted();
   const read=startup?await startup.promise:prepared?.data?{response:{ok:true},data:prepared.data}:
    selected?await readSelectedTrend(query,expectedHistory,signal,deadline,options.background):
    route==='meta'?await fetchMetadata(query,signal):chart?await fetchCurve(route,query,signal,{background:options.background,deadline}):await readWorkbenchJSON(route,query,signal,options.background);
   const {response,data:d}=read;
   if(!response.ok){
    const error=Error(d.error||'本地请求失败');
    // Only the rank_insights proof-change guard is transient. Other HTTP
    // 400 responses, denials, limits and explicit refreshes are not retryable here.
    if(route==='rank-insights'&&response.status===400&&!d.refresh&&d.error==='辅助数据已更新，请稍后重试')error.insightRevisionChanged=true;
    if([401,403].includes(response.status)){error.accessDenied=true;if(period&&period===periodTransition&&!entry.controller.signal.aborted)period.accessDenied=true;disk?.denied();}
    if(response.status===409&&d.refresh&&d.generation&&query.generation===LIVE_GENERATION&&allowDirectoryRetry(query.generation)){resetForGeneration('');refreshLive(true);}
    throw error;
   }
   if(query.generation&&d.generation!==query.generation)throw Error('数据目录已更新，请刷新页面');
   if((query.view==='live'||route==='rank-insights'&&query.view==='intraday')&&d.liveVersion!==query.version)throw Error('快照版本不一致，请重试');
   if(route==='state'&&query.detail_only==='1'&&query.focus&&d.detail?.key!==query.focus)throw Error('详情标的已变化，请重新选择');
   if(expectedHistory&&d.quoteHistoryGeneration!==expectedHistory)throw Error('辅助历史已更新，请刷新页面');
   if(route==='rank-insights'&&query.snapshot_only==='1'&&query.board_quote_revision&&d.boardQuoteRevision!==query.board_quote_revision)throw Error('板块行情版本已变化，请刷新页面');
   if(epoch===responseEpoch&&!entry.controller.signal.aborted)read?.remember?.();
   if(epoch===responseEpoch&&!entry.controller.signal.aborted&&prepared&&!prepared.data)void disk.save(prepared,d).catch(()=>{});
   if(epoch===responseEpoch&&!entry.controller.signal.aborted&&route!=='meta'&&route!=='rank-insights'){responseCache.set(key,route==='state'?structuredClone(d):d);while(responseCache.size>48)responseCache.delete(responseCache.keys().next().value);}return d;
  })().catch(error=>{if(entry.controller.signal.reason?.name==='TimeoutError')throw entry.controller.signal.reason;if(error.name==='TypeError')throw Error('网络连接失败，请重试');if(error.name==='SyntaxError')throw Error('返回内容异常，请刷新页面；登录过期时请重新登录');throw error;}).finally(()=>{deadline?.close();entry.done=true;if(inflightResponses.get(key)===entry)inflightResponses.delete(key);});
 }
 try{return result(await subscribeResponse(entry,options.signal,options.onPending),shared?'shared':prepared?.data?'disk':'complete');}
 catch(error){recordTiming(stage,started,error.name==='AbortError'?'cancelled':'error');throw error;}
}
const baseParams=()=>({...liveQuery(),start:S.start,end:S.end,tax:S.tax,metric:S.metric,focus:S.focus||'',via:S.via||''});
function setStatus(text,error=false){$('status').textContent=text;$('status').title=text;$('status').classList.toggle('error',error);}
 let noticeTimer;
 function flashNotice(text){clearTimeout(noticeTimer);const el=$('interaction-notice');el.textContent=text;el.hidden=false;noticeTimer=setTimeout(()=>{el.hidden=true;},2500);}
function entity(key,via=null){const e=ENT.get(key);if(!e)return '';return `<button class="entity" data-entity="${key}" ${via?`data-via="${via}"`:''} title="${esc(e.name+' '+e.code)}"><span class="name">${esc(e.name)}</span><span class="code">${esc(e.code)}</span></button>`;}
function parts(v){const max=Math.max(...v.map(Math.abs),1e-12);return `<div class="parts">${v.map((n,i)=>{const width=Math.abs(n)/max*50;return `<div class="part"><span>${Object.values(MET)[i+1]}</span><div class="bar"><span class="${n<0?'down':''}" style="left:${n<0?50-width:50}%;width:${width}%"></span></div><span class="num ${sign(n)}">${metricValue(n)}</span></div>`;}).join('')}</div>`;}
function render(){renderResearch();}
async function update(){
 if(typeof periodTransition!=='undefined'&&periodTransition?.loading&&(!INTRADAY_VIEW||LIVE_VERSION)&&S.start&&S.end&&S.start<=S.end){
  if(periodTransition.queuedTax){
   const tax=periodTransition.queuedTax;periodTransition.queuedTax=null;
   if(tax!==S.tax)applyBoardCategory(tax);
  }
  periodTransition.readingChart=true;
  return synchronizeSnapshot(null,periodTransition).catch(()=>false);
 }
  if(DATA&&charts.price.some(s=>s.records.length)&&typeof synchronizeSnapshot==='function')return synchronizeSnapshot().catch(()=>false);
 if(INTRADAY_VIEW&&!LIVE_VERSION){clearViewData('尚无合格日内存档，等待采集更新');setPaneState('price','ready');setPaneState('contribution','ready');$('price-hint').textContent='日内存档';$('evolution-note').textContent='暂无日内数据';return;}
 const id=++seq,context=liveQuery();rankAbort?.abort();stockRankingRead?.controller.abort();selectionRead?.controller.abort();rankAbort=new AbortController();pendingRanks=null;
 if(!S.start||!S.end||S.start>S.end||S.start<META.minDate||S.end>META.maxDate){setStatus('请选择数据范围内有效的起止日期',true);$('export-rank').disabled=true;DATA=BOARD_DATA=STOCK_DATA=null;clearResearch();$('market-summary').innerHTML='';charts={price:[],contribution:[]};plotSig='';++plotSeq;drawAll();return;}
 const surface=$('research');surface.style.minHeight=Math.max(surface.getBoundingClientRect().height,parseFloat(surface.style.minHeight)||0)+'px';
 setStatus('更新图表…');$('export-rank').disabled=true;$('export-members').disabled=true;DATA=BOARD_DATA=STOCK_DATA=null;clearResearch();$('ranking').innerHTML=$('members').innerHTML='<div class="empty">图表优先 · 排名按需加载</div>';
 pendingRanks=newResearchTask({...baseParams(),...context},rankAbort.signal,{defaultFocus:true});
 const task=pendingRanks,chartRead=loadCharts();startRankingReads(task);await chartRead;if(id!==seq||!currentResearchTask(task))return;task.ready=true;snapshotReadSuspended=false;if(plotSig)setStatus('');ensureRankings();
}
function researchScope(){return JSON.stringify([liveQuery(),S.start,S.end,S.tax,S.metric,currentInsightScope()]);}
function newResearchTask(params,signal,{ready=false,defaultFocus=false}={}){return {params,signal,scope:researchScope(),ready,defaultFocus};}
function currentResearchTask(task){return task&&pendingRanks===task&&!task.signal.aborted&&task.scope===researchScope();}
function syncResearchData(keepStocks=false){
 const basis=BOARD_DATA?.rows?BOARD_DATA:STOCK_DATA||BOARD_DATA;
 if(!basis)return;
 const detail=(S.focus?.startsWith('s:')?STOCK_DATA:BOARD_DATA)?.detail;
 DATA={...basis,detail:S.focus&&detail?.key===S.focus?detail:null};renderResearch(keepStocks);
}
function researchReadFailed(pane,error){
 if(error.name==='AbortError')return;
 if(error.accessDenied){clearResponseCache();clearViewData('登录或访问资格已变化，请重新登录确认');setDisplayAsOf('');return;}
 setResearchPaneStatus(pane,'error',error.message);
}
function refreshResearchSelection(retry=false){
 const key=S.focus,board=S.board,scope=researchScope(),ident=JSON.stringify([scope,key,board]);
 if(!key||!retry&&selectionRead?.ident===ident&&!selectionRead.controller.signal.aborted)return selectionRead?.promise;
 if(pendingRanks?.params.tax&&pendingRanks.params.tax!==S.tax)return switchPeriod('tax-'+S.tax,()=>update(),{category:true});
 if(snapshotSyncBusy&&!pendingRanks?.ready)rankAbort?.abort();
 selectionRead?.controller.abort();const controller=new AbortController(),read={ident,controller,key,scope,started:globalThis.performance?.now()};selectionRead=read;const {signal}=controller;
 if(board){stockRankingRead?.controller.abort();stockRankingRead=null;}
 const current=()=>selectionRead===read&&!signal.aborted&&scope===researchScope()&&key===S.focus&&board===S.board;
 const p=baseParams(),subjects=[key];if(board&&board!==key&&BOARD_DATA?.detail?.key!==board)subjects.push(board);
 setResearchPaneStatus('detail','loading');if(board)setResearchPaneStatus('stock',BOARD_DATA?.detail?.key===board?'ready':'loading');
 for(const row of document.querySelectorAll('#research [data-row-key]')){const selected=row.dataset.rowKey===(row.dataset.rowKey.startsWith('b:')?(board||(key.startsWith('b:')?key:null)):S.stock);row.classList.toggle('selected',selected);row.setAttribute('aria-selected',String(selected));}
 renderDetailPanel();drawAll();
 if(read.started!=null)requestAnimationFrame(()=>{if(current())recordTiming('selection-feedback',read.started);});
 read.promise=Promise.all(subjects.map(async subject=>{
  const stock=subject.startsWith('s:');
  try{
   const via=stock?board||'':'',staged=currentResearchTask(pendingRanks)&&pendingRanks.details?.get(subject);
   pendingRanks?.details?.delete(subject);
   const reuse=!retry&&staged&&staged.via===via&&!staged.controller.signal.aborted;
   if(reuse)signal.addEventListener('abort',()=>staged.controller.abort(),{once:true});
   const result=await (reuse?staged.promise:api('state',{...p,...(stock?{tax:'stocks'}:{}),focus:subject,via,detail_only:'1'},{signal}));if(!current())return;
   if(stock){const binding=STOCK_DATA&&stockListBindings.get(STOCK_DATA);STOCK_DATA={...STOCK_DATA,...result};if(binding)stockListBindings.set(STOCK_DATA,binding);}
   else{BOARD_DATA={...BOARD_DATA,...result};if(board===subject)setResearchPaneStatus('stock','ready');}
   if(subject===key)setResearchPaneStatus('detail','ready');
   syncResearchData(!stock&&!S.board&&Boolean(STOCK_DATA?.rows));
   if(subject===key&&read.started!=null)recordTiming('selection-state',read.started);
  }catch(error){if(!current())return;researchReadFailed(subject===key?'detail':'stock',error);if(subject===board&&board===key&&!error.accessDenied)researchReadFailed('stock',error);}
 }));
 // Both reads carry the same version. A slow member list must not block the
 // selected entity's price and AMV. Never restart any table batch here.
 if(typeof readVisibleInsights==='function')void readVisibleInsights(true);
 if(!board&&currentResearchTask(pendingRanks)&&pendingRanks.ready&&rankVisible('members'))void refreshStockRanking();
 if(board===key)void loadCharts();
 return read.promise;
}
function rankVisible(id){return (id==='members'?['members']:['ranking','negative-ranking']).some(key=>{const r=$(key).parentElement.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight+80;});}
function startRankingReads(task){
 if(!currentResearchTask(task))return;
 if(!BOARD_DATA?.rows&&!task.boardRead&&(rankVisible('ranking')||S.focus||task.defaultFocus)){
  task.boardRead=api('state',{...task.params,focus:'',via:''},{signal:task.signal});task.boardRead.catch(()=>{});
 }
 if(!S.board&&rankVisible('members'))startStockRanking(task);
}
function startStockRanking(task,retry=false){
 const params=stockRankingParams(task.params),scope=stockListScope(params);
 if(STOCK_DATA?.rows&&stockListBindings.get(STOCK_DATA)===scope)return null;
 if(!retry&&stockRankingRead?.task===task&&stockRankingRead.scope===scope&&!stockRankingRead.controller.signal.aborted)return stockRankingRead;
 stockRankingRead?.controller.abort();const controller=new AbortController();
 const promise=api('state',params,{signal:controller.signal});promise.catch(()=>{});
 stockRankingRead={task,scope,controller,promise};return stockRankingRead;
}
function refreshStockRanking(retry=false){
 const task=pendingRanks;if(S.board||!task?.ready||!currentResearchTask(task))return;
 const read=startStockRanking(task,retry);if(!read){setResearchPaneStatus('stock','ready');return;}if(read.applied)return read.applied;
 setResearchPaneStatus('stock','loading');
 const current=()=>currentResearchTask(task)&&!S.board&&read===stockRankingRead&&!read.controller.signal.aborted&&read.scope===stockListScope(stockRankingParams(task.params));
 read.applied=read.promise.then(result=>{
  if(!current())return;
  const detail=STOCK_DATA?.detail;STOCK_DATA=result;if(detail?.key===S.focus){STOCK_DATA={...result,detail};stockListBindings.set(STOCK_DATA,read.scope);}
  setResearchPaneStatus('stock','ready');syncResearchData();
 },error=>{if(current())researchReadFailed('stock',error);});
 return read.applied;
}
function ensureRankings(retry=false){
 const task=pendingRanks;if(!task?.ready||!currentResearchTask(task))return;
 if(retry){task.boardRead=null;task.boardApplied=null;}
 const selected=(S.focus?.startsWith('s:')?STOCK_DATA:BOARD_DATA)?.detail;
 if(S.focus&&(selected?.key!==S.focus||S.board&&BOARD_DATA?.detail?.key!==S.board))void refreshResearchSelection();
 startRankingReads(task);
 if(rankVisible('members')&&!S.board)void refreshStockRanking();
 if(!task.boardRead||task.boardApplied)return task.boardApplied;
 setResearchPaneStatus('board','loading');
 task.boardApplied=task.boardRead.then(board=>{
  if(!currentResearchTask(task))return;
  const detail=BOARD_DATA?.detail;BOARD_DATA={...board,detail};
  setResearchPaneStatus('board','ready');syncResearchData(!S.board&&Boolean(STOCK_DATA?.rows));
  if(task.defaultFocus&&!S.focus&&board.rows.length){S.focus='b:'+board.rows[0][0];S.boardOpen=true;void refreshResearchSelection();}
 },error=>{if(currentResearchTask(task))researchReadFailed('board',error);});
 return task.boardApplied;
}
window.addEventListener('scroll',()=>ensureRankings(),{passive:true});
function navigate(key,via=null){
 if(!periodTransition)return navigateResearch(key,via);
 const item=ENT.get(key);if(!item||periodTransition.accessDenied)return;
 const target={generation:LIVE_GENERATION,key,code:item.code};
 periodTransition.target=target;
 if(key.startsWith('b:')&&item.tax!==(periodTransition.queuedTax||S.tax))changeBoardCategory(item.tax,target);
 else if(!periodTransition.loading)retryPeriodTransition();
 flashNotice('当前图表更新后将显示'+item.name);
}
function setHistoryDateLabel(){const button=$('date-jump');button.textContent=S.end;button.setAttribute('data-short-date',S.end.slice(5));button.setAttribute('aria-label','选择历史日期 '+S.end);}
 function controls(){setHistoryDateLabel();$('date-jump').disabled=!S.end;syncViewControls();}
async function quick(value,cutoff=null){
 if(drag?.cancel)drag.cancel();const history=HISTORY_META||META,dates=history.dates.filter(d=>d>=history.model.start),wanted=cutoff||(value==='year'?history.maxDate:S.end),e=dates.findLastIndex(d=>d<=wanted);
 if(!wanted||wanted<history.model.start||wanted>history.maxDate||e<0){setStatus('截止日期须在'+history.model.start+'至'+history.maxDate+'之间',true);return;}
 const end=dates[e];let start;if(value==='year')start=dates.find(d=>d>=end.slice(0,4)+'-01-01');else if(value==='one-year'){const [y,m,d]=end.split('-').map(Number),first=new Date(Date.UTC(y-1,m-1,d)).toISOString().slice(0,10);start=dates.find(d=>d>=first)||dates[0];}else start=dates[Math.max(0,e-Number(value)+1)];
 const selected={start,end,period:'D'};S.timePreset=value;page=memberPage=0;if(INTRADAY_VIEW){historySelection=selected;await setViewMode(false);}
 else if(pendingHistorySelection){
  historySelection=pendingHistorySelection=selected;syncViewControls();await refreshLive(true);
 }else{Object.assign(S,selected);historySelection=selected;controls();await update();}
}
function overlayControls(){ $('overlay-list').innerHTML=overlays.map((o,i)=>o.mode==='contribution'?'':`<div class="overlay">${entity(o.key)}<select data-overlay="${i}" data-field="mode" aria-label="叠加内容"><option value="quote" ${o.mode==='quote'?'selected':''}>左：行情</option><option value="contribution" ${o.mode==='contribution'?'selected':''}>右：${MET[S.metric]}</option></select><button data-remove="${i}" aria-label="移除叠加">×</button></div>`).join('');renderManualContribution();}
function renderManualContribution(){ $('manual-contribution-lines').innerHTML=overlays.filter(o=>o.mode==='contribution').map(o=>`<span class="manual-curve"><span class="swatch" style="background:${themeInk(o.color)}"></span><button class="curve-link" data-plot-entity="${o.key}">${esc(ENT.get(o.key)?.name||o.key)}</button><button class="curve-close" data-close-series="overlay-${o.uid}" aria-label="关闭${esc(ENT.get(o.key)?.name||o.key)}贡献曲线"><svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4L12 12M12 4L4 12" stroke="currentColor" fill="none" stroke-width="1.4"/></svg></button></span>`).join('');}
function addOverlay(mode,key=S.focus){if(!key)return;if(mode==='contribution')hiddenAuto.delete(key);if(overlays.some(o=>o.key===key&&o.mode===mode)){flashNotice('该曲线已在图中');return;}if(overlays.length>=6){setStatus('最多同时叠加6条曲线，请先移除一条');return;}overlays.push({uid:++overlayUid,key,mode,color:branchColor(key)});overlayControls();loadCharts();}
function statValues(response,date,base){const a=response.stats?.[date];return {changePct:a?.changePct??null,rawMA:a?.ma10??null,ma:a?.ma10==null?null:a.ma10/base*100};}
function lineNote(response){
 // Daily index AMV can contain later observations while both valid starting
 // positions are missing. Never rebase on a later day to fill that gap.
 if(response.reason==='暂无指数AMV数据'&&response.amvRevision&&response.last&&
    !response.anchor&&response.points?.length===0)return '缺少区间起始基准，请调整起始日期';
 return response.reason||'';
}
function lineSeries(response,label,color,normalize=false){const base=response.anchor?.[1],reconstructed=new Set(response.reconstructed_times||[]),breaks=new Set(response.breaks||[]),temporary=new Set(response.temporary_dates||[]);return {label,color,type:'line',note:lineNote(response),records:(response.points||[]).map(([date,value])=>({date,value:normalize?value/base*100:value,raw:value,reconstructed:reconstructed.has(date),temporary:temporary.has(date),provisional:date===response.provisional_date,provisionalAsOf:response.provisional_asof,gapBefore:breaks.has(date),...statValues(response,date,base)})),anchor:response.anchor};}
function intradayMeanSeries(response){
 const mean=response.amount_weighted_mean||{points:[],reason:'暂无可用分钟成交额权重'};
 return {...lineSeries({...mean,anchor:response.anchor},'成交均线','#ffffff',true),id:'intraday-mean',lineWidth:.8};
}
function quoteSeries(response,label,color,type){const base=response.anchor?.[1];return {label,color,type,note:(response.reason||'').replace('区间末缺少复权因子，可选择不复权','前复权因子缺失，暂不显示行情'),anchor:response.anchor,records:(response.anchorKind==='older_close'?[]:response.bars||[]).map(([date,...v])=>({date,provisional:date===response.provisional_date,provisionalAsOf:response.provisional_asof,value:v[3]/base*100,ohlc:v.map(x=>x/base*100),raw:v[3],rawOHLC:v,...statValues(response,date,base)}))};}
let completedChartScope='';let completedPriceScope='';
function showIndexNote(loading,failed=[]){
 const note=$('major-index-note'),message=failed.map(s=>s.shortName+'：'+s.note).join('；');
 note.className=message?'index-error':'muted';
 note.tabIndex=message?0:-1;
 note.hidden=!loading&&!message;
 note.textContent=loading?'读取中…':message?message+'；可关闭后重新选择':'';
 note.title=loading?'正在读取指数对照，主图和排名可继续使用':'';
}
function evolutionCaption(evo,intraday){return (!intraday&&evo.kind==='single_close'?'仅显示正式日线收盘贡献':evo.note||'').replace(/^区间累计$/,'').replace(/^日内\s+\d{2}:\d{2}[—–-]\d{2}:\d{2}(?:\s*·\s*)?/,'');}
function mainChartScope(tax=S.tax){return JSON.stringify([INTRADAY_VIEW,META.intradayArchiveGeneration,liveQuery(),S.start,S.end,S.period,S.adjust,S.metric,tax,S.original,S.originalType,S.quoteType,WINDOW_DAYS,S.evolutionDirection,overlays,LIVE_STATUS?.minute_revision,LIVE_STATUS?.index_amv_revision,LIVE_STATUS?.history_generation,LIVE_STATUS?.index_quote_revision,LIVE_STATUS?.index_quote_protection?.state]);}
function reuseCategoryPrice(){return charts.price.some(series=>series.id==='one'&&series.records.length)&&completedPriceScope===mainChartScope(null);}
async function updateMajorComparisons(){
 const scope=mainChartScope();
 if(typeof snapshotSyncBusy!=='undefined'&&(snapshotSyncBusy||snapshotReadSuspended))return update();
 if(chartLoading||scope!==completedChartScope)return loadCharts();
 const metric=S.majorMetric,intraday=EVOLUTION.kind==='intraday',selected=S.majorIndices.slice(),id=++plotSeq;
 chartAbort?.abort();chartAbort=new AbortController();const signal=chartAbort.signal;
 const basis=charts.price.filter(s=>!s.id?.startsWith('major-index-')),held=new Map(charts.price.filter(s=>s.id?.startsWith('major-index-')&&s.comparisonMetric===metric&&s.comparisonScope===scope&&(s.records.length||!s.note)).map(s=>[s.id.slice(12),s]));
 const valid=()=>id===plotSeq&&scope===mainChartScope()&&!signal.aborted;
 const paint=()=>{if(!valid())return;charts={price:[...basis,...selected.filter(code=>held.has(code)).map(code=>held.get(code))],contribution:charts.contribution};
  if(!intraday&&dailySnapshot){const prior=dailySnapshot,buffer=dailyBuffer;clearTimeout(dailyWarmTimer);dailyWarmAbort?.abort();dailySnapshot={...prior,charts,context:dailyContext()};dailyBuffer=buffer?.snapshot===prior?{...buffer,snapshot:dailySnapshot,series:new Map([...buffer.series].filter(([key])=>!key.startsWith('major-index-')||selected.includes(key.slice(12))&&held.has(key.slice(12))))}:null;previewModel=null;}
  renderIndexToggles(charts.price);drawAll();};
 plotSig='';hoverKey=hoverSeries=null;paint();
 const missing=selected.filter(code=>!held.has(code));showIndexNote(missing.length);
 const p={...liveQuery(),start:S.start,end:S.end,period:S.period,adjust:S.adjust,sample:String(INTRADAY_VIEW&&WINDOW_DAYS>1?WINDOW_DAYS:1),intraday:intraday?'1':'0',quote_revision:LIVE_STATUS?.index_quote_revision||'',amv_revision:LIVE_STATUS?.index_amv_revision||''};let next=0;
 await Promise.all(Array.from({length:Math.min(2,missing.length)},async()=>{while(next<missing.length){const code=missing[next++];try{
  const r=await api('major-index',{...p,code,metric},{signal});if(!valid())return;
  const series=intraday||metric==='active'?lineSeries(r,r.name,INDEX_COLORS[code],true):quoteSeries(r,r.name,INDEX_COLORS[code],S.quoteType);
  const available=new Set(series.records.map(x=>x.date.slice(0,10))).size;
  held.set(code,{...series,note:intraday&&metric==='quote'&&available>0&&available<WINDOW_DAYS?`仅${available}日分时`:(series.records.length?'':series.note),shortName:r.name,id:'major-index-'+code,comparisonMetric:metric,comparisonScope:scope});paint();
 }catch(error){if(!valid()||error.name==='AbortError')return;held.set(code,{id:'major-index-'+code,shortName:INDEX_LABELS[code],label:INDEX_LABELS[code],color:INDEX_COLORS[code],records:[],note:error.message,comparisonMetric:metric,comparisonScope:scope});paint();}}}));
 if(valid())showIndexNote(false,[...held.values()].filter(s=>!s.records.length&&s.note));
}
function evolutionParams(p,intraday,keepPrice){
 return {...p,intraday:intraday?'1':'0',tax:S.tax,auto:'1',direction:S.evolutionDirection,
  keys:overlays.filter(o=>o.mode==='contribution').map(o=>o.key).join(','),
  prices:keepPrice?'':overlays.filter(o=>o.mode==='quote').map(o=>o.key).join(',')};
}
async function loadCharts(pan=null,batch=null){
 syncViewControls();if(INTRADAY_VIEW&&!LIVE_VERSION)return;
 const panTarget=pan?.targetStart,coreScope=mainChartScope(),priceScope=mainChartScope(null),keepPrice=Boolean(batch?.keepPrice&&reuseCategoryPrice());
 const signature=JSON.stringify([INTRADAY_VIEW,LIVE_MODE,LIVE_VERSION,S.start,S.end,S.period,S.adjust,S.metric,S.tax,S.one,S.original,S.originalType,S.quoteType,S.majorIndices,S.majorMetric,WINDOW_DAYS,META.intradayArchiveGeneration,S.evolutionDirection,LIVE_STATUS?.minute_revision,LIVE_STATUS?.index_quote_revision,LIVE_STATUS?.index_amv_revision,LIVE_STATUS?.board_quote_revision,LIVE_STATUS?.index_quote_protection?.state,[...hiddenAuto],overlays]);if(signature===plotSig&&!chartLoading){if(batch)batch.commit=()=>{};return;}
 if(typeof dailyWarmAbort!=='undefined')dailyWarmAbort?.abort();
 plotSig=signature;chartLoading=true;if(!keepPrice)setPaneState('price','loading');setPaneState('contribution','loading');const id=++plotSeq;chartAbort?.abort();chartAbort=new AbortController();const options={signal:chartAbort.signal};
 if(batch){
  batch.keptPrice=keepPrice;
  const controller=chartAbort;
  // A discarded snapshot owns only this request, never a newer chart's loading state.
  batch.cancel=()=>{controller.abort();if(id!==plotSeq)return;++plotSeq;chartLoading=false;plotSig='';setPaneState('price','ready');setPaneState('contribution','ready');};
 }
 const p={...(pan?.context||liveQuery()),start:S.start,end:S.end,period:S.period,adjust:S.adjust,metric:S.metric,sample:String(INTRADAY_VIEW&&WINDOW_DAYS>1?WINDOW_DAYS:1)},auxiliary={quote_revision:LIVE_STATUS?.index_quote_revision||'',amv_revision:LIVE_STATUS?.index_amv_revision||''};
 try{
  const historyReads=new Map();if(!keepPrice&&!INTRADAY_VIEW){historyReads.set('one',api('curve',{...p,key:'one'},options));for(const key of [...(originalVisible()?['original']:[]),...overlays.filter(o=>o.mode==='quote').map(o=>o.key)])historyReads.set(key,api('quote',{...p,key},options));for(const task of historyReads.values())task.catch(()=>{});
   historyReads.get('one').then(r=>{if(batch||id!==plotSeq||pan||charts.price.some(s=>s.id==='one'&&s.records.length))return;charts={price:[{...lineSeries(r,'活跃指数','#f0bf73',true),id:'one'}],contribution:charts.contribution};setPaneState('price','ready');drawPlot('price');}).catch(()=>{});
  }
  const quoted=overlays.filter(o=>o.mode==='quote');
  const onPending=seconds=>{
   if(id!==plotSeq||options.signal.aborted||!chartLoading||pan&&drag!==pan)return;
   const label=p.days==='5'?'五日分时':p.days==='3'?'三日分时':'图表';
   const message=label+'准备中，已等待 '+seconds+' 秒，完成后自动显示';
   if(!keepPrice&&INTRADAY_VIEW)setPaneState('price','loading',message);
   setPaneState('contribution','loading',message);
  };
  const evo=await api('evolution',evolutionParams(p,INTRADAY_VIEW,keepPrice),{...options,onPending});if(id!==plotSeq||(pan&&drag!==pan))return;
  const intraday=evo.kind==='intraday',contribution=[],price=[];
  if(keepPrice){
   for(const series of charts.price){
    if(!series.id?.startsWith('major-index-'))price.push(series);
    else if(S.majorIndices.includes(series.id.slice(12))&&series.comparisonMetric===S.majorMetric)price.push({...series,comparisonScope:coreScope});
   }
  }else{
   const requests=[intraday?Promise.resolve(evo.prices.one||{points:[]}):historyReads.get('one')];
   if(originalVisible())requests.push(intraday?Promise.resolve({bars:[],reason:'暂无原版0AMV盘中存档'}):historyReads.get('original'));
   for(const o of quoted)requests.push(intraday?Promise.resolve(evo.prices[o.key]||{points:[]}):historyReads.get(o.key));
   const result=await Promise.all(requests.map((request,index)=>index===0?request:request.catch(error=>{
    if(error.accessDenied||error.name==='AbortError')throw error;
    return {bars:[],reason:'叠加行情读取失败'};
   })));if(id!==plotSeq||(pan&&drag!==pan))return;if(pan&&pan.targetStart!==panTarget){chartLoading=false;plotSig='';return;}
   let k=0;price.push({...lineSeries(result[k++],'活跃指数','#f0bf73',true),id:'one'});if(intraday)price.push(intradayMeanSeries(result[0]));
   if(originalVisible())price.push({...quoteSeries(result[k++],'原版0AMV','#9dc3f0',S.originalType),id:'original'});
   for(const o of quoted){const e=ENT.get(o.key),label=e.name+' '+e.code,r=result[k++];price.push({...(intraday?lineSeries(r,label,o.color,true):quoteSeries(r,label,o.color,S.quoteType)),shortName:e.name,key:o.key,id:'overlay-'+o.uid});}
  }
  const indexColors=INDEX_COLORS,comparisonsDeferred=!batch||batch.deferComparisons;
  for(const r of evo.series){const manual=overlays.find(o=>o.key===r.key&&o.mode==='contribution');if(hiddenAuto.has(r.key)&&!manual)continue;const e=ENT.get(r.key);if(e)contribution.push({...lineSeries(r,e.name+' '+e.code,branchColor(r.key)),shortName:e.name,key:r.key,id:manual?'overlay-'+manual.uid:'auto-'+r.key});}
  if(batch)batch.valid=()=>id===plotSeq&&!options.signal.aborted;
  if(!comparisonsDeferred){
   let next=0;const selected=S.majorIndices.slice(),metric=S.majorMetric;
   const prepareMajor=async()=>{while(next<selected.length){const code=selected[next++],r=await api('major-index',{...p,code,metric,intraday:intraday?'1':'0',...auxiliary},options);const series=intraday||metric==='active'?lineSeries(r,r.name,indexColors[code],true):quoteSeries(r,r.name,indexColors[code],S.quoteType);price.push({...series,shortName:r.name,id:'major-index-'+code,comparisonMetric:metric,comparisonScope:coreScope});}};
   await Promise.all(Array.from({length:Math.min(2,selected.length)},prepareMajor));if(!batch.valid())return;
  }
  const commit=()=>{
  if(id!==plotSeq)return;
  const selected=comparisonsDeferred?S.majorIndices.filter(code=>!keepPrice||!price.some(series=>series.id==='major-index-'+code)):[],majorMetric=S.majorMetric;
  showIndexNote(selected.length);
  chartLoading=false;EVOLUTION=evo;charts={price,contribution};completedChartScope=coreScope;completedPriceScope=priceScope;setPaneState('price','ready');setPaneState('contribution','ready');
  if(!intraday&&!INTRADAY_VIEW){
   dailySnapshot={charts,start:p.start,end:p.end,metric:p.metric,context:dailyContext()};
   if(keepPrice&&batch.priceBuffer)dailyBuffer={snapshot:dailySnapshot,series:new Map(price.filter(series=>batch.priceBuffer.has(series.id)).map(series=>[series.id,batch.priceBuffer.get(series.id)]))};
   if(!keepPrice)scheduleDailyBuffer(dailySnapshot,p);
  }
  if(!batch?.category)minuteViewport=null;hoverKey=hoverSeries=null;renderMarketSummary();if(pan)pan.renderedStart=panTarget;panCommitPending=false;$('contribution-pane').hidden=false;$('contribution-title').textContent=MET[S.metric]+'演变';$('price-hint').textContent='';$('price-hint').hidden=true;$('price-hint').title=intraday?'真实存档时间轴；不构造分时K线。日期缩放和平移用于多日视图。':'滚轮缩放 · 左键平移 · 中键框选';const note=evolutionCaption(evo,INTRADAY_VIEW);$('evolution-note').textContent=note;$('evolution-note').hidden=!note;$('evolution-note').title=evo.selection+'；同一窗口固定标的，盘中各点直接读取同一昨日基准的独立试算，不相加。';overlayControls();drawAll();
  // Auxiliary comparisons do not block the main chart. Fetch at most two at once.
  if(!selected.length)return;
  const current=()=>id===plotSeq&&!options.signal.aborted&&coreScope===mainChartScope();let cursor=0;
  const addMajor=async()=>{
   while(cursor<selected.length&&current()){
    const code=selected[cursor++];
    try{
     const r=await api('major-index',{...p,code,metric:majorMetric,intraday:intraday?'1':'0',...auxiliary},options);
     if(!current())return;
     const label=r.name,color=indexColors[code];
     const series=intraday||majorMetric==='active'?lineSeries(r,label,color,true):quoteSeries(r,label,color,S.quoteType);
     const available=new Set(series.records.map(x=>x.date.slice(0,10))).size;
     const note=intraday&&majorMetric==='quote'&&available>0&&available<WINDOW_DAYS?`仅${available}日分时`:(series.records.length?'':series.note);
     price.push({...series,note,shortName:label,id:'major-index-'+code,comparisonMetric:majorMetric,comparisonScope:coreScope});
    }catch(error){
     if(!current()||error.name==='AbortError')return;
     price.push({id:'major-index-'+code,shortName:INDEX_LABELS[code],label:INDEX_LABELS[code],color:indexColors[code],records:[],note:error.message,comparisonMetric:majorMetric,comparisonScope:coreScope});
    }
    charts={price:[...price],contribution};drawAll();
   }
  };
  Promise.all(Array.from({length:Math.min(2,selected.length)},addMajor)).then(()=>{
   if(!current())return;
   const failed=price.filter(s=>s.id?.startsWith('major-index-')&&!s.records.length&&s.note);
   showIndexNote(false,failed);
   if(!intraday&&dailySnapshot){dailySnapshot.charts=charts;if(!keepPrice)scheduleDailyBuffer(dailySnapshot,p);}
  }).catch(()=>{});
  };if(batch){batch.commit=commit;return;}commit();
 }catch(e){if(batch){if(id===plotSeq){chartLoading=false;plotSig='';}throw e;}if(pan&&(drag!==pan||pan.targetStart!==panTarget)){if(id===plotSeq){chartLoading=false;plotSig='';}return;}if(id===plotSeq&&e.name!=='AbortError'){chartLoading=false;plotSig='';if(pan)pan.failedTarget=panTarget;setPaneState('price','error','行情暂未更新');setPaneState('contribution','error','演变暂未更新');drawAll();setStatus('图表暂未更新：'+e.message,true);}}
}
function previewDailyCharts(snapshot,buffer){
 if(!snapshot||!buffer||buffer.snapshot!==snapshot)return snapshot?.charts||charts;
 if(previewModel?.snapshot===snapshot&&previewModel.buffer===buffer)return previewModel.charts;
 const one=buffer.series.get('one'),index=new Map((one?.records||[]).map(r=>[r.date,r.raw])),projected={price:[],contribution:[]};
 for(const which of ['price','contribution'])for(const old of snapshot.charts[which]){
  const source=buffer.series.get(old.id),date=old.anchor?.[0];let next=old;
  if(source&&old.records.length&&date){
   if(which==='price'){
    const base=source.records.find(r=>r.date===date)?.value??(source.anchor?.[0]===date?100:null);
    if(Number.isFinite(base)&&base>0){const ratio=100/base;next={...old,records:source.records.map(r=>({...r,value:r.value*ratio,ma:r.ma==null?null:r.ma*ratio,...(r.ohlc?{ohlc:r.ohlc.map(x=>x*ratio)}:{})}))};}
   }else if(snapshot.metric!=='active_pct'){
    const base=source.records.find(r=>r.date===date)?.raw,from=index.get(source.anchor?.[0]),to=index.get(date);
    if(Number.isFinite(base)&&Number.isFinite(from)&&Number.isFinite(to)&&to>0){const ratio=from/to;next={...old,records:source.records.map(r=>({...r,value:(r.raw-base)*ratio,raw:(r.raw-base)*ratio}))};}
   }
  }
  projected[which].push(next);
 }
 previewModel={snapshot,buffer,charts:projected};return projected;
}
function scheduleDailyBuffer(snapshot,p){
 clearTimeout(dailyWarmTimer);dailyWarmAbort?.abort();dailyBuffer=previewModel=null;
 if(INTRADAY_VIEW||S.period!=='D')return;
 const dates=META.dates.filter(d=>d>=META.model.start),a=dates.findIndex(d=>d>=p.start),b=dates.findLastIndex(d=>d<=p.end);
 if(a<0||b<a||a===0&&b===dates.length-1)return;
 const margin=Math.min(120,Math.max(30,b-a+1));
 const range={...p,start:dates[Math.max(0,a-margin)],end:dates[Math.min(dates.length-1,b+margin)]},metric=S.majorMetric;
 const controller=dailyWarmAbort=new AbortController(),options={signal:controller.signal,background:true};
 const current=()=>!controller.signal.aborted&&dailySnapshot===snapshot&&snapshot.context===dailyContext()&&!document.hidden&&!INTRADAY_VIEW;
 const jobs=[];
 for(const series of snapshot.charts.price){
  const route=series.id==='one'?'curve':series.id.startsWith('major-index-')?'major-index':'quote';
  // One preceding close is also needed for the existing contribution rebasing.
  const params=series.id==='one'?{...range,start:dates[Math.max(0,a-margin-1)],key:'one'}:
   route==='major-index'?{...range,code:series.id.slice(12),metric,intraday:'0',quote_revision:LIVE_STATUS?.index_quote_revision,amv_revision:LIVE_STATUS?.index_amv_revision}:
   {...range,key:series.key||'original'};
  jobs.push({route,series,params});
 }
 // Never estimate anchor-qualified AMV from additive contribution data.
 if(snapshot.metric!=='active_pct')for(const series of snapshot.charts.contribution)jobs.push({route:'curve',series,params:{...range,key:series.key}});
 const held=new Map();let busy=false;
 async function readNext(){
  if(!current()||busy||!jobs.length||chartLoading||snapshotSyncBusy||insightRequest)return;
  // Speculate only on the nearby main line. Auxiliary work requires an actual
  // gesture; publish each response immediately and stop when the commit starts.
  if(jobs[0].series.id!=='one'&&!panCommitPending)return;
  const {route,series,params}=jobs.shift();busy=true;
  try{
   const r=await api(route,params,options);
   if(!current())return;
   held.set(series.id,route==='quote'||route==='major-index'&&metric==='quote'?
    {...quoteSeries(r,series.label,series.color,series.type),id:series.id}:
    lineSeries(r,series.label,series.color,series.id==='one'||route==='major-index'));
   dailyBuffer={snapshot,series:new Map(held)};previewModel=null;
   if(panCommitPending){charts=previewDailyCharts(snapshot,dailyBuffer);requestDraw();}
  }catch{return;}
  finally{busy=false;}
  if(jobs.length&&panCommitPending)dailyWarmTimer=setTimeout(readNext,30);
 }
 snapshot.expand=()=>{if(!busy&&current()){clearTimeout(dailyWarmTimer);dailyWarmTimer=setTimeout(readNext,0);}};
 dailyWarmTimer=setTimeout(readNext,400);
}
function dailyContext(){return JSON.stringify([liveQuery(),S.tax,S.metric,S.period,S.adjust,S.majorIndices,S.majorMetric,S.evolutionDirection,[...hiddenAuto],overlays]);}
function beginDailyPreview(){
 if(dailySnapshot&&dailySnapshot.context!==dailyContext()){charts={price:charts.price.filter(s=>s.id==='one'),contribution:[]};clearDailyBuffer();}
 chartAbort?.abort();rankAbort?.abort();++plotSeq;++seq;chartLoading=false;plotSig='';pendingRanks=null;
 if(!panCommitPending){DATA=BOARD_DATA=STOCK_DATA=null;clearResearch();$('ranking').innerHTML=$('members').innerHTML='<div class="empty">区间预览 · 停止操作后更新排名</div>';}
 if(!panCommitPending)dailySnapshot?.expand?.();
 panCommitPending=true;charts=previewDailyCharts(dailySnapshot,dailyBuffer);$('export-rank').disabled=$('export-members').disabled=true;$('market-summary').innerHTML='<span class="muted">视窗预览 · 数值待更新</span>';setPaneState('price','ready');setPaneState('contribution','ready');
}
function dailyIndexSummary(){return !INTRADAY_VIEW&&EVOLUTION.kind!=='intraday'&&S.period==='D';}
function renderMarketSummary(){
 if(typeof periodTransition!=='undefined'&&periodTransition?.loading&&!periodTransition.keepPrice&&paneStates.price==='loading')return;
 if(drag||panCommitPending){$('market-summary').innerHTML='<span class="muted">视窗预览 · 数值待更新</span>';return;}
 const el=$('market-summary'),one=charts.price.find(s=>s.id==='one'),last=one?.records.at(-1);
 if(!last||chartLoading&&paneStates.price!=='ready'){const m=DATA?.market;el.innerHTML=m?`<b class="${sign(m.change)}">${fmt(m.change)}%</b>${!INTRADAY_VIEW&&DATA.provisional?` <span class="muted" title="${esc(DATA.provisional_asof)}">临时</span>`:''}`:'';return;}
 const range=last.value-100,rangeValue=`<b class="${sign(range)}">${fmt(range)}%</b>`;
 if(!dailyIndexSummary()){el.innerHTML=rangeValue;return;}
 const date=hoverKey||S.end,r=one.records.find(r=>r.date===date),daily=r?.changePct;
 // changePct comes from the full source history, including the prior close
 // outside the visible window. Never subtract normalized cumulative returns.
 const dayValue=Number.isFinite(daily)?`<b class="${sign(daily)}">${fmt(daily)}%</b>`:'<b class="muted">—</b>',pending=r?.provisional?` <span class="summary-label" title="${esc(r.provisionalAsOf||'')}临时数据">临时</span>`:'';
 el.innerHTML=`<span class="summary-readout summary-range"><span class="summary-label">区间</span> ${rangeValue}</span><span class="summary-readout summary-day" title="${esc(date)} · 相对前一交易日"> <span class="summary-label">单日</span> ${dayValue} <span class="summary-date">· ${esc(date.slice(5))}</span>${pending}</span>`;
}
function priceAxisValue(v){return axisValue(v-100);}
function hoverStamp(key,{minutesOnly=false}={}){
 if(!key.includes('T'))return key+(S.period==='W'?' 所在周':S.period==='M'?' 所在月':'');
 return (EVOLUTION.window_days>1?key.slice(5,10)+' ':'')+key.slice(11,minutesOnly?16:19);
}
function priceTooltip(p,key){
 const rows=[];
 for(const [i,s] of p.series.entries()){
  if(dailyIndexSummary()&&s.id==='one')continue;
  let quote='';
  if(s.id.startsWith('major-index-')&&S.majorMetric==='quote')quote='点位';
  else if(s.id.startsWith('overlay-')||s.id==='original')quote='价格';
  rows.push({s,quote,r:p.maps[i].get(key)});
 }
 if(!rows.length)return '';
 const prices=[...new Set(rows.map(row=>row.quote).filter(Boolean))],withQuotes=prices.length>0;
 let html='<div class="tip-values'+(withQuotes?' with-quotes':'')+'"><strong>'+esc(hoverStamp(key))+'</strong>';
 if(withQuotes)html+='<span class="muted">'+prices.join('/')+'</span>';
 html+='<span class="muted">区间涨跌</span>';
 for(const {s,quote,r} of rows){
  html+='<span class="tip-name" style="--curve:'+themeInk(s.color)+'"><span>'+esc(hoverName(s))+'</span></span>';
  if(withQuotes)html+='<span class="tip-number">'+(quote?num(r?.raw):'')+'</span>';
  const change=r?.value-100;
  html+=Number.isFinite(change)?'<span class="tip-number '+sign(change)+'">'+fmt(change)+'%</span>':'<span class="muted">—</span>';
  if(!r)continue;
  const detail=[];
  if(r.provisional)detail.push('临时 '+(String(r.provisionalAsOf||'').match(/\d\d:\d\d(?::\d\d)?/)?.[0]||''));
  if(s.type==='candle'&&r.rawOHLC)detail.push(['开','高','低','收'].map((label,i)=>label+' '+num(r.rawOHLC[i])).join('　'));
  if(hasMA(s))detail.push('趋势 '+num(r.rawMA));
  if(S.period!=='D')detail.push(r.date);
  if(detail.length)html+='<span class="muted tip-detail">'+esc(detail.join(' · '))+'</span>';
 }
 return html+'</div>';
}
// Rank corners once for this plot and card size. Count ink near each corner,
// including the trend, without reading pixels or revisiting history on every move.
function tipCorners(p,w,h){
 const left=p.pad.left+8,right=p.width-p.pad.right-w-8,top=2,bottom=p.height-p.pad.bottom-h-6;
 const corners=[{x:right,y:top},{x:left,y:top},{x:right,y:bottom},{x:left,y:bottom}];
 for(const c of corners)c.ink=0;
 for(const [n,s] of p.series.entries()){
  const ma=hasMA(s);
  for(const [i,key] of p.keys.entries()){
   const x=p.x(i);
   if(x>left+w+6&&x<right-6)continue;
   const r=p.maps[n].get(key);if(!r)continue;
   const y=p.y(r.value),trend=ma&&r.ma!=null?p.y(r.ma):NaN;
   for(const c of corners){
    if(x<c.x-6||x>c.x+w+6)continue;
    if(y>=c.y-6&&y<=c.y+h+6||trend>=c.y-6&&trend<=c.y+h+6)c.ink++;
   }
  }
 }
 return corners.sort((a,b)=>a.ink-b.ink);
}
function showPriceTip(p,key,x,y){
 const tip=$('price-tip');
 if(p.tipKey!==key||tip.hidden){
  const html=priceTooltip(p,key);if(!html){tip.hidden=true;return;}
  tip.innerHTML=html;tip.hidden=false;p.tipKey=key;
  const w=tip.offsetWidth,h=tip.offsetHeight;
  if(p.tipSize?.w!==w||p.tipSize.h!==h)p.tipSize={w,h,corners:tipCorners(p,w,h)};
 }
 const {w,h,corners}=p.tipSize;
 const cursor=plotInfo.pointer.x;
 const clearX=c=>Math.max(cursor,x)<c.x-14||Math.min(cursor,x)>c.x+w+14;
 const clearY=c=>y<c.y-14||y>c.y+h+14;
 const last=p.tipSize.corner;
 const corner=last&&clearX(last)?last:corners.find(c=>!c.ink&&clearX(c))||corners.find(c=>!c.ink&&clearY(c));
 p.tipSize.corner=corner;
 let left=corner?.x,top=corner?.y;
 // Keep the chart and its index toggles clear when there's room below both.
 if(!corner||w>p.width-p.pad.left-p.pad.right-16||h>p.height-p.pad.top-p.pad.bottom-12){
  const rect=$('price-chart').getBoundingClientRect(),legendBottom=$('price-legend').getBoundingClientRect().bottom;
  left=(p.width-w)/2;
  if(legendBottom+h+6<=innerHeight)top=legendBottom-rect.top+6;
  else if(rect.bottom+h+6<=innerHeight)top=p.height+6;
  else if(rect.top>=h+6)top=-h-6;
  else{
   const best=corners.find(c=>clearX(c)||clearY(c));
   left=Math.max(0,Math.min(p.width-w,best?.x??left));
   top=Math.max(-rect.top,Math.min(innerHeight-rect.top-h,best?.y??(y>p.height/2?0:p.height-p.pad.bottom-h)));
  }
 }
 tip.style.transform='translate('+Math.round(left)+'px,'+Math.round(top)+'px)';
}
function bucket(d){if(d.includes('T'))return d;if(S.period==='M')return d.slice(0,7);if(S.period==='W'){const x=new Date(d+'T00:00:00Z'),offset=(x.getUTCDay()+6)%7;x.setUTCDate(x.getUTCDate()-offset);return x.toISOString().slice(0,10);}return d;}
const plotInfo={},paintCaches={},legendCaches={};let drag=null,wheelTimer,panRAF=0,panCommitPending=false,minuteViewport=null,drawRAF=0,plotModel=null;
function preparedPlots(){
 if(plotModel?.charts===charts&&plotModel.period===S.period)return plotModel;
 const maps=new WeakMap(),records=new WeakMap(),keys=new Set();
 for(const series of [...charts.price,...charts.contribution]){const rows=series.records.map(r=>({key:bucket(r.date),record:r}));records.set(series,rows);maps.set(series,new Map(rows.map(r=>[r.key,r.record])));for(const row of rows)keys.add(row.key);}
 return plotModel={charts,period:S.period,keys:[...keys].sort(),maps,records};
}
function nearestPlotIndex(p,xx){if(!p?.keys.length)return null;if(p.fixedDay&&xx<=p.width-p.pad.right&&(xx<p.x(0)-4||xx>p.x(p.keys.length-1)+4))return null;let lo=0,hi=p.keys.length;while(lo<hi){const mid=(lo+hi)>>1;if(p.x(mid)<xx)lo=mid+1;else hi=mid;}if(!lo)return 0;if(lo===p.keys.length)return lo-1;return Math.abs(p.x(lo-1)-xx)<=Math.abs(p.x(lo)-xx)?lo-1:lo;}
function requestDraw(){if(!drawRAF)drawRAF=requestAnimationFrame(()=>{drawRAF=0;drawAll();});}
const axisFont='10px "SFMono-Regular",Consolas,"Liberation Mono",monospace';
function drawAxisTag(ctx,text,left,center,width){
 const light=OneChartTheme.mode==='light';
 ctx.beginPath();ctx.roundRect(left+.5,center-8.5,width-1,17,2);
 ctx.fillStyle=light?'#e4e4e4':'#36434e';ctx.fill();
 ctx.strokeStyle=light?'#a3a3a3':'#576775';ctx.stroke();
 ctx.fillStyle=light?'#242424':'#edf1f4';ctx.textAlign='center';ctx.textBaseline='middle';
 ctx.fillText(text,left+width/2,center+.5);
}
function drawHover(ctx,p){
 const price=ctx.canvas.id==='price-chart',pointer=plotInfo.pointer;
 const i=hoverKey&&!drag&&!panCommitPending&&!chartLoading?p?.keyPositions?.get(hoverKey):null;
 if(i==null){if(price)$('price-tip').hidden=true;return;}
 const local=pointer?.which===(price?'price':'contribution');
 const x=p.x(i),bottom=p.height-p.pad.bottom,y=pointer?.y;
 const horizontal=local&&Number.isFinite(y)&&y>=p.pad.top&&y<=bottom;
 if(price&&!horizontal)$('price-tip').hidden=true;
 ctx.save();
 ctx.strokeStyle=OneChartTheme.mode==='light'?'#6b6b6b91':'#8198ab91';
 ctx.lineWidth=1;ctx.setLineDash([3,3]);ctx.beginPath();
 ctx.moveTo(x,p.pad.top);ctx.lineTo(x,bottom);
 if(horizontal){ctx.moveTo(p.pad.left,y);ctx.lineTo(p.width-p.pad.right,y);}
 ctx.stroke();ctx.setLineDash([]);ctx.font=axisFont;
 if(local){
  const stamp=hoverStamp(hoverKey,{minutesOnly:true}),w=Math.ceil(ctx.measureText(stamp).width)+12;
  const left=Math.round(Math.max(p.pad.left,Math.min(x-w/2,p.width-p.pad.right-w)));
  // Erase entire intersecting tick labels on the transient layer only.
  for(const b of p.timeLabels)if(b.end>=left-3&&b.start<=left+w+3)ctx.clearRect(b.start-1,bottom+8,b.end-b.start+2,19);
  drawAxisTag(ctx,stamp,left,bottom+18,w);
  if(horizontal){
   const v=p.valueAt(y),value=price?v-100:v*metricScale();
   const text=Number(value.toFixed(2)).toFixed(2)+(price?'%':metricUnit());
   for(const yy of p.valueLabels)if(Math.abs(yy-y)<16)ctx.clearRect(0,yy-7,p.pad.left-1,15);
   drawAxisTag(ctx,text,0,Math.round(y),p.pad.left-3);
   if(price)showPriceTip(p,hoverKey,x,y);
  }
 }
 ctx.restore();
 if(!price)drawContributionReadout(ctx,p);
}
function drawPanFrame(){if(!panRAF)panRAF=requestAnimationFrame(()=>{panRAF=0;drawAll();});}
function movePan(d,dx){
 d.dx=dx;if(Math.abs(dx)<5&&!d.moved){drawPanFrame();return;}d.moved=true;
 d.floatStart=Math.max(0,Math.min(d.nav.bars.length-d.nav.count,d.nav.start-dx/d.pitch));d.targetStart=Math.round(d.floatStart);
 if(d.targetStart===d.nav.start){S.start=d.originalRange.start;S.end=d.originalRange.end;setHistoryDateLabel();}
 else setNavRange(d.nav,d.targetStart,d.nav.count,false,true);
 if(!d.previewWritten){beginDailyPreview();$('export-rank').disabled=true;$('export-members').disabled=true;$('market-summary').innerHTML='<span class="muted">区间预览 · 松手更新统计</span>';d.previewWritten=true;}
 setStatus('拖动预览：'+S.start+' — '+S.end+' · 松手更新排行与统计');drawPanFrame();
 // Cached real observations preview immediately. No request is issued per move.
}
function legendCutoff(s){const last=s.records.at(-1)?.date,expected=(META.navigationDates||META.dates).findLast(d=>d<=S.end)||S.end;return last&&last<expected?'· 至'+(last.slice(0,4)===S.end.slice(0,4)?last.slice(5):last):'';}
function intradayClock(key){const seconds=Number(key.slice(11,13))*3600+Number(key.slice(14,16))*60+Number(key.slice(17,19));return Date.parse(key)-Math.min(Math.max(seconds-41400,0),5400)*1000;}
function intradayPosition(key,days){return days.indexOf(key.slice(0,10))*14400000+Math.min(14400000,Math.max(0,intradayClock(key)-intradayClock(key.slice(0,10)+'T09:30:00+08:00')));}
function intradayDomain(keys,windowDays=1,viewport=null){
 const days=[...new Set(keys.map(key=>key.slice(0,10)))],clocks=keys.map(key=>intradayPosition(key,days)),fixedDay=windowDays===1&&!viewport&&days.length===1;
 // Axis extent is not an observation: leave unobserved trading time empty.
 const from=fixedDay?0:clocks[0],to=fixedDay?14400000:clocks.at(-1);
 return {days,clocks,from,to,span:clocks.length?to-from:0,fixedDay};
}
function halfHourTicks(days,clockX,left,right){
 const groups=new Map();for(const day of days)for(const time of ['09:30','10:00','10:30','11:00','11:30','13:00','13:30','14:00','14:30','15:00']){const clock=intradayPosition(day+'T'+time+':00+08:00',days),tx=clockX(clock);if(tx<left||tx>right)continue;const tick=groups.get(clock)||{x:tx,labels:[]};if(!tick.labels.includes(time))tick.labels.push(time);groups.set(clock,tick);}
 return [...groups.values()].map(t=>({x:t.x,label:t.labels.join('/')}));
}
function drawTimeTicks(ctx,ticks,bottom,labelY,left,right,labels=[],ink=themeInk('#a1afbe')){
 ctx.strokeStyle=themeInk('#536273');ctx.fillStyle=ink;ctx.textAlign='center';ctx.setLineDash([]);
 for(const tick of ticks){ctx.beginPath();ctx.moveTo(tick.x,bottom);ctx.lineTo(tick.x,bottom+5);ctx.stroke();}
 const boxes=ticks.map(t=>{const size=ctx.measureText(t.label).width,center=Math.max(left+size/2,Math.min(right-size/2,t.x));return {...t,center,start:center-size/2,end:center+size/2};}),last=boxes.at(-1);let end=-Infinity;
 // Preserve all 30-minute marks; only crowded text is omitted, never observations.
 for(const b of boxes){
  if(b.start<end+10||b!==last&&b.end>last.start-10)continue;
  ctx.fillText(b.label,b.center,labelY);labels.push(b);end=b.end;
 }
}
function renderIndexToggles(series){
 const el=$('price-legend'),one=series.find(s=>s.id==='one'),trend=S.ma10&&!hiddenMA.has('one');el.querySelector('.fixed-index-toggles')?.remove();
 el.insertAdjacentHTML('afterbegin',`<div class="fixed-index-toggles" role="group" aria-label="指数与趋势线显示"><div class="base-index-toggles"><span class="fixed-index-name" title="${esc(one?.records.length?'实际截至 '+one.records.at(-1).date:'活跃指数固定显示')}"><span class="swatch" style="background:${themeInk('#f0bf73')}"></span>活跃指数</span><button data-index-trend aria-pressed="${!INTRADAY_VIEW&&trend}" class="index-display-toggle ${!INTRADAY_VIEW&&trend?'active':''}" style="--curve:${themeInk('#ffffff')}" ${INTRADAY_VIEW?'hidden':''}>趋势线</button>${INTRADAY_VIEW?`<button data-index-mean aria-pressed="${S.intradayMean}" class="index-display-toggle ${S.intradayMean?'active':''}" style="--curve:${themeInk('#ffffff')}" title="${esc(series.find(s=>s.id==='intraday-mean')?.note||'每分钟指数值按同股相邻分钟新增成交额加权；每日重置，不是成交均价')}">成交均线</button>`:''}</div><div class="major-index-toggles">${Object.entries(INDEX_LABELS).map(([code,name])=>{const active=S.majorIndices.includes(code),s=series.find(x=>x.id==='major-index-'+code),note=active?(s?.records.length?legendCutoff(s):s?.note||'读取指数…'):'单击显示';return `<button data-index-toggle="${code}" class="index-display-toggle ${active?'active':''}" aria-pressed="${active}" style="--curve:${themeInk(INDEX_COLORS[code])}" title="${esc(note)}">${name}</button>`;}).join('')}</div></div>`);
}
function drawIndexLine(ctx,keys,map,positions,sx,y){
 const paths=new Map(),piece=(a,b,color,dash)=>{const key=color+'|'+dash;if(!paths.has(key))paths.set(key,new Path2D());const p=paths.get(key);p.moveTo(...a);p.lineTo(...b);};let previous=null;
 for(const key of keys){const r=map.get(key),i=positions.get(key);if(!r){previous=null;continue;}if(r.gapBefore)previous=null;
  if(previous){const a=previous.r,A=[sx(previous.i),y(a.value)],B=[sx(i),y(r.value)],da=Number.isFinite(a.ma)?a.value-a.ma:NaN,db=Number.isFinite(r.ma)?r.value-r.ma:NaN,dash=Boolean(a.provisional||r.provisional);if(Number.isFinite(da)&&Number.isFinite(db)&&da*db<0){const t=da/(da-db),I=[A[0]+t*(B[0]-A[0]),A[1]+t*(B[1]-A[1])];piece(A,I,da>0?'#f27980':'#f0bf73',dash);piece(I,B,db>0?'#f27980':'#f0bf73',dash);}else piece(A,B,Number.isFinite(da)&&Number.isFinite(db)&&(da>0||db>0)?'#f27980':'#f0bf73',dash);}
  previous={r,i};
 }
 for(const [key,p] of paths){const [color,dash]=key.split('|');ctx.strokeStyle=themeInk(color);ctx.setLineDash(dash==='true'?[5,4]:[]);ctx.stroke(p);}ctx.setLineDash([]);
 keys.forEach((key,i)=>{const r=map.get(key);if(!r)return;const before=i>0&&map.has(keys[i-1])&&!r.gapBefore,next=map.get(keys[i+1]);if(!before&&(!next||next.gapBefore)){ctx.fillStyle=themeInk(Number.isFinite(r.ma)&&r.value>r.ma?'#f27980':'#f0bf73');ctx.beginPath();ctx.arc(sx(i),y(r.value),2.8,0,Math.PI*2);ctx.fill();}});
}
function fillIntradayIndex(ctx,keys,map,positions,x,y,top,bottom,color){
 // Close each observed run at its own endpoints, leaving gaps and future time clear.
 const area=new Path2D();
 let first=null,last=null;
 function finish(){
  if(first!==null&&last>first){area.lineTo(last,bottom);area.lineTo(first,bottom);area.closePath();}
  first=last=null;
 }
 for(const key of keys){
  const r=map.get(key);
  if(!Number.isFinite(r?.value)){finish();continue;}
  if(r.gapBefore)finish();
  last=x(positions.get(key));
  if(first===null){first=last;area.moveTo(last,y(r.value));}
  else area.lineTo(last,y(r.value));
 }
 finish();
 const shade=ctx.createLinearGradient(0,top,0,bottom);
 shade.addColorStop(0,color+(OneChartTheme.mode==='light'?'21':'2a'));
 shade.addColorStop(1,color+'00');
 ctx.fillStyle=shade;ctx.fill(area);
}
function drawPlot(which){
 if(periodTransition?.previous&&!periodTransition.chartReady&&paneStates[which]==='loading'&&charts[which].length)return;
 const canvas=$(which+'-chart'),series=charts[which].filter(s=>s.id!=='intraday-mean'||S.intradayMean),width=canvas.clientWidth;const focused=S.focus&&(S.focus.startsWith('b:')?S.boardOpen:S.stockOpen)?S.focus:null,emphasis=which==='contribution'&&series.some(s=>s.id===hoverSeries)?hoverSeries:null;if(!width)return;const height=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2),paintKey=JSON.stringify([OneChartTheme.mode,width,height,dpr,S.period,S.start,S.end,EVOLUTION.kind,EVOLUTION.window_days||1,S.ma10,S.intradayMean,[...hiddenMA],focused,emphasis,minuteViewport,panCommitPending,paneStates[which]]),cached=paintCaches[which];const ctx=canvas.getContext('2d');
 if(!drag&&cached?.charts===charts&&cached.key===paintKey){ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);ctx.drawImage(cached.canvas,0,0,width,height);drawHover(ctx,plotInfo[which]);return;}
 if(canvas.width!==Math.round(width*dpr))canvas.width=Math.round(width*dpr);if(canvas.height!==Math.round(height*dpr))canvas.height=Math.round(height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
 const model=preparedPlots(),pad={left:44,right:which==='contribution'?(width<500?125:170):14,top:15,bottom:EVOLUTION.kind==='intraday'&&(EVOLUTION.window_days||1)>1?43:29},firstKey=bucket(S.start),lastKey=bucket(S.end),keys=EVOLUTION.kind==='intraday'?model.keys.filter(k=>!minuteViewport||k>=minuteViewport[0]&&k<=minuteViewport[1]):navWindow().bars.filter(b=>b.key>=firstKey&&b.key<=lastKey).map(b=>b.key),visibleKeys=new Set(keys),maps=series.map(s=>model.maps.get(s));let values=series.flatMap(s=>model.records.get(s).filter(r=>visibleKeys.has(r.key)).flatMap(({record:r})=>s.type==='candle'?r.ohlc:[r.value]));
 const legendKey=JSON.stringify([OneChartTheme.mode,S.ma10,S.intradayMean,[...hiddenMA],INTRADAY_VIEW,S.majorIndices,drag||wheelTimer?'':S.end]);
 if(legendCaches[which]?.charts!==charts||legendCaches[which]?.key!==legendKey){
 $(''+which+'-legend').innerHTML=series.filter(s=>which!=='price'||s.id!=='one'&&s.id!=='intraday-mean'&&!s.id.startsWith('major-index-')).map(s=>`<span class="legend-item" title="${esc((s.anchor?'基准 '+s.anchor[0]+'；':'')+(s.records.length?'实际截至 '+s.records.at(-1).date:s.note))}"><span class="swatch" style="background:${themeInk(s.color)}"></span>${which==='contribution'&&s.key?`<button class="curve-link" style="color:${themeInk(s.color)}" data-plot-entity="${s.key}" title="${esc(hoverName(s))}">${esc(hoverName(s))}</button>`:`<span style="color:${themeInk(s.color)}">${esc(s.label)}</span>`} <span class="muted">${s.records.length?legendCutoff(s):esc(s.note||'该区间无数据')}${s.records.length&&s.note?' · '+esc(s.note):''}</span>${s.id==='one'?'':`<button data-close-series="${s.id}" aria-label="隐藏或移除${esc(s.label)}">×</button>`}</span>${which==='price'&&hasMA(s)&&s.records.some(r=>r.ma!=null)?`<span class="legend-item ma-legend"><span class="swatch" style="color:${themeInk(s.id==='one'?'#ffffff':s.color)};background:none;border-top:${s.id==='one'?'1px solid':'2px dashed'} currentColor"></span><span style="color:${themeInk(s.id==='one'?'#ffffff':s.color)}">${esc(s.label)} 趋势线</span><button data-close-ma="${s.id}" aria-label="隐藏${esc(s.label)}趋势线">×</button></span>`:''}`).join('');
 if(which==='price'){renderIndexToggles(series);$('price-legend').style.paddingRight=pad.right+'px';}
 legendCaches[which]={charts,key:legendKey};}
 if(!values.length){
  if(which==='price')$('price-tip').hidden=true;
  ctx.fillStyle=themeInk('#a1afbe');ctx.font='13px sans-serif';if(paneStates[which]==='ready')ctx.fillText(panCommitPending?'正在补取此范围的真实数据…':which==='price'?'该区间暂无可用行情':'该区间暂无可用演变数据',pad.left,55);
  const pw=width-pad.left-pad.right,x=i=>pad.left+(i+.5)/Math.max(1,keys.length)*pw;
  plotInfo[which]=!INTRADAY_VIEW&&panCommitPending&&keys.length?{keys,maps,series,x,y:()=>height/2,pad,width,height,endLabels:[]}:null;
  if(plotInfo[which]){ctx.font='11px ui-monospace,monospace';ctx.fillText(keys[0]+' — '+keys.at(-1),pad.left,height-7);}return;
 }
 const priceZero=which==='price'&&EVOLUTION.kind==='intraday'&&(EVOLUTION.window_days||1)===1,zero=which==='contribution'?0:priceZero?100:null;
 let lo=Math.min(...values,zero??Infinity),hi=Math.max(...values,zero??-Infinity),margin=(hi-lo)*.07||Math.max(Math.abs(hi)*.01,.01);lo-=margin;hi+=margin;
 ctx.font=axisFont;
 const timeLabels=[],valueLabels=[],axisInk=OneChartTheme.mode==='light'?'#5b5b5b':'#a5afb9';
 const valueAt=pixel=>hi-(pixel-pad.top)*(hi-lo)/(height-pad.top-pad.bottom);
 const display=v=>which==='price'?v-100:v*metricScale(),unit=which==='price'?'%':metricUnit();
 pad.left=Math.max(55,...[lo,hi].map(v=>Math.ceil(ctx.measureText(display(v).toFixed(2)+unit).width)+15));
 if(which==='price')$('price-legend').style.paddingLeft=pad.left+'px';
 const pw=width-pad.left-pad.right,ph=height-pad.top-pad.bottom,intraday=EVOLUTION.kind==='intraday',keyPositions=new Map(keys.map((k,i)=>[k,i])),domain=intraday?intradayDomain(keys,EVOLUTION.window_days||1,minuteViewport):null,plotDays=domain?.days||[],clocks=domain?.clocks||[],span=domain?.span||0,x=i=>pad.left+(intraday&&span>0?.02+.96*(clocks[i]-domain.from)/span:(i+.5)/keys.length)*pw,y=v=>pad.top+(hi-v)/(hi-lo)*ph;ctx.lineWidth=1;
 const clockX=t=>pad.left+(.02+.96*(t-domain.from)/span)*pw,timeTicks=intraday&&span>0?halfHourTicks(plotDays,clockX,pad.left,width-pad.right):[],lunchDividers=intraday&&span>0?plotDays.filter(day=>{const subset=keys.filter(k=>k.startsWith(day));return domain.fixedDay||subset[0].slice(11,16)<='11:30'&&subset.at(-1).slice(11,16)>='13:00';}).map(day=>clockX(intradayPosition(day+'T13:00:00+08:00',plotDays))):[],dayDividers=intraday&&span>0?plotDays.slice(1).map(day=>clockX(intradayPosition(day+'T09:30:00+08:00',plotDays))):[],lunchDivider=lunchDividers[0]??null;
 for(let i=0;i<=4;i++){
  const v=lo+(hi-lo)*i/4,yy=y(v);
  ctx.strokeStyle=OneChartTheme.mode==='light'?'#00000012':'#ffffff0c';
  ctx.beginPath();ctx.moveTo(pad.left,yy);ctx.lineTo(width-pad.right,yy);ctx.stroke();
  if(priceZero&&Math.abs(yy-y(100))<=12)continue;
  ctx.fillStyle=axisInk;ctx.textAlign='right';ctx.fillText(axisValue(display(v)),pad.left-7,yy+3.5);valueLabels.push(yy);
 }
 ctx.fillStyle=axisInk;ctx.textAlign='right';ctx.fillText(unit,pad.left-7,height-7);
 if(zero!==null){ctx.strokeStyle=OneChartTheme.mode==='light'?'#858585':'#586877';ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(pad.left,y(zero));ctx.lineTo(width-pad.right,y(zero));ctx.stroke();ctx.setLineDash([]);if(priceZero){ctx.fillStyle=axisInk;ctx.textAlign='right';ctx.fillText('0.0',pad.left-7,y(100)+3.5);valueLabels.push(y(100));}}
 for(const [positions,color] of [[lunchDividers,'#475564'],[dayDividers,'#718296']]){ctx.strokeStyle=themeInk(color);ctx.setLineDash([2,3]);for(const xx of positions){ctx.beginPath();ctx.moveTo(xx,pad.top);ctx.lineTo(xx,height-pad.bottom);ctx.stroke();}ctx.setLineDash([]);}
 const panOffset=drag&&!drag.minute&&drag.button===0?(drag.targetStart-drag.floatStart)*drag.pitch:0;
 const sx=i=>x(i)+panOffset;
 if(intraday&&span>0){
  drawTimeTicks(ctx,timeTicks,height-pad.bottom,plotDays.length>1?height-21:height-7,pad.left,width-pad.right,timeLabels,axisInk);
  if(plotDays.length>1){
   const labelWidth=ctx.measureText('00-00').width;
   let next=pad.left;
   plotDays.forEach((day,i)=>{
    const from=Math.max(i*14400000,clocks[0]),to=Math.min((i+1)*14400000,clocks.at(-1));
    const center=Math.min(width-pad.right-labelWidth/2,Math.max(pad.left+labelWidth/2,clockX((from+to)/2)));
    if(center-labelWidth/2<next)return;
    ctx.fillText(day.slice(5),center,height-7);next=center+labelWidth/2+6;
   });
  }
 }
 else{
  const ticks=Math.min(7,Math.max(pw<130?1:2,Math.floor(pw/(keys[0]?.includes('T')?70:90))),keys.length);
  for(let j=0;j<ticks;j++){
   const i=ticks===1?0:Math.round(j*(keys.length-1)/(ticks-1)),tx=(j===0?pad.left:j===ticks-1?width-pad.right:x(i))+panOffset;
   if(tx<pad.left||tx>width-pad.right)continue;
   ctx.strokeStyle=themeInk('#536273');ctx.beginPath();ctx.moveTo(tx,height-pad.bottom);ctx.lineTo(tx,height-pad.bottom+5);ctx.stroke();
   const label=keys[i].includes('T')?keys[i].slice(11,16):keys[i],size=ctx.measureText(label).width;
   const start=j===0?tx:j===ticks-1?tx-size:tx-size/2;
   ctx.fillStyle=axisInk;ctx.textAlign='left';ctx.fillText(label,start,height-7);
   timeLabels.push({start,end:start+size});
  }
 }
 ctx.save();ctx.beginPath();ctx.rect(pad.left,pad.top,pw,ph);ctx.clip();
 const lineKeys=series.map((s,i)=>intraday&&(S.majorIndices.length||s.id==='intraday-mean')?keys.filter(key=>maps[i].has(key)):keys);
 if(intraday&&which==='price'){
  const main=series.findIndex(s=>s.id==='one');
  if(main>=0)fillIntradayIndex(ctx,lineKeys[main],maps[main],keyPositions,sx,y,pad.top,height-pad.bottom,themeInk(series[main].color));
 }
 series.forEach((s,si)=>{const map=maps[si];ctx.globalAlpha=emphasis&&emphasis!==s.id?.45:1;ctx.strokeStyle=themeInk(s.color);ctx.lineWidth=emphasis===s.id?2.6:(s.lineWidth||1.6);
  if(s.type==='candle'){const bw=Math.min(9,Math.max(1,pw/keys.length*.62));keys.forEach((key,i)=>{const r=map.get(key);if(!r)return;const [o,h,l,c]=r.ohlc,color=c>o?'#f27980':c<o?'#66c3a3':'#a1afbe';ctx.strokeStyle=themeInk(color);ctx.fillStyle=themeInk(color);ctx.lineWidth=1;ctx.setLineDash(r.provisional?[3,3]:[]);ctx.beginPath();ctx.moveTo(sx(i),y(h));ctx.lineTo(sx(i),y(l));ctx.stroke();if(r.provisional)ctx.strokeRect(sx(i)-bw/2,Math.min(y(o),y(c)),bw,Math.max(1,Math.abs(y(o)-y(c))));else ctx.fillRect(sx(i)-bw/2,Math.min(y(o),y(c)),bw,Math.max(1,Math.abs(y(o)-y(c))));ctx.setLineDash([]);});}
  else if(which==='price'&&s.id==='one'&&hasMA(s)){drawIndexLine(ctx,keys,map,keyPositions,sx,y);}
  else{ctx.beginPath();ctx.setLineDash([]);let connected=false,previous=null,dashed=false;const drawKeys=lineKeys[si];drawKeys.forEach((key,j)=>{const i=keyPositions.get(key),r=map.get(key);if(!r){connected=false;previous=null;return;}if(r.gapBefore)connected=false;const nextDash=Boolean(r.provisional||previous?.r.provisional);if(connected&&nextDash!==dashed){ctx.stroke();ctx.setLineDash(nextDash?[5,4]:[]);ctx.beginPath();ctx.moveTo(sx(previous.i),y(previous.r.value));dashed=nextDash;}if(connected)ctx.lineTo(sx(i),y(r.value));else ctx.moveTo(sx(i),y(r.value));connected=true;previous={r,i};});ctx.stroke();ctx.setLineDash([]);drawKeys.forEach((key,j)=>{const i=keyPositions.get(key),r=map.get(key);if(!r)return;const before=j>0&&map.has(drawKeys[j-1])&&!r.gapBefore,next=map.get(drawKeys[j+1]),after=next&&!next.gapBefore;if(!before&&!after){ctx.fillStyle=themeInk(s.color);ctx.beginPath();ctx.arc(sx(i),y(r.value),2.8,0,Math.PI*2);ctx.fill();}});}
  if(which==='price'&&hasMA(s)){ctx.strokeStyle=themeInk(s.id==='one'?'#ffffff':s.color);ctx.lineWidth=s.id==='one'?.7:1.2;ctx.setLineDash(s.id==='one'?[]:[5,3]);ctx.beginPath();let on=false;keys.forEach((key,i)=>{const r=map.get(key);if(r?.ma==null){on=false;return;}if(r.gapBefore)on=false;if(on)ctx.lineTo(sx(i),y(r.ma));else ctx.moveTo(sx(i),y(r.ma));on=true;});ctx.stroke();ctx.setLineDash([]);const maPoints=s.records.filter(r=>r.ma!=null);if(maPoints.length===1){const r=maPoints[0];ctx.fillStyle=themeInk(s.id==='one'?'#ffffff':s.color);ctx.beginPath();ctx.arc(sx(keys.indexOf(bucket(r.date))),y(r.ma),2.5,0,Math.PI*2);ctx.fill();}}
 });
 ctx.globalAlpha=1;
 if(drag?.which===which&&drag.button!==0){ctx.fillStyle=themeInk('#9dc3f033');ctx.strokeStyle=themeInk('#9dc3f0');const left=Math.min(drag.x,drag.x+drag.dx),w=Math.abs(drag.dx);ctx.fillRect(left,pad.top,w,ph);ctx.strokeRect(left,pad.top,w,ph);}
 ctx.restore();
 plotInfo[which]={keys,keyPositions,maps,series,x,y,valueAt,pad,width,height,timeLabels,valueLabels,lunchDivider,lunchDividers,dayDividers,plotDays,timeTicks,fixedDay:Boolean(domain?.fixedDay),endLabels:[]};
 if(which==='contribution'){const labels=series.filter(s=>s.records.length).map(s=>{const r=s.records.findLast(r=>visibleKeys.has(bucket(r.date)))||s.records.at(-1);return {s,r,real:y(r.value),ly:y(r.value)};}).sort((a,b)=>a.ly-b.ly),gap=Math.min(20,ph/Math.max(1,labels.length));for(let i=0;i<labels.length;i++)labels[i].ly=Math.max(pad.top+8,labels[i].ly,i?labels[i-1].ly+gap:0);for(let i=labels.length-1;i>=0;i--)labels[i].ly=Math.min(height-pad.bottom-6,labels[i].ly,i<labels.length-1?labels[i+1].ly-gap:Infinity);for(const a of labels){plotInfo[which].endLabels.push({id:a.s.id,key:bucket(a.r.date),left:width-pad.right+8,right:width,top:a.ly-gap/2,bottom:a.ly+gap/2});ctx.globalAlpha=emphasis&&emphasis!==a.s.id?.45:1;ctx.fillStyle=themeInk(a.s.color);const endX=sx(keys.indexOf(bucket(a.r.date)));if(endX>=pad.left&&endX<=width-pad.right){ctx.beginPath();ctx.arc(endX,a.real,2.4,0,Math.PI*2);ctx.fill();}ctx.font='11px sans-serif';ctx.textAlign='left';let name=a.s.shortName||a.s.label;if(name.length>(width<500?5:8))name=name.slice(0,width<500?5:8)+'…';if(bucket(a.r.date)!==keys.at(-1))name+='*';ctx.fillText(name,width-pad.right+18,a.ly+4);ctx.textAlign='right';ctx.fillText(panCommitPending?'待更新':metricValue(a.r.raw)+(a.r.provisional||a.r.temporary?'*':''),width-5,a.ly+4);}ctx.globalAlpha=1;}
 if(!drag){const backing=cached?.canvas||document.createElement('canvas');backing.width=canvas.width;backing.height=canvas.height;backing.getContext('2d').drawImage(canvas,0,0);paintCaches[which]={key:paintKey,charts,canvas:backing};}drawHover(ctx,plotInfo[which]);
}
// Repaint only the reserved label gutter over the cached plot. Positions stay
// anchored to endpoints; missing observations stay missing, never use a last value.
function drawContributionReadout(ctx,p){
 const emphasis=p.series.some(s=>s.id===hoverSeries)?hoverSeries:null;
 ctx.save();ctx.clearRect(p.width-p.pad.right+8,0,p.pad.right-8,p.height-p.pad.bottom);
 ctx.globalAlpha=1;ctx.fillStyle=themeInk('#a1afbe');ctx.font='10px sans-serif';ctx.textAlign='right';
 const stamp=hoverStamp(hoverKey);
 ctx.fillText(stamp,p.width-5,11);
 for(const label of p.endLabels){
  const n=p.series.findIndex(s=>s.id===label.id),s=p.series[n],r=p.maps[n].get(hoverKey),last=s.records.at(-1),yy=(label.top+label.bottom)/2+4;
  ctx.globalAlpha=emphasis&&emphasis!==s.id?.45:1;ctx.fillStyle=themeInk(s.color);ctx.font='11px sans-serif';ctx.textAlign='left';
  let name=s.shortName||s.label;if(name.length>(p.width<500?5:8))name=name.slice(0,p.width<500?5:8)+'…';if(bucket(last.date)!==p.keys.at(-1))name+='*';
  ctx.fillText(name,label.left+10,yy);ctx.textAlign='right';ctx.fillText(r?metricValue(r.raw)+(r.provisional||r.temporary?'*':''):'—',p.width-5,yy);
 }
 ctx.restore();
}
function hoverName(s){return s.shortName||ENT.get(s.key)?.name||s.label;}
function contributionHit(p,xx,yy){
 const label=p.endLabels?.find(a=>xx>=a.left&&xx<=a.right&&yy>=a.top&&yy<=a.bottom);if(label)return {id:label.id,key:label.key};
 if(xx<p.pad.left||xx>p.width-p.pad.right||yy<p.pad.top||yy>p.height-p.pad.bottom)return null;
 let hit=null,best=8;
 const distance=(ax,ay,bx,by)=>{const dx=bx-ax,dy=by-ay,t=dx||dy?Math.max(0,Math.min(1,((xx-ax)*dx+(yy-ay)*dy)/(dx*dx+dy*dy))):0;return Math.hypot(xx-ax-t*dx,yy-ay-t*dy);};
 const first=Math.max(0,nearestPlotIndex(p,xx-9)-1),last=Math.min(p.keys.length-1,nearestPlotIndex(p,xx+9)+1);
 p.series.forEach((s,n)=>{let previous=null;for(let i=first;i<=last;i++){const key=p.keys[i];const r=p.maps[n].get(key);if(!r){previous=null;continue;}const point={x:p.x(i),y:p.y(r.value)},d=previous&&!r.gapBefore?distance(previous.x,previous.y,point.x,point.y):distance(point.x,point.y,point.x,point.y);if(d<best){best=d;hit={id:s.id};}previous=point;}});return hit;
}
function drawAll(){renderMarketSummary();syncSubstitutionNotice();drawPlot('price');if(!$('contribution-pane').hidden)drawPlot('contribution');}
let navCache=null,navPeriod='';
function navWindow(which='price'){
 const iso=x=>x.length===8?x.slice(0,4)+'-'+x.slice(4,6)+'-'+x.slice(6):x,ranges=[];
 if(which==='contribution'||S.one)ranges.push([META.model.start,META.maxDate]);
 if(which==='price'){if(originalVisible()&&META.original)ranges.push([iso(META.original.first),iso(META.original.last)]);for(const o of overlays){const q=ENT.get(o.key)?.quote;if(o.mode==='quote'&&q)ranges.push([iso(q.first),iso(q.last)]);}}
 const first=ranges.length?ranges.map(x=>x[0]).sort()[0]:META.model.start,last=ranges.length?ranges.map(x=>x[1]).sort().at(-1):META.maxDate,cacheKey=S.period+'|'+first+'|'+last;
 if(navPeriod!==cacheKey||!navCache){const groups=new Map();for(const date of META.navigationDates||META.dates){if(date<first||date>last)continue;const key=bucket(date);if(!groups.has(key))groups.set(key,{key,first:date,last:date});else groups.get(key).last=date;}navCache=[...groups.values()];navPeriod=cacheKey;}
 const start=navCache.findIndex(b=>b.last>=S.start),end=navCache.findLastIndex(b=>b.first<=S.end);return {bars:navCache,start,end,count:end-start+1};
}
function setNavRange(nav,start,count,immediate=true,preview=false){count=Math.max(1,Math.min(nav.bars.length,count));start=Math.max(0,Math.min(nav.bars.length-count,start));S.start=nav.bars[start].first;S.end=nav.bars[start+count-1].last;if(preview)setHistoryDateLabel();else controls();page=memberPage=0;if(immediate)update();}
for(const which of ['price','contribution']){
 const canvas=$(which+'-chart'),tip=$(which+'-tip');let plotPick=null;
 const localX=e=>e.clientX-canvas.getBoundingClientRect().left;
 function clearPointer(){
  canvas.style.cursor='';tip.hidden=true;plotInfo.pointer=null;
  if(hoverKey||hoverSeries){hoverKey=hoverSeries=null;requestDraw();}
 }
 const indexAt=(e,p=plotInfo[which])=>nearestPlotIndex(p,localX(e));
 canvas.addEventListener('pointermove',e=>{
  if(plotPick&&Math.hypot(e.clientX-plotPick.x,e.clientY-plotPick.y)>=5)plotPick=null;
  if(drag?.which===which){tip.hidden=true;if(drag.button===0)movePan(drag,localX(e)-drag.x);else{drag.dx=localX(e)-drag.x;drawPanFrame();}return;}
  if(panCommitPending||chartLoading){clearPointer();return;}
  const p=plotInfo[which],rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
  const i=nearestPlotIndex(p,x);
  if(i==null){clearPointer();return;}
  const hit=which==='contribution'?contributionHit(p,x,y):null;
  if(!hit&&(x<p.pad.left||x>p.width-p.pad.right||y<p.pad.top||y>p.height-p.pad.bottom)){clearPointer();return;}
  canvas.style.cursor=hit?'pointer':'';
  hoverSeries=hit?.id||null;hoverKey=hit?.key||p.keys[i];
  plotInfo.pointer={which,x,y:hit?.key?null:y};
  requestDraw();
 });
 canvas.addEventListener('pointerleave',clearPointer);
 canvas.addEventListener('pointercancel',clearPointer);
 window.addEventListener('blur',clearPointer);
 canvas.addEventListener('pointerdown',e=>{canvas.style.cursor='';plotPick=null;const p=plotInfo[which];if(which==='contribution'&&e.button===0&&p&&!drag&&!panCommitPending){const hit=contributionHit(p,localX(e),e.clientY-canvas.getBoundingClientRect().top),series=p.series.find(s=>s.id===hit?.id);if(series?.key)plotPick={key:series.key,pointerId:e.pointerId,x:e.clientX,y:e.clientY,generation:LIVE_GENERATION};if(EVOLUTION.kind==='intraday'||localX(e)>p.width-p.pad.right){if(plotPick){e.preventDefault();canvas.setPointerCapture(e.pointerId);tip.hidden=true;}return;}}if(EVOLUTION.kind==='intraday'&&e.button===2&&p&&!drag&&!panCommitPending){const xx=localX(e),yy=e.clientY-canvas.getBoundingClientRect().top;if(xx<p.pad.left||xx>p.width-p.pad.right||yy<p.pad.top||yy>p.height-p.pad.bottom)return;e.preventDefault();canvas.setPointerCapture(e.pointerId);hoverKey=hoverSeries=null;drag={which,minute:true,pointerId:e.pointerId,button:2,x:xx,dx:0,index:indexAt(e),plot:p,cancel,originalMinuteViewport:minuteViewport?.slice()||null};canvas.classList.add('selecting');tip.hidden=true;return;}if(EVOLUTION.kind==='intraday'||drag||![0,1,2].includes(e.button)||!p)return;hoverKey=hoverSeries=null;e.preventDefault();clearTimeout(wheelTimer);wheelTimer=null;const nav=navWindow(which);if(nav.count<1||nav.start<0)return;canvas.setPointerCapture(e.pointerId);++seq;++plotSeq;drag={which,pointerId:e.pointerId,button:e.button,x:localX(e),dx:0,index:indexAt(e),nav,plot:plotInfo[which],pitch:(plotInfo[which].width-plotInfo[which].pad.left-plotInfo[which].pad.right)/plotInfo[which].keys.length,originalRange:{start:S.start,end:S.end},originalCharts:charts,originalData:{DATA,BOARD_DATA,STOCK_DATA},wasPending:panCommitPending||chartLoading,context:liveQuery(),cancel,floatStart:nav.start,targetStart:nav.start,renderedStart:nav.start,lastRequest:0};canvas.classList.add(e.button===0?'panning':'selecting');tip.hidden=true;});
 const cancel=()=>{plotPick=null;if(!drag||drag.which!==which)return;const d=drag;if(d.minute){minuteViewport=d.originalMinuteViewport;drag=null;if(canvas.hasPointerCapture(d.pointerId))canvas.releasePointerCapture(d.pointerId);canvas.classList.remove('selecting');drawAll();return;}clearTimeout(d.timer);++plotSeq;plotSig='';Object.assign(S,d.originalRange);charts=d.originalCharts;DATA=d.originalData.DATA;BOARD_DATA=d.originalData.BOARD_DATA;STOCK_DATA=d.originalData.STOCK_DATA;drag=null;panCommitPending=d.wasPending;if(canvas.hasPointerCapture(d.pointerId))canvas.releasePointerCapture(d.pointerId);canvas.classList.remove('panning','selecting');controls();render();$('export-rank').disabled=!DATA?.period;$('export-members').disabled=!DATA?.period;drawAll();setStatus('已取消拖动');if(d.wasPending)update();};
 canvas.addEventListener('pointercancel',cancel);canvas.addEventListener('lostpointercapture',cancel);window.addEventListener('blur',cancel);
 canvas.addEventListener('pointerup',e=>{
  const picked=plotPick&&plotPick.pointerId===e.pointerId&&plotPick.generation===LIVE_GENERATION&&Math.hypot(e.clientX-plotPick.x,e.clientY-plotPick.y)<5?plotPick.key:null;plotPick=null;
  if(!drag||drag.which!==which){if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(picked)toggleFromPlot(picked);return;}e.preventDefault();const d=drag,p=drag.plot,end=indexAt(e,p);if(d.minute){if(Math.abs(d.dx)>=5&&end!=null&&end!==d.index)minuteViewport=[p.keys[Math.min(d.index,end)],p.keys[Math.max(d.index,end)]];drag=null;canvas.classList.remove('selecting');if(canvas.hasPointerCapture(d.pointerId))canvas.releasePointerCapture(d.pointerId);drawAll();return;}if(d.button===0){movePan(d,localX(e)-d.x);drawAll();}if(panRAF){cancelAnimationFrame(panRAF);panRAF=0;}clearTimeout(d.timer);drag=null;++plotSeq;plotSig='';canvas.classList.remove('panning','selecting');if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(d.button!==0)drawAll();
  $('export-members').disabled=!DATA?.period;
  if(Math.abs(d.dx)<5&&!d.moved){$('export-rank').disabled=!DATA?.period;drawAll();if(picked)toggleFromPlot(picked);if(d.wasPending)update();return;}
  if(d.button===0){panCommitPending=true;page=memberPage=0;controls();update();}
  else if(end!=null&&end!==d.index){const low=p.keys[Math.min(d.index,end)],high=p.keys[Math.max(d.index,end)];S.start=low.length===7?low+'-01':low;S.start=S.start<META.minDate?META.minDate:S.start;const ds=p.maps.flatMap(m=>[...m.values()].filter(r=>bucket(r.date)===high).map(r=>r.date));S.end=ds.sort().at(-1)||high;S.timePreset='';controls();page=memberPage=0;update();}
 });
 canvas.addEventListener('contextmenu',e=>e.preventDefault());
 canvas.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault();});
 canvas.addEventListener('wheel',e=>{const p=plotInfo[which];if(!p||drag||!e.deltaY)return;hoverKey=hoverSeries=null;e.preventDefault();tip.hidden=true;
  if(EVOLUTION.kind==='intraday'){const all=[...new Set([...charts.price,...charts.contribution].flatMap(s=>s.records.map(r=>r.date)))].sort(),end=all.indexOf(p.keys.at(-1)),count=Math.max(Math.min(8,end+1),Math.min(end+1,e.deltaY<0?Math.floor(p.keys.length*.8):Math.ceil(p.keys.length*1.25)));minuteViewport=(EVOLUTION.window_days||1)===1&&end===all.length-1&&count===all.length?null:[all[end-count+1],all[end]];requestDraw();return;}
  const nav=navWindow(which),at=indexAt(e,p)??Math.floor(nav.count/2),fraction=nav.count>1?at/(nav.count-1):.5,count=Math.max(1,Math.min(nav.bars.length,e.deltaY<0?Math.floor(nav.count*.8):Math.ceil(nav.count*1.25))),start=Math.round(nav.start+at-fraction*(count-1));beginDailyPreview();setNavRange(nav,start,count,false,true);requestDraw();setStatus('视窗预览：'+S.start+' — '+S.end+' · 停止操作后更新统计');clearTimeout(wheelTimer);wheelTimer=setTimeout(()=>{wheelTimer=null;controls();update();},350);},{passive:false});
}
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{drawAll();ensureRankings();},80);});
document.addEventListener('click',e=>{
 if(!e.target.closest('.cutoff-control')){$('intraday-date-options').hidden=true;$('intraday-cutoff').setAttribute('aria-expanded','false');}
 const archiveDay=e.target.closest('[data-intraday-day]');if(archiveDay){$('intraday-date-options').hidden=true;$('intraday-cutoff').setAttribute('aria-expanded','false');const day=archiveDay.dataset.intradayDay;switchPeriod('archive-'+day,()=>setIntradayDay(day));return;}
 const overlayMode=e.target.closest('[data-overlay-metric]');if(overlayMode){const next=overlayMode.dataset.overlayMetric;if(next!==S.majorMetric){S.majorMetric=next;syncViewControls();updateMajorComparisons();}return;}
 const rankMode=e.target.closest('[data-rank-metric]');if(rankMode){changeRankingMode(rankMode.dataset.rankMetric);return;}
 const indexToggle=e.target.closest('[data-index-toggle]');if(indexToggle){const code=indexToggle.dataset.indexToggle;if(!INDEX_LABELS[code])return;S.majorIndices=S.majorIndices.includes(code)?S.majorIndices.filter(c=>c!==code):[...S.majorIndices,code];syncViewControls();renderIndexToggles(charts.price);updateMajorComparisons();return;}
 if(e.target.closest('[data-index-mean]')){S.intradayMean=!S.intradayMean;drawAll();return;}
 if(e.target.closest('[data-index-trend]')){if(INTRADAY_VIEW)return;S.ma10=!S.ma10;hiddenMA.delete('one');syncViewControls();drawAll();return;}
 const closeMA=e.target.closest('[data-close-ma]');if(closeMA){hiddenMA.add(closeMA.dataset.closeMa);drawAll();return;}
 const close=e.target.closest('[data-close-series]');if(close){const id=close.dataset.closeSeries;if(id==='one')return;else if(id.startsWith('major-index-')){S.majorIndices=S.majorIndices.filter(code=>code!==id.slice(12));syncViewControls();}else if(id==='original'){S.original=false;}else if(id.startsWith('auto-'))hiddenAuto.add(id.slice(5));else{const removed=overlays.find(o=>'overlay-'+o.uid===id);if(removed?.mode==='contribution')hiddenAuto.add(removed.key);overlays=overlays.filter(o=>'overlay-'+o.uid!==id);overlayControls();}hiddenMA.delete(id);loadCharts();return;}
 const plotEntity=e.target.closest('[data-plot-entity]');if(plotEntity){plotEntity.closest('details')?.removeAttribute('open');toggleFromPlot(plotEntity.dataset.plotEntity);return;}
 const direction=e.target.closest('[data-direction]');if(direction){S.evolutionDirection=direction.dataset.direction;hiddenAuto.clear();document.querySelectorAll('[data-direction]').forEach(b=>{const active=b.dataset.direction===S.evolutionDirection;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});loadCharts();return;}
 if(e.target.closest('[data-export-check],[data-export-check-all]'))return;
 const row=e.target.closest('[data-row-key]');if(row){toggleResearchRow(row.dataset.rowKey);$('hits').hidden=true;return;}
 const ent=e.target.closest('[data-entity]');if(ent){navigate(ent.dataset.entity,ent.dataset.via||null);$('hits').hidden=true;return;}
 const tax=e.target.closest('[data-tax]');if(tax){tax.closest('details')?.removeAttribute('open');changeBoardCategory(tax.dataset.tax);return;}
 const q=e.target.closest('[data-quick]');if(q){const value=q.dataset.quick;switchPeriod('history-'+value,()=>quick(value));return;}
 const add=e.target.closest('[data-add]');if(add){addOverlay(add.dataset.add,add.dataset.key);return;}
 const remove=e.target.closest('[data-remove]');if(remove){hiddenMA.delete('overlay-'+overlays[+remove.dataset.remove].uid);overlays.splice(+remove.dataset.remove,1);overlayControls();loadCharts();return;}
 if(e.target.closest('[data-expand-rel]')){fullRelations=true;render();return;}
 if(!e.target.closest('.search'))$('hits').hidden=true;
});
$('overlay-list').addEventListener('change',e=>{const d=e.target.dataset,o=overlays[+d.overlay];if(!o||d.field!=='mode'||!['quote','contribution'].includes(e.target.value))return;o.mode=e.target.value;if(o.mode==='quote'&&!ENT.get(o.key).quote){o.mode='contribution';setStatus('该板块没有可用行情，保留贡献曲线');}overlayControls();loadCharts();});

let calendarMonth='';
function calendarBounds(){const h=HISTORY_META||META;return [h.model.start,h.maxDate];}
function closeCutoffCalendar(focus=false){$('cutoff-calendar').hidden=true;$('date-jump').setAttribute('aria-expanded','false');if(focus)$('date-jump').focus();}
function renderCutoffCalendar(){
 const [min,max]=calendarBounds(),[year,month]=calendarMonth.split('-').map(Number),first=new Date(Date.UTC(year,month-1,1)),last=new Date(Date.UTC(year,month,0)).getUTCDate(),offset=(first.getUTCDay()+6)%7;
 $('calendar-heading').textContent=year+'年'+month+'月';$('calendar-year').value=year;$('calendar-year').min=Number(min.slice(0,4));$('calendar-year').max=Number(max.slice(0,4));$('calendar-month').value=month;
 $('calendar-days').innerHTML=Array.from({length:offset},()=>'<span></span>').join('')+Array.from({length:last},(_,i)=>{const day=calendarMonth+'-'+String(i+1).padStart(2,'0'),selected=day===S.end;return `<button data-calendar-day="${day}" ${day<min||day>max?'disabled':''} class="${selected?'active':''}" ${selected?'aria-current="date"':''} aria-label="${day}">${i+1}</button>`;}).join('');
 document.querySelectorAll('[data-calendar-month]').forEach(b=>{const n=new Date(Date.UTC(year,month-1+Number(b.dataset.calendarMonth),1)).toISOString().slice(0,7);b.disabled=n<min.slice(0,7)||n>max.slice(0,7);});
}
$('date-jump').onclick=()=>{if(!$('cutoff-calendar').hidden){closeCutoffCalendar();return;}calendarMonth=S.end.slice(0,7);renderCutoffCalendar();$('cutoff-calendar').hidden=false;$('date-jump').setAttribute('aria-expanded','true');};
$('cutoff-calendar').onclick=e=>{const day=e.target.closest('[data-calendar-day]');if(day&&!day.disabled){const date=day.dataset.calendarDay;closeCutoffCalendar();switchPeriod('history-'+date,()=>quick('1',date));return;}const nav=e.target.closest('[data-calendar-month]');if(nav&&!nav.disabled){const [y,m]=calendarMonth.split('-').map(Number);calendarMonth=new Date(Date.UTC(y,m-1+Number(nav.dataset.calendarMonth),1)).toISOString().slice(0,7);renderCutoffCalendar();}};
$('calendar-locate').onclick=()=>{const y=Number($('calendar-year').value),m=Number($('calendar-month').value),[min,max]=calendarBounds();if(!Number.isInteger(y)||!Number.isInteger(m)||m<1||m>12)return;const month=y+'-'+String(m).padStart(2,'0');calendarMonth=month<min.slice(0,7)?min.slice(0,7):month>max.slice(0,7)?max.slice(0,7):month;renderCutoffCalendar();};
$('cutoff-calendar').onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();closeCutoffCalendar(true);}else if(e.key==='Enter'&&e.target.matches('input')){e.preventDefault();$('calendar-locate').click();}};
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.date-jump'))closeCutoffCalendar();});
function changeRankingMode(value){if(value===S.metric||!['net','active_pct'].includes(value))return;S.metric=value;const b=tableSort.b;b.abort?.abort();++b.ticket;b.loading=null;b.scope=null;b.values=null;b.field='';b.direction=0;page=memberPage=0;syncViewControls();update();}
document.addEventListener('keydown',e=>{if(e.key==='Escape'){$('intraday-date-options').hidden=true;$('intraday-cutoff').setAttribute('aria-expanded','false');}});
$('export-rank').onclick=()=>openExport('boards');$('export-members').onclick=()=>openExport('stocks');
$('all-stocks').onclick=()=>{S.board=S.via=null;researchNotice='';locateSelection=null;if(S.focus&&BOARD_DATA)refreshResearchSelection();else update();};
$('search').oninput=()=>{if(!ENT)return;const q=$('search').value.trim().toLowerCase();if(!q){$('hits').hidden=true;return;}const matches=[...ENT.values()].map(e=>({e,score:searchEntityScore(e,q)})).filter(x=>x.score>=0).sort((a,b)=>b.score-a.score).map(x=>x.e);$('hits').innerHTML=`<div class="muted">${matches.length}个匹配${matches.length>40?' · 输入更完整名称可缩小范围':''}</div>`+matches.slice(0,40).map(e=>`<button data-entity="${e.key}" title="${esc(e.name)}"><span class="name">${esc(e.name)}</span><span class="code">${esc(e.code)}</span><span class="tax-label">${TAX[e.tax]}</span></button>`).join('');$('hits').hidden=false;};
$('search').onkeydown=e=>{if(e.key==='Escape')$('hits').hidden=true;if(e.key==='Enter'&&!$('hits').hidden)$('hits').querySelector('button')?.click();if(e.key==='ArrowDown'&&!$('hits').hidden){e.preventDefault();$('hits').querySelector('button')?.focus();}};
let initializing=false,pendingStartupPeriod=null;
async function initializeWorkbench(){if(initializing)return;initializing=true;const started=readClock();try{setPaneState('price','loading');setPaneState('contribution','loading');META=await api('meta',{startup:'1',projection:'chart'});resetForGeneration(META.generation);ENT=displayEntities(META);S.end=META.maxDate;S.start=META.maxDate;controls();const originalEnd=(META.original?.last||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');$('dataset').textContent='One-AMV至'+META.maxDate+(originalEnd&&originalEnd!==META.maxDate?' · 原版至'+originalEnd:'');$('source-note').textContent='本机只读 · One-AMV固定优选 · 概念与风格采用成分快照回看';const liveReady=await initLive(META);if(liveReady===false){window.APP_READY=false;recordTiming('startup',started,'error');return;}if(!META.liveService){S.start=META.dates[Math.max(0,META.dates.length-20)];controls();await update();}window.WORKBENCH={getTimings:()=>workbenchTimings.map(item=>({...item})),state:S,getData:()=>DATA,getCharts:()=>charts,getOverlays:()=>overlays,getBoardData:()=>BOARD_DATA,getStockRows:()=>currentStockRows(),entities:ENT,update};window.APP_READY=true;recordTiming('startup',started,plotSig?'ok':'partial');
 if(pendingStartupPeriod){
  const {key,change}=pendingStartupPeriod;pendingStartupPeriod=null;void switchPeriod(key,change);
 }
 }catch(e){recordTiming('startup',started,'error');setPaneState('price','error','工作台暂未载入');setPaneState('contribution','error','工作台暂未载入');setStatus('无法载入工作台：'+e.message,true);}finally{stopStartupChart();initializing=false;}}
$('research-period-retry').onclick=retryPeriodTransition;
document.querySelectorAll('[data-research-retry]').forEach(button=>button.onclick=()=>{
 const pane=button.dataset.researchRetry;
 if(pane==='board')return ensureRankings(true);
 if(pane==='stock'&&!S.board)return refreshStockRanking(true);
 return refreshResearchSelection(true);
});
document.querySelectorAll('[data-chart-retry]').forEach(button=>button.onclick=()=>periodTransition?.accessDenied?location.reload():periodTransition?retryPeriodTransition():!window.APP_READY?initializeWorkbench():INTRADAY_VIEW&&!LIVE_VERSION?refreshLive(true):update());
initializeWorkbench();
prepareSiteNavigation();
