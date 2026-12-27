'use strict';
let snapshotSyncBusy=false,snapshotReadSuspended=false,snapshotSyncOwner=0,displayAsOf='';
function setDisplayAsOf(stamp){displayAsOf=stamp||'';const el=$('display-asof');el.textContent=displayAsOf?'页面截至 '+displayAsOf.slice(5,10)+' '+displayAsOf.slice(11,19):'';el.title='主图、板块、全A和详情使用同一已提交快照；后台每分钟采集，页面每2分钟同步';if(typeof renderDataStatus==='function'&&LIVE_STATUS)renderDataStatus(LIVE_STATUS);}
function snapshotSelection(){return JSON.stringify([baseParams(),S.board,S.stock,S.majorIndices,S.majorMetric,S.period,S.adjust,S.evolutionDirection,overlays,tableSort.b.field,tableSort.b.direction,tableSort.s.field,tableSort.s.direction,stockRankingKey()]);}
async function synchronizeSnapshot(beforeCommit=null,period=null){
 const id=++seq,p={...baseParams(),...liveQuery()},selection=snapshotSelection(),scope=currentInsightScope(),batch={deferComparisons:true,category:period?.category,keepPrice:period?.keepPrice,priceBuffer:period?.priceBuffer},sorts={};rankAbort?.abort();rankAbort=new AbortController();const signal=rankAbort.signal;pendingRanks=null;cancelInsightRead();snapshotSyncBusy=true;snapshotReadSuspended=true;snapshotSyncOwner=id;let committed=false;$('refresh-data').disabled=true;$('refresh-data').textContent='刷新中…';$('research').setAttribute('aria-busy','true');$('export-rank').disabled=$('export-members').disabled=true;setStatus('正在刷新…');
 const stale=()=>id!==seq||signal.aborted||period&&period!==periodTransition||snapshotSelection()!==selection||currentInsightScope()!==scope;
 const canCommitChart=()=>!stale()&&batch.commit&&(!batch.valid||batch.valid());
 const chartDate=()=>ARCHIVE_DATE?LIVE_STATUS?.market_asof_at:LIVE_MODE?(LIVE_STATUS?.market_asof_at||LIVE_STATUS?.summary?.asof_at||LIVE_STATUS?.summary?.source_time_max):S.end+'T15:00:00';
 try{
  const chartRead=loadCharts(null,batch);chartRead.catch(()=>{});if(period?.category)period.keepPrice=batch.keptPrice;
  if(period){
   // The chart owns the transition. The lower panes then commit independently.
   await chartRead;if(!canCommitChart())return false;
   batch.commit();period.chartReady=true;setDisplayAsOf(chartDate());freezeViewRead(false);
   if(period.heldStock&&period.stockScope!==stockListScope(stockRankingParams(p)))STOCK_DATA=null;
   commitInsightView(scope,{});if(rowInsights.get(S.focus)?.failed)rowInsights.delete(S.focus);
   snapshotReadSuspended=false;committed=true;
   setResearchPaneStatus('board','idle');setResearchPaneStatus('stock','idle');setResearchPaneStatus('detail',S.focus?'loading':'idle');
   pendingRanks=newResearchTask(p,signal,{ready:true,defaultFocus:!period.category});
   setStatus('');return true;
  }
  const stockNeeded=rankVisible('members')&&!S.board,stockParams=stockRankingParams(p);
  // A focused /state bypasses the generic board publication. Read the generic
  // board with the core chart, and stage optional panes under the same version.
  const boardRead=api('state',{...p,focus:'',via:''},{signal});
  function stage(params){
   const controller=new AbortController();
   signal.addEventListener('abort',()=>controller.abort(),{once:true});
   const read={controller,promise:api('state',params,{signal:controller.signal}),via:params.via};
   read.promise.then(value=>{read.data=value;},error=>{
    if(error.accessDenied&&!stale())researchReadFailed('detail',error);
   });
   return read;
  }
  const boardKey=S.board||(S.focus?.startsWith('b:')?S.focus:''),details=new Map();
  if(boardKey)details.set(boardKey,stage({...p,focus:boardKey,via:'',detail_only:'1'}));
  if(S.stock)details.set(S.stock,stage({...p,tax:'stocks',focus:S.stock,via:S.board||'',detail_only:'1'}));
  const stockRead=stockNeeded?stage(stockParams):null;
  const board=await boardRead;if(stale())return false;
  await Promise.all(['b','s'].map(async kind=>{const s=tableSort[kind];if(kind==='s'&&(!stockNeeded&&!S.board||stockParams.leaders==='1'&&!S.board)||!s.direction||s.field==='net'||kind==='b'&&s.field==='amv_pct'&&S.metric==='active_pct')return;const sortContext=sortScope(kind);s.abort?.abort();++s.ticket;s.loading=null;const r=await api('rank-sort',{...p,tax:kind==='s'?'stocks':p.tax,kind,board:kind==='s'?S.board||'':'',field:s.field},{signal});sorts[kind]={scope:sortContext,values:new Map(r.values)};}));if(stale())return false;
  await chartRead;if(!canCommitChart())return false;
  if(beforeCommit)await beforeCommit();
  if(stale()||batch.valid&&!batch.valid())return false;
  const activeKey=document.activeElement?.closest('[data-row-key]')?.dataset.rowKey;
  const boardDetail=details.get(boardKey)?.data?.detail,stockList=stockRead?.data||null,stockDetail=details.get(S.stock)?.data;
  BOARD_DATA=boardDetail?{...board,detail:boardDetail}:board;
  STOCK_DATA=stockDetail?{...stockList,...stockDetail}:stockList;
  if(stockList&&stockDetail)stockListBindings.set(STOCK_DATA,stockListScope(stockParams));
  DATA={...BOARD_DATA,detail:S.focus?.startsWith('s:')?STOCK_DATA?.detail:BOARD_DATA.detail};
  for(const [kind,sort] of Object.entries(sorts))Object.assign(tableSort[kind],sort);
  // Supplementary facts load against the committed scope, including failed facts retried on refresh.
  commitInsightView(scope,{});if(rowInsights.get(S.focus)?.failed)rowInsights.delete(S.focus);
  batch.commit();snapshotReadSuspended=false;committed=true;
  // Hand off unfinished or failed reads, including their cancellation handles.
  // Never refetch a failed optional pane just because the core committed.
  pendingRanks=newResearchTask(p,signal,{ready:true});
  selectionRead?.controller.abort();selectionRead=null;
  pendingRanks.details=details;
  if(stockRead&&!stockList){
   stockRankingRead?.controller.abort();
   stockRankingRead={...stockRead,task:pendingRanks,scope:stockListScope(stockParams)};
  }
  setResearchPaneStatus('board','ready');
  setResearchPaneStatus('stock',stockList||S.board&&boardDetail?'ready':stockRead||S.board?'loading':'idle');
  setResearchPaneStatus('detail',S.focus&&!DATA.detail?'loading':'ready');
  renderResearch();if(activeKey)document.querySelector(`#research [data-row-key="${activeKey}"]`)?.focus({preventScroll:true});setDisplayAsOf(chartDate());setStatus('');return true;
 }catch(error){if(!stale()&&error.name!=='AbortError'){rankAbort.abort();if(!period?.chartReady)batch.cancel?.();if(error.accessDenied&&!period){error.name='DisplayAccessDenied';researchReadFailed('board',error);throw error;}setStatus(period?'图表暂未更新':'刷新失败，保留原数据',true);$('status').title='刷新未完成：'+error.message;throw error;}return false;}
 finally{if(!committed&&!period?.chartReady)batch.cancel?.();if(snapshotSyncOwner===id){if(!committed&&stale()&&$('status').textContent==='正在刷新…')setStatus('');snapshotSyncBusy=false;$('refresh-data').disabled=false;$('refresh-data').textContent='手动执行刷新';$('research').setAttribute('aria-busy','false');if(id===seq&&committed){$('export-rank').disabled=$('export-members').disabled=!DATA?.period;scheduleInsightRead();ensureRankings();}}}
}
