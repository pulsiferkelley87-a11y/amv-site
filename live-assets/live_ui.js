/* Local-only polling; the browser never contacts a market-data provider. */
'use strict';
let INTRADAY_VIEW=false,LIVE_MODE=false,LIVE_VERSION='',LIVE_STATUS=null,livePolling=false,liveForceQueued=false,liveExclusionSignature='',LIVE_GENERATION='';
let HISTORY_META=null,historySelection=null,pendingHistorySelection=null,viewEpoch=0,ARCHIVE_DATE='',ACTIVE_INTRADAY_DAY='',WINDOW_DAYS=1,FOLLOW_LATEST_ARCHIVE=false,livePollTimer=null,livePollStartTimer=null;
let refreshCalendar=null,refreshClockOffset=0,livePollingStarted=false,livePollScheduleKey='',livePollScheduleEpoch=0;
const liveReadWaiters=[];
function refreshNow(){return Date.now()+refreshClockOffset;}
function acceptRefreshCalendar(d){const calendar=d?.refresh_calendar,time=Date.parse(calendar?.server_time||'');if(!calendar||!Number.isFinite(time))return;refreshCalendar=calendar;refreshClockOffset=time-Date.now();}
function originalVisible(){return S.original&&!INTRADAY_VIEW;}
function newerArchivedDay(meta,activeDay){const latest=(meta.intradayDates||[]).at(-1);return latest&&(!activeDay||latest>activeDay)?latest:'';}
function intradayCalendar(meta,end){return [...new Set([...(HISTORY_META||meta).dates.filter(d=>d<=end),end])].sort();}
function intradayWindowAvailable(count){
 const available=new Set(META.intradayDates||[]),end=newerArchivedDay(META,ACTIVE_INTRADAY_DAY)||ACTIVE_INTRADAY_DAY||LIVE_STATUS?.session_date||META.maxDate;
 const calendar=intradayCalendar(META,end),needed=calendar.slice(-count);
 return needed.length===count&&needed.every(d=>available.has(d));
}
function syncViewControls(){
 const targetTax=typeof periodTransition!=='undefined'&&periodTransition?.loading&&periodTransition.queuedTax||S.tax;
 document.querySelectorAll('[data-tax]').forEach(b=>{const active=b.dataset.tax===targetTax;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 $('date-jump').hidden=false;$('intraday-navigation').hidden=!INTRADAY_VIEW||WINDOW_DAYS!==1;$('intraday-date-divider').hidden=!INTRADAY_VIEW||WINDOW_DAYS!==1;
 const selected=ARCHIVE_DATE||ACTIVE_INTRADAY_DAY||LIVE_STATUS?.session_date||S.end||'',days=META.intradayDates||[];
 const current=days.indexOf(selected);$('intraday-prev').disabled=WINDOW_DAYS!==1||current<=0;$('intraday-next').disabled=WINDOW_DAYS!==1||current<0||current>=days.length-1;
 $('intraday-cutoff').textContent=selected+(WINDOW_DAYS>1?' · 最新'+WINDOW_DAYS+'日':'');$('intraday-cutoff').setAttribute('data-short-date',selected.slice(5));$('intraday-cutoff').setAttribute('aria-label','选择已保存的分时日期 '+selected);$('intraday-cutoff').disabled=WINDOW_DAYS>1||!days.length;$('intraday-cutoff').title=WINDOW_DAYS>1?'当前仅支持最新连续多日分时，不能指定更早截止':'选择已保存的分时日期';
 $('intraday-date-options').innerHTML=days.map(d=>`<button data-intraday-day="${d}" class="${selected===d?'active':''}" aria-pressed="${selected===d}">${d}</button>`).join('');if(!INTRADAY_VIEW||WINDOW_DAYS>1){$('intraday-date-options').hidden=true;$('intraday-cutoff').setAttribute('aria-expanded','false');}
 $('view-three').disabled=!intradayWindowAvailable(3);$('view-five').disabled=!intradayWindowAvailable(5);
 for(const id of ['view-three','view-five'])$(id).title=$(id).disabled?'最近连续交易日分时存档尚未齐全':'';
 for(const [id,active] of [['view-live',INTRADAY_VIEW&&WINDOW_DAYS===1],['view-three',INTRADAY_VIEW&&WINDOW_DAYS===3],['view-five',INTRADAY_VIEW&&WINDOW_DAYS===5]]){$(id).classList.toggle('active',active);$(id).setAttribute('aria-pressed',String(active));}
 document.querySelectorAll('[data-quick]').forEach(b=>{const active=!INTRADAY_VIEW&&S.timePreset===b.dataset.quick;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 for(const [selector,field,state] of [['[data-overlay-metric]','overlayMetric',S.majorMetric],['[data-rank-metric]','rankMetric',S.metric]])document.querySelectorAll(selector).forEach(b=>{const active=b.dataset[field]===state;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
}
function clearViewData(message='',switching=false){
 const keepChart=switching&&typeof periodTransition!=='undefined'&&periodTransition?.previous&&!periodTransition.accessDenied;
 clearTimeout(wheelTimer);wheelTimer=null;chartAbort?.abort();rankAbort?.abort();chartLoading=false;panCommitPending=false;clearDailyBuffer();
 ++seq;++plotSeq;plotSig='';DATA=BOARD_DATA=STOCK_DATA=null;if(!keepChart)charts={price:[],contribution:[]};hoverKey=hoverSeries=null;clearResearch();$('market-summary').innerHTML='';$('price-tip').hidden=$('contribution-tip').hidden=true;$('export-rank').disabled=$('export-members').disabled=true;setPaneState('price','loading');setPaneState('contribution','loading');drawAll();setStatus(message);
}
function freezeViewRead(frozen){
 const transition=typeof periodTransition==='undefined'?null:periodTransition,switching=Boolean(transition?.loading);
 $('price-pane').inert=frozen;
 $('contribution-pane').inert=frozen&&!switching;
 for(const id of ['contribution-chart','evolution-direction','metric','manual-contribution-lines'])$(id).inert=frozen&&switching;
 $('research').inert=frozen&&!transition?.loading;
}
async function setIntradayWindow(count){
 if(![1,3,5].includes(count)||count>1&&!intradayWindowAvailable(count))return;
 const completed=newerArchivedDay(META,ACTIVE_INTRADAY_DAY);
 const alreadyReadingOrDrawn=INTRADAY_VIEW&&WINDOW_DAYS===count&&(chartLoading||Boolean(plotSig));
 if(completed){
  if(alreadyReadingOrDrawn&&ARCHIVE_DATE===completed)return;
  if(!INTRADAY_VIEW)historySelection={start:S.start,end:S.end,period:S.period};
  INTRADAY_VIEW=true;pendingHistorySelection=null;await setIntradayDay(completed,{windowDays:count,follow:true});return;
 }
 if(alreadyReadingOrDrawn&&!ARCHIVE_DATE)return;
 FOLLOW_LATEST_ARCHIVE=false;freezeViewRead(false);
 if(typeof drag!=='undefined'&&drag?.cancel)drag.cancel();
 if(!INTRADAY_VIEW)historySelection={start:S.start,end:S.end,period:S.period};
 const compatible=INTRADAY_VIEW&&!ARCHIVE_DATE&&LIVE_VERSION&&LIVE_GENERATION===LIVE_STATUS?.live_generation&&LIVE_VERSION===LIVE_STATUS?.version;
 pendingHistorySelection=null;ARCHIVE_DATE='';WINDOW_DAYS=count;INTRADAY_VIEW=true;++viewEpoch;S.period='D';syncViewControls();
 if(compatible){S.end=LIVE_STATUS.session_date||META.maxDate;S.start=(META.intradayDates||[S.end]).filter(day=>day<=S.end).at(-count);minuteViewport=null;controls();await update();}
 else{clearViewData('读取分时区间…',true);await refreshLive(true);}
}
async function setViewMode(live){
 freezeViewRead(false);
 if(live)return setIntradayWindow(1);
 if(!INTRADAY_VIEW)return;
 if(typeof drag!=='undefined'&&drag?.cancel)drag.cancel();
 if(!INTRADAY_VIEW)historySelection={start:S.start,end:S.end,period:S.period};
 pendingHistorySelection=live?null:historySelection;ARCHIVE_DATE='';FOLLOW_LATEST_ARCHIVE=false;WINDOW_DAYS=1;INTRADAY_VIEW=live;++viewEpoch;if(live)S.period='D';syncViewControls();clearViewData(live?'读取日内存档…':'读取历史区间…',true);await refreshLive(true);
}
async function stepIntradayDay(step){if(!INTRADAY_VIEW||WINDOW_DAYS!==1)return;const days=META.intradayDates||[],i=days.indexOf(ARCHIVE_DATE||ACTIVE_INTRADAY_DAY||LIVE_STATUS?.session_date),next=i+step;if(i>=0&&next>=0&&next<days.length)await switchPeriod('archive-'+days[next],()=>setIntradayDay(days[next]));}
async function setIntradayDay(day,{days=META.intradayDates||[],windowDays=1,follow=false}={}){
 if(!INTRADAY_VIEW)return;if(!days.includes(day)){setStatus('该日没有已保存分时，不能补造',true);return;}
 if(![1,3,5].includes(windowDays)||windowDays>1&&(day!==days.at(-1)||intradayCalendar(META,day).slice(-windowDays).some(d=>!days.includes(d)))){setStatus('连续分时日期不足',true);return;}
 if(typeof drag!=='undefined'&&drag?.cancel)drag.cancel();clearTimeout(wheelTimer);wheelTimer=null;panCommitPending=false;
 const epoch=++viewEpoch,previousArchive=ARCHIVE_DATE,previousFollow=FOLLOW_LATEST_ARCHIVE,previousWindow=WINDOW_DAYS,previousMeta=META;let targetApplied=false;WINDOW_DAYS=windowDays;freezeViewRead(true);cancelResponseReads();++seq;++plotSeq;chartLoading=true;setStatus('正在核验分时版本…');
 try{
  // Keep the active session's original route: an earlier service day alone
  // does not prove that its independent archive has been completed.
  if(day===ACTIVE_INTRADAY_DAY){
   ARCHIVE_DATE='';FOLLOW_LATEST_ARCHIVE=false;await refreshLive(true);
   if(epoch===viewEpoch&&META===previousMeta){ARCHIVE_DATE=previousArchive;controls();}
   return;
  }
  const {response:r,data:meta}=await fetchMetadata({view:'intraday',date:day,...(windowDays>1?{cache_window:'1'}:{})},AbortSignal.timeout(15000));
  if(epoch!==viewEpoch||!INTRADAY_VIEW)return;
  if(!r.ok){if([401,403].includes(r.status))clearViewData('登录或访问资格已变化');throw Error(meta.error||'存档读取失败');}
  // A quote-only refresh of the same archive must keep the current selection
  // and leave the previous snapshot visible until its replacement is ready.
  if(day===previousArchive&&windowDays===previousWindow&&follow===previousFollow&&
     meta.generation===LIVE_GENERATION&&meta.liveVersion===LIVE_VERSION&&
     meta.intradayArchiveGeneration===previousMeta.intradayArchiveGeneration&&DATA){
   const prior=LIVE_STATUS;let committed=false;
   try{
    renderLiveStatus(meta.liveService);
    committed=await synchronizeSnapshot();
    if(committed&&epoch===viewEpoch)applyMeta(meta);
   }finally{
    if(!committed&&epoch===viewEpoch){
     renderLiveStatus(prior);snapshotReadSuspended=false;scheduleInsightRead();
    }
   }
   return;
  }
  // Keep the correctly labelled previous view while authorisation is pending.
  // Only discard ordinal selections after the target metadata is confirmed.
  targetApplied=true;ARCHIVE_DATE=day;FOLLOW_LATEST_ARCHIVE=follow;clearViewData('读取分时存档…',true);setDisplayAsOf('');resetForGeneration(meta.generation);LIVE_VERSION=meta.liveVersion;LIVE_MODE=true;applyMeta(meta);S.period='D';S.end=day;S.start=intradayCalendar(meta,day).at(-windowDays);renderLiveStatus(meta.liveService);controls();await update();
  if(epoch===viewEpoch&&charts.price.some(s=>s.records.length))setDisplayAsOf(meta.liveService?.market_asof_at||meta.liveService?.summary?.asof_at||meta.liveService?.summary?.source_time_max||'');
 }catch(e){if(epoch===viewEpoch){if(!targetApplied){ARCHIVE_DATE=previousArchive;FOLLOW_LATEST_ARCHIVE=previousFollow;WINDOW_DAYS=previousWindow;}controls();setStatus(e.message,true);}}
 finally{if(epoch===viewEpoch){chartLoading=false;freezeViewRead(false);}}
}
function liveQuery(){const revision=LIVE_STATUS?.board_quote_revision,board=typeof revision==='string'?{board_quote_revision:revision}:{};if(INTRADAY_VIEW&&ARCHIVE_DATE)return {...board,view:'intraday',date:ARCHIVE_DATE,version:LIVE_VERSION,generation:LIVE_GENERATION,...(WINDOW_DAYS>1?{days:String(WINDOW_DAYS),archive_generation:META.intradayArchiveGeneration}:{})};return {...board,...(INTRADAY_VIEW&&WINDOW_DAYS>1?{days:String(WINDOW_DAYS),archive_generation:META.intradayArchiveGeneration}:{}),...(LIVE_MODE&&LIVE_VERSION?{view:'live',version:LIVE_VERSION}:{view:'history'}),...(LIVE_GENERATION?{generation:LIVE_GENERATION}:{})};}
function resetForGeneration(next){
 if(next===LIVE_GENERATION)return false;cancelResponseReads();
 if(typeof drag!=='undefined'&&drag)drag.cancel();if(panRAF){cancelAnimationFrame(panRAF);panRAF=0;}
 resetExportSelection();LIVE_GENERATION=next;++seq;++plotSeq;plotSig='';
 S.focus=S.via=S.board=S.stock=null;S.boardOpen=S.stockOpen=false;overlays=[];hiddenAuto.clear();hiddenMA.clear();branchColors.clear();
 DATA=BOARD_DATA=STOCK_DATA=null;ENT=new Map();charts={price:[],contribution:[]};navCache=null;navPeriod='';EVOLUTION={kind:'daily'};hoverKey=hoverSeries=null;panCommitPending=false;researchNotice='';locateSelection=null;
 clearResearch();overlayControls();liveExclusionSignature='';$('live-exclusions').innerHTML='';$('hits').innerHTML='';$('hits').hidden=true;$('search').value='';$('market-summary').innerHTML='';$('price-tip').hidden=$('contribution-tip').hidden=true;setPaneState('price','loading');setPaneState('contribution','loading');drawAll();
 $('export-rank').disabled=true;$('export-members').disabled=true;
 if(!next)setStatus('数据目录正在切换，请稍候…');
 return true;
}
const liveReasons={qualified_pool_below_99_percent:'有效池未达到99%发布门槛',stale_active_quote:'部分活跃报价过期',previous_close_or_corporate_action:'昨收不一致／疑似公司行为',corporate_action_capital_pending:'送转后的自由流通股本待确认',corporate_action_reference_pending:'除权参考价待核验',corporate_action_evidence_conflict:'权益变动资料待核对',no_confirmed_current_trade:'暂无可确认当日成交',unverified_ordinary_shares:'普通股本未验证',volume_amount_vwap_mismatch:'成交量额单位校验失败',missing_duplicate_or_unexpected_symbol:'报价缺失、重复或错码',quote_wrong_or_future_date:'报价日期异常',intraday_amount_or_time_regressed:'累计额或报价时间倒退',base_expired:'收盘基准已过期'};
function rolloverStatusDetail(r){
 if(r?.state==='NEEDS_USER_DECISION')return '更新暂时暂停，仍可查看已保存的数据。';
 if(r?.state!=='WAITING_SOURCE')return '';
 if(r.reason==='upstream_delay'){
  const due=r.sync_due_at?.slice(11,16);
  return '正在等待盘后数据同步。'+(due?`${due} 后会自动检查。`:'系统会继续自动检查。')+'仍可查看已保存的数据。';
 }
 return '新数据尚未就绪，仍可查看已保存的数据。';
}
function compactDataStatus(d,pageStamp='',intraday=true,liveMode=true,end=''){
 const source=('market_asof_at' in d)?d.market_asof_at:(d.summary?.model_asof_at||d.summary?.source_time_max||d.summary?.asof_at),displayed=!intraday&&!liveMode?end:pageStamp,stamp=displayed||source,history=d.history_date||d.base_date||'',accepted=history&&d.session_date&&history>=d.session_date;
 let state=d.archived?'历史分时':!intraday&&!liveMode?'历史数据':d.phase==='lunch'?'午休':d.phase==='trading'?'盘中':['closed','closing_pending','base_expired'].includes(d.phase)?(accepted?'已收盘':'收盘待核验'):'';
 if(d.rollover?.state==='PREPARING')state='正在更新';
 if(d.stale&&d.phase==='trading')state='行情延迟';
 if(['incomplete','collector_failed'].includes(d.state))state='采集异常';
 if(intraday&&!d.version)state='等待行情';
 if(d.rollover?.state==='NEEDS_USER_DECISION')state='更新暂停';
 const clock=stamp?stamp.slice(5,10)+(stamp.length>10?' '+stamp.slice(11,16):''):'';
 return {text:(clock?'数据截至 '+clock:'等待数据')+(state?' · '+state:''),title:[displayed?'页面显示截至 '+displayed:'页面尚在载入',source?'最新源行情截至 '+source:'源行情时间未知'].join('\n')};
}
function renderDataStatus(d,detail=rolloverStatusDetail(d.rollover)){const compact=compactDataStatus(d,typeof displayAsOf==='undefined'?'':displayAsOf,INTRADAY_VIEW,LIVE_MODE,S.end);$('live-state').textContent=compact.text;$('live-state').title=detail?compact.title+'\n'+detail:compact.title;}
function renderLiveStatus(d){
 LIVE_STATUS=d;if(!d.archived&&d.session_date)ACTIVE_INTRADAY_DAY=d.session_date;const s=d.summary,q=d.quality||s,failed=['incomplete','collector_failed'].includes(d.state),delayed=d.stale&&d.phase==='trading',detail=rolloverStatusDetail(d.rollover),paused=d.rollover?.state==='NEEDS_USER_DECISION';
 $('live-strip').classList.toggle('stale',Boolean(paused||LIVE_MODE&&(failed||delayed||d.phase==='base_expired'||!d.version)));
 renderDataStatus(d,detail);syncViewControls();
 $('live-recovery').hidden=!detail;$('live-recovery-message').textContent=detail;
 const excluded=q?.excluded||[];
 $('live-coverage').textContent=q?(failed?`本轮有效行情 ${q.qualified}/${q.pool_size} 只，新数据尚未发布。`:`本轮已纳入 ${q.qualified}/${q.pool_size} 只`)+(excluded.length?` · ${excluded.length}只暂未纳入`:''):'等待完整采集';
 const bq=d.board_quote_status,boardMessage=bq?(bq.protected?'部分板块行情更新暂停，保留最后有效数据。':Object.keys(bq.blocked||{}).length?'部分板块行情暂不能更新，保留最后有效数据。':bq.partial_jobs?'部分板块行情尚未更新，正在自动重试。':'')+(bq.needs_decision?'部分板块历史数据有缺口，待核对。':''):'';
 $('board-quote-status').textContent=boardMessage;$('board-quote-status').hidden=!boardMessage;
 const signature=JSON.stringify(excluded);if(signature!==liveExclusionSignature){liveExclusionSignature=signature;const byCode=new Map([...ENT.values()].filter(e=>e.tax==='stocks').map(e=>[e.code,e]));const item=x=>`<li>${byCode.has(x.code)?entity(byCode.get(x.code).key):`<span class="code">${esc(x.code)}</span>`} · ${esc(liveReasons[x.reason]||'数据待核验')}</li>`;$('live-exclusions').innerHTML=excluded.length?'<li class="muted">暂未纳入的股票</li>'+excluded.map(item).join(''):'';}
}
function applyMeta(meta){
 if(!ARCHIVE_DATE)HISTORY_META=meta;META=meta;ENT=displayEntities(meta);const history=HISTORY_META||meta;$('date-jump').min=history.model.start;$('date-jump').max=[history.maxDate,meta.liveService?.history_date].filter(Boolean).sort().at(-1);if(window.WORKBENCH)window.WORKBENCH.entities=ENT;
 $('dataset').textContent='One-AMV至'+meta.maxDate;
 $('source-note').textContent='本机只读 · '+(LIVE_MODE&&LIVE_VERSION?'日内数据':'已保存数据');
}
let appliedMinuteRevision='',appliedIndexQuoteRevision='',appliedIndexProtection='',appliedIndexAmvRevision='',appliedHistoryGeneration='',appliedBoardRevision='',appliedArchiveRevision='';
// Read-only readiness barrier. It never moves source/financial pointers and
// never waits for all market combinations or a new login/directory generation.
let displayGroupWait=null;
function wouldOutlastDisplay(d,next,now){
 // A deferred group costs a whole polling interval. Use the normal protected
 // batch on this tick if that would age the displayed quote past four minutes.
 // Only a strictly newer quote in the same session can shorten the wait.
 if(!LIVE_MODE||!next||next===LIVE_VERSION||!d.session_date||typeof Date.parse!=='function')return false;
 const shown=(typeof displayAsOf!=='undefined'&&displayAsOf)||LIVE_STATUS?.market_asof_at;
 const incoming=d.market_asof_at;
 const sameDay=t=>typeof t==='string'&&t.startsWith(d.session_date+'T')&&/(?:Z|[+-]\d\d:\d\d)$/.test(t);
 if(!sameDay(shown)||!sameDay(incoming))return false;
 const oldTime=Date.parse(shown),newTime=Date.parse(incoming);
 return oldTime<newTime&&newTime<=now&&now+120000-oldTime>=240000;
}
async function readDisplayGroup(query){
 const response=await fetch('/api/display-group?'+new URLSearchParams(query),{signal:AbortSignal.timeout(5000)});
 if([401,403].includes(response.status)){const error=Error('登录或访问资格已变化，请重新登录确认');error.name='DisplayAccessDenied';throw error;}
 if(response.status===409){const error=Error('数据目录已更新，请读取新版本');error.name='DisplayGenerationChanged';throw error;}
 if(!response.ok)return null;
 const value=await response.json();
 if(value?.schema!==1||typeof value.supported!=='boolean'||typeof value.ready!=='boolean'||value.ready&&!/^[a-f0-9]{64}$/.test(value.identity||''))return null;
 return value;
}
function displayGroupStocks(){
 if(S.board||!rankVisible('members'))return {stocks:'0'};
 const ranking=stockRankingParams({});
 if(ranking.leaders==='1')return {stocks:'1',stock_leader_field:ranking.leader_field};
 return {stocks:'1'};
}
function displayGroupKey(stocks){return JSON.stringify([LIVE_GENERATION,LIVE_VERSION,S.start,S.end,S.tax,S.metric,INTRADAY_VIEW,WINDOW_DAYS,typeof viewEpoch==='undefined'?0:viewEpoch,stocks]);}
async function prepareDisplayGroup(d,next,generation,force,held){
 const selected=typeof overlays==='undefined'?[]:overlays;
 const customSort=typeof tableSort!=='undefined'&&Object.entries(tableSort).some(([kind,s])=>s.direction&&s.field!=='net'&&!(kind==='b'&&s.field==='amv_pct'&&S.metric==='active_pct'));
 const now=typeof refreshNow==='function'?refreshNow():Date.now(),schedule=typeof tradingRefreshPhase==='function'&&typeof refreshCalendar!=='undefined'?tradingRefreshPhase(refreshCalendar,now):null;
 const changing=next!==LIVE_VERSION||(d.board_quote_revision||'')!==appliedBoardRevision||(d.minute_revision||'')!==appliedMinuteRevision||(d.history_generation||'')!==appliedHistoryGeneration||(d.index_amv_revision||'')!==appliedIndexAmvRevision||INTRADAY_VIEW&&WINDOW_DAYS>1&&(d.intraday_archive_generation||'')!==appliedArchiveRevision;
 if(force||!held||!changing||d.phase!=='trading'||schedule?.mode!=='trading'||schedule.boundary-now<=120000||generation!==LIVE_GENERATION||S.period!=='D'||S.adjust!=='qfq'||!['sw2','dcConcept','dcStyle'].includes(S.tax)||!['net','active_pct'].includes(S.metric)||S.evolutionDirection!=='both'||S.original||selected.length||S.majorIndices.length||customSort||INTRADAY_VIEW&&![1,3,5].includes(WINDOW_DAYS)){displayGroupWait=null;return null;}
 const stocks=displayGroupStocks();
 if(stocks.stock_leader_field&&stocks.stock_leader_field!==(S.metric==='active_pct'?'amv_pct':'net')){displayGroupWait=null;return null;}
 const key=displayGroupKey(stocks),query={view:next?'live':'history',generation,version:next,start:S.start,end:S.end,tax:S.tax,metric:S.metric,intraday:INTRADAY_VIEW?'1':'0',board_quote_revision:d.board_quote_revision||'',...stocks,...(INTRADAY_VIEW?{days:String(WINDOW_DAYS),...(WINDOW_DAYS>1?{archive_generation:d.intraday_archive_generation||META.intradayArchiveGeneration||''}:{})}:S.timePreset?{preset:S.timePreset}:{})};
 if(displayGroupWait?.key!==key)displayGroupWait={key,since:Date.now()};
 // Do not restart this clock for each newly arriving source version. On the
 // next normal trading refresh after 120s, use the protected original path.
 if(Date.now()-displayGroupWait.since>=120000){displayGroupWait=null;return null;}
 let value;
 try{value=await readDisplayGroup(query);}catch(error){if(['DisplayAccessDenied','DisplayGenerationChanged'].includes(error.name))throw error;displayGroupWait=null;return null;}
 if(!value?.supported){displayGroupWait=null;return null;}
 if(!value.ready){
  if(wouldOutlastDisplay(d,next,now)){displayGroupWait=null;return null;}
  return {waiting:true};
 }
 return {query,identity:value.identity};
}
async function validateDisplayGroup(receipt){
 const q=receipt.query;
 if(LIVE_GENERATION!==q.generation||LIVE_VERSION!==q.version||S.start!==q.start||S.end!==q.end||S.tax!==q.tax||S.metric!==q.metric||q.days&&String(WINDOW_DAYS)!==q.days||q.archive_generation&&META.intradayArchiveGeneration!==q.archive_generation)throw Error('页面选择已变化，请重新刷新');
 let value;
 try{value=await readDisplayGroup(receipt.query);}catch(error){if(['DisplayAccessDenied','DisplayGenerationChanged'].includes(error.name))throw error;throw Error('展示就绪状态暂不可确认，保留原快照');}
 if(!value?.supported||!value.ready||value.identity!==receipt.identity)throw Error('展示副本已变化，等待下一次完整刷新');
}
async function refreshLive(force=false,startup=null){
 if(INTRADAY_VIEW&&ARCHIVE_DATE&&!FOLLOW_LATEST_ARCHIVE)return;
 if(!force&&typeof periodTransition!=='undefined'&&periodTransition?.loading)return;
 if(!force&&typeof chartLoading!=='undefined'&&chartLoading)return;
 if(typeof drag!=='undefined'&&(drag||wheelTimer||panCommitPending)){if(force)liveForceQueued=true;return;}
 if(livePolling){if(force){liveForceQueued=true;return new Promise(resolve=>liveReadWaiters.push(resolve));}return;}livePolling=true;const modeAtStart=INTRADAY_VIEW,epochAtStart=viewEpoch,archiveAtStart=ARCHIVE_DATE,previous={meta:META,historyMeta:HISTORY_META,entities:ENT,version:LIVE_VERSION,status:LIVE_STATUS,mode:LIVE_MODE,start:S.start,end:S.end,revisions:[appliedMinuteRevision,appliedIndexQuoteRevision,appliedIndexProtection,appliedIndexAmvRevision,appliedHistoryGeneration,appliedBoardRevision,appliedArchiveRevision]},held=Boolean(DATA&&charts.price.some(s=>s.records.length));
 const selection=held&&typeof snapshotSelection==='function'?snapshotSelection():null;
 const superseded=()=>selection!==null&&(selection!==snapshotSelection()||!DATA);
 const stamp=held&&(!INTRADAY_VIEW&&!LIVE_MODE?S.end:(typeof displayAsOf!=='undefined'&&displayAsOf)||previous.status?.market_asof_at);
 const cutoff=stamp?' · 截至 '+stamp.slice(5,10)+(stamp.length>10?' '+stamp.slice(11,19):''):'';
 let applying=false;
 function checkResponse(response,label){
  if(response.ok)return;
  if([401,403].includes(response.status)){
   const error=Error('登录或访问资格已变化，请重新登录确认');error.name='DisplayAccessDenied';throw error;
  }
  throw Error(label);
 }
 try{
  let d=startup?.status;if(!d){const response=await fetch('/api/live/status',{signal:AbortSignal.timeout(5000)});checkResponse(response,'status');d=await response.json();}if(!force&&typeof chartLoading!=='undefined'&&chartLoading)return;if(typeof drag!=='undefined'&&(drag||wheelTimer||panCommitPending)){liveForceQueued=true;return;}if(modeAtStart!==INTRADAY_VIEW||epochAtStart!==viewEpoch||ARCHIVE_DATE!==archiveAtStart){liveForceQueued=true;return;}acceptRefreshCalendar(d);if(superseded())return;
  if(INTRADAY_VIEW&&ARCHIVE_DATE&&FOLLOW_LATEST_ARCHIVE&&!(d.version&&d.session_date>=ARCHIVE_DATE)){
   const {response:r,data:meta}=await fetchMetadata({view:'history'},AbortSignal.timeout(10000));checkResponse(r,'metadata');if(superseded())return;
   if(modeAtStart!==INTRADAY_VIEW||epochAtStart!==viewEpoch||ARCHIVE_DATE!==archiveAtStart)return;
   const completed=newerArchivedDay(meta,d.session_date);
   if(completed&&(force||completed!==ARCHIVE_DATE||meta.intradayArchiveGeneration!==META.intradayArchiveGeneration||d.board_quote_revision!==LIVE_STATUS?.board_quote_revision))await setIntradayDay(completed,{days:meta.intradayDates,windowDays:WINDOW_DAYS,follow:true});
   return;
  }
  const preview=d.version&&d.session_date>(d.history_date||d.base_date||META.maxDate),next=(INTRADAY_VIEW||preview)?(d.version||''):'';
  const wantedGeneration=(next?d.live_generation:d.history_generation)||d.generation;
  const group=typeof prepareDisplayGroup==='function'?await prepareDisplayGroup(d,next,wantedGeneration,force,held):null;
  if(modeAtStart!==INTRADAY_VIEW||epochAtStart!==viewEpoch||ARCHIVE_DATE!==archiveAtStart){liveForceQueued=true;return;}
  if(superseded())return;
  if(group?.waiting){setStatus('新数据正在准备，继续显示原快照'+cutoff);return;}
  // Quote-only index publications do not change the model, ranks or row context.
  // Defer independent comparisons as on first load, so one failure cannot cancel the other indices.
  const indexQuoteOnly=!force&&S.majorIndices.length&&(d.index_quote_revision||'')!==appliedIndexQuoteRevision&&next===LIVE_VERSION&&wantedGeneration===LIVE_GENERATION&&(d.history_generation||'')===appliedHistoryGeneration&&(d.board_quote_revision||'')===appliedBoardRevision&&(d.minute_revision||'')===appliedMinuteRevision&&(!(INTRADAY_VIEW&&WINDOW_DAYS>1)||(d.intraday_archive_generation||'')===appliedArchiveRevision)&&(d.index_amv_revision||'')===appliedIndexAmvRevision&&(d.index_quote_protection?.state||'')===appliedIndexProtection;
  if(indexQuoteOnly&&held){
   applying=true;renderLiveStatus(d);
   const selection=snapshotSelection(),batch={deferComparisons:true},stale=()=>modeAtStart!==INTRADAY_VIEW||epochAtStart!==viewEpoch||selection!==snapshotSelection();
   try{
    await loadCharts(null,batch);
    if(stale()||!batch.commit||batch.valid&&!batch.valid()){batch.cancel?.();return;}
    batch.commit();appliedIndexQuoteRevision=d.index_quote_revision||'';
   }catch(error){batch.cancel?.();if(stale())return;throw error;}
   return;
  }
  if(force||(d.board_quote_revision||'')!==appliedBoardRevision||(d.history_generation||'')!==appliedHistoryGeneration||next!==LIVE_VERSION||wantedGeneration!==LIVE_GENERATION||(d.minute_revision||'')!==appliedMinuteRevision||(INTRADAY_VIEW&&WINDOW_DAYS>1&&(d.intraday_archive_generation||'')!==appliedArchiveRevision)||(S.majorIndices.length&&((d.index_quote_revision||'')!==appliedIndexQuoteRevision||(d.index_amv_revision||'')!==appliedIndexAmvRevision||(d.index_quote_protection?.state||'')!==appliedIndexProtection))){
   const follow=S.end===META.maxDate,oldStart=S.start,oldEnd=S.end;const params=next?{view:'live',version:next}:{view:'history'};const supplied=startup?.metadata,compatible=supplied&&supplied.generation===wantedGeneration&&(next?supplied.liveVersion===next:!supplied.liveVersion);const {response:r,data:meta}=compatible?{response:{ok:true},data:supplied}:await fetchMetadata(params,AbortSignal.timeout(10000));checkResponse(r,'metadata');if(superseded())return;if(!force&&typeof chartLoading!=='undefined'&&chartLoading)return;if(typeof drag!=='undefined'&&(drag||wheelTimer||panCommitPending)){liveForceQueued=true;return;}if(modeAtStart!==INTRADAY_VIEW||epochAtStart!==viewEpoch||ARCHIVE_DATE!==archiveAtStart){liveForceQueued=true;return;}if(next&&meta.liveVersion!==next)throw Error('version');if(!meta.generation)throw Error('generation');if(wantedGeneration&&meta.generation!==wantedGeneration){liveForceQueued=true;return;}
   const completed=INTRADAY_VIEW?newerArchivedDay(meta,d.session_date):'';
   if(completed){ACTIVE_INTRADAY_DAY=d.session_date||ACTIVE_INTRADAY_DAY;await setIntradayDay(completed,{days:meta.intradayDates,windowDays:WINDOW_DAYS,follow:true});return;}
   // Until the metadata is confirmed even an interactive row click must use
   // the original quote and history revisions, not the candidate's identifiers.
   applying=true;renderLiveStatus(d);
   const changed=resetForGeneration(meta.generation);if(FOLLOW_LATEST_ARCHIVE){ARCHIVE_DATE='';FOLLOW_LATEST_ARCHIVE=false;}++seq;++plotSeq;plotSig='';LIVE_VERSION=next;LIVE_MODE=Boolean(next);applyMeta(meta);appliedMinuteRevision=d.minute_revision||'';appliedIndexQuoteRevision=d.index_quote_revision||'';appliedIndexProtection=d.index_quote_protection?.state||'';appliedIndexAmvRevision=d.index_amv_revision||'';appliedHistoryGeneration=d.history_generation||'';appliedBoardRevision=d.board_quote_revision||'';appliedArchiveRevision=d.intraday_archive_generation||'';
   if(INTRADAY_VIEW){S.period='D';S.end=d.session_date||meta.maxDate;const days=(meta.intradayDates||[S.end]).filter(day=>day<=S.end);if(days.length<WINDOW_DAYS)throw Error('连续分时日期不足');S.start=days.at(-WINDOW_DAYS);}
   else if(pendingHistorySelection){const saved=pendingHistorySelection;S.end=saved.end>meta.maxDate?meta.maxDate:saved.end;S.start=saved.start>S.end?S.end:saved.start;S.period=saved.period;pendingHistorySelection=null;}
   else if(modeAtStart===false&&force&&!historySelection){S.end=meta.maxDate;S.start=meta.dates[Math.max(0,meta.dates.length-20)];S.period='D';historySelection={start:S.start,end:S.end,period:S.period};}
   else{S.end=follow?meta.maxDate:(oldEnd>meta.maxDate?meta.maxDate:oldEnd);S.start=follow&&oldStart===oldEnd?S.end:oldStart>S.end?S.end:oldStart;}
   controls();if(changed)setStatus('新交易日数据已更新，已清除旧标的选择和曲线');if(held&&!changed){const committed=await synchronizeSnapshot(group?()=>validateDisplayGroup(group):null);if(group&&committed)displayGroupWait=null;}else{await update();if(typeof periodTransition==='undefined'||!periodTransition?.loading)setDisplayAsOf(d.market_asof_at||d.summary?.asof_at||d.summary?.source_time_max);}
  }else renderLiveStatus(d);
 }catch(e){
  if(e.name==='DisplayGenerationChanged'&&(typeof allowDirectoryRetry!=='function'||allowDirectoryRetry(LIVE_GENERATION))){displayGroupWait=null;resetForGeneration('');setDisplayAsOf('');liveForceQueued=true;return;}
  if(e.name==='DisplayAccessDenied'||e.accessDenied){
   if(globalThis.OneAMVDisplayCache)globalThis.OneAMVDisplayCache.denied();
   else if(typeof clearResponseCache==='function')clearResponseCache();
   displayGroupWait=null;LIVE_STATUS=null;clearViewData(e.message);setDisplayAsOf('');
   $('live-state').textContent=e.message;$('live-state').title='';setStatus(e.message,true);return;
  }
  if(!applying&&superseded())return;
  if(modeAtStart!==INTRADAY_VIEW||epochAtStart!==viewEpoch||ARCHIVE_DATE!==archiveAtStart)return;
  if(held&&DATA&&LIVE_GENERATION===previous.meta.generation){
   if(applying){
    applyMeta(previous.meta);HISTORY_META=previous.historyMeta;ENT=previous.entities;snapshotReadSuspended=false;
    LIVE_VERSION=previous.version;LIVE_MODE=previous.mode;S.start=previous.start;S.end=previous.end;
    [appliedMinuteRevision,appliedIndexQuoteRevision,appliedIndexProtection,appliedIndexAmvRevision,appliedHistoryGeneration,appliedBoardRevision,appliedArchiveRevision]=previous.revisions;
    plotSig='';if(previous.status)renderLiveStatus(previous.status);controls();
    $('export-rank').disabled=$('export-members').disabled=!DATA?.period;scheduleInsightRead();
   }
   setStatus('刷新失败，保留原数据'+cutoff,true);return;
  }
  if(!charts.price.some(s=>s.records.length)){
   setPaneState('price','error','行情暂未载入');setPaneState('contribution','error','演变暂未载入');
   setStatus('工作台未载入，请点击重新加载',true);
  }
  $('live-strip').classList.add('stale');
  $('live-state').textContent=DATA?'连接中断 · 保留原数据':'连接中断 · 数据未载入';
  $('live-state').title=stamp?'最后源行情 '+stamp:'尚无可用行情';return false;
 }
 finally{livePolling=false;if(liveForceQueued){liveForceQueued=false;const waiters=liveReadWaiters.splice(0),superseded=typeof periodTransition!=='undefined'&&periodTransition?.loading&&epochAtStart!==viewEpoch&&!waiters.length;if(!superseded)refreshLive(true).finally(()=>{for(const resolve of waiters)resolve();});}}
}
function scheduleLivePolling(afterRead=false){
 clearTimeout(livePollStartTimer);clearInterval(livePollTimer);livePollTimer=null;livePollingStarted=true;
 const epoch=++livePollScheduleEpoch,now=refreshNow(),random=Math.random();
 const plan=autoRefreshPlan(refreshCalendar,now,random,afterRead);
 let closingCheck=null;
 // Move the first post-close check of a live page into the normal delivery
 // window. Use the validated calendar and Shanghai clock, not the local day.
 // A last trading read may itself finish on the other side of the boundary.
 if(plan.mode==='hourly'&&(!afterRead||livePollScheduleKey!==plan.key)&&!ARCHIVE_DATE){
  const day=plan.key.slice(0,10),close=Date.parse(day+'T15:00:00+08:00');
  const received=()=>{
   const quote=typeof LIVE_STATUS==='undefined'?null:LIVE_STATUS?.market_asof_at;
   return quote?.slice(0,10)===day&&Date.parse(quote)>=close;
  };
  if(!received()&&now>=close&&now<close+120000){
   closingCheck={received,until:close+180000};
   plan.kind='refresh';
   plan.delay=Math.max(500,Math.floor(close+90000+random*30000-now));
   plan.label='盘后 · 即将核对收盘行情';
  }
 }
 livePollScheduleKey=plan.key;
 $('refresh-interval').textContent=plan.label;$('refresh-interval').title=refreshCalendar?.reason||'按Tushare已验证A股交易日历和上海时间调度；手动刷新立即执行';
 const check=async()=>{
  if(epoch!==livePollScheduleEpoch)return;
  livePollStartTimer=null;
  const current=tradingRefreshPhase(refreshCalendar,refreshNow());
  if(plan.kind==='replan'||current.key!==plan.key){scheduleLivePolling();return;}
  if(closingCheck){
   if(ARCHIVE_DATE||closingCheck.received()){scheduleLivePolling(true);return;}
   const busy=(typeof chartLoading!=='undefined'&&chartLoading)||(typeof livePolling!=='undefined'&&livePolling)||
    (typeof periodTransition!=='undefined'&&periodTransition?.loading)||(typeof drag!=='undefined'&&(drag||wheelTimer||panCommitPending));
   if(busy&&refreshNow()<closingCheck.until){
    livePollStartTimer=setTimeout(check,2000);return;
   }
  }
  await refreshLive();
  if(epoch===livePollScheduleEpoch)scheduleLivePolling(true);
 };
 livePollStartTimer=setTimeout(check,plan.delay);
}
async function initLive(meta){
 $('refresh-data').onclick=async()=>{if(typeof periodTransition!=='undefined'&&periodTransition){await retryPeriodTransition();return;}if(ARCHIVE_DATE&&!FOLLOW_LATEST_ARCHIVE)await setIntradayDay(ARCHIVE_DATE,{windowDays:WINDOW_DAYS});else await refreshLive(true);if(livePollingStarted&&tradingRefreshPhase(refreshCalendar,refreshNow()).key!==livePollScheduleKey)scheduleLivePolling();};$('intraday-prev').onclick=()=>stepIntradayDay(-1);$('intraday-next').onclick=()=>stepIntradayDay(1);
 $('intraday-cutoff').onclick=()=>{const options=$('intraday-date-options');options.hidden=!options.hidden;$('intraday-cutoff').setAttribute('aria-expanded',String(!options.hidden));};$('view-live').onclick=()=>switchPeriod('intraday-1',()=>setIntradayWindow(1));$('view-three').onclick=()=>switchPeriod('intraday-3',()=>setIntradayWindow(3));$('view-five').onclick=()=>switchPeriod('intraday-5',()=>setIntradayWindow(5));$('live-strip').hidden=false;
 if(!meta.liveService){$('view-live').disabled=true;INTRADAY_VIEW=LIVE_MODE=false;syncViewControls();$('live-state').textContent='历史数据截至 '+meta.maxDate;return;}
 INTRADAY_VIEW=true;S.period='D';syncViewControls();const status=meta.liveService,compatible=status.history_generation&&status.live_generation&&(!status.version||meta.liveVersion===status.version),ready=await refreshLive(true,compatible?{status,metadata:meta}:null);scheduleLivePolling();return ready;
}
