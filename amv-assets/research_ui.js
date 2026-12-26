/* Paired board/stock research, sharing the existing version-pinned read-only API. */
/* Lab-only presentation: detail SVG alignment and removal of the retired detail quote-overlay entry; data calculations unchanged. */
'use strict';
let BOARD_DATA=null,STOCK_DATA=null,researchNotice='',locateSelection=null;
const rankLists=new Map(),RANK_CHUNK=60,RANK_ROW_HEIGHT=34;
function rankWindow(total,top,height){const count=Math.max(RANK_CHUNK,Math.ceil(height/RANK_ROW_HEIGHT)+24),first=Math.max(0,Math.floor(Math.max(0,top-35)/RANK_ROW_HEIGHT)-12),start=Math.max(0,Math.min(Math.max(0,total-count),Math.floor(first/30)*30));return {start,end:Math.min(total,start+count)};}
function rankedBody(list){const columns=7,spacer=height=>`<tr class="rank-spacer" aria-hidden="true"><td colspan="${columns}" style="height:${height}px"></td></tr>`;return spacer(list.start*RANK_ROW_HEIGHT)+rankedRows(list,list.start,list.end)+spacer((list.rows.length-list.end)*RANK_ROW_HEIGHT);}
function patchRankBody(body,list,next){
 const start=list.start,end=list.end;
 if(next.start>=end||next.end<=start){Object.assign(list,next);body.innerHTML=rankedBody(list);return;}
 const top=body.firstElementChild,bottom=body.lastElementChild;
 for(let i=start;i<next.start;i++)body.children[1].remove();
 for(let i=next.end;i<end;i++)body.children[body.children.length-2].remove();
 if(next.start<start)top.insertAdjacentHTML('afterend',rankedRows(list,next.start,start));
 if(next.end>end)bottom.insertAdjacentHTML('beforebegin',rankedRows(list,end,next.end));
 top.firstElementChild.style.height=next.start*RANK_ROW_HEIGHT+'px';bottom.firstElementChild.style.height=(list.rows.length-next.end)*RANK_ROW_HEIGHT+'px';Object.assign(list,next);
}
function paintRankWindow(el,list){let next=rankWindow(list.rows.length,el.scrollTop,el.clientHeight);if(el.scrollHeight-el.clientHeight-el.scrollTop<=2){const count=next.end-next.start;next={start:Math.max(0,list.rows.length-count),end:list.rows.length};}list.top=el.scrollTop;if(next.start===list.start&&next.end===list.end)return;const focus=el.contains(document.activeElement)?document.activeElement.closest('[data-row-key]')?.dataset.rowKey:null;patchRankBody(el.querySelector('tbody'),list,next);if(focus&&document.activeElement?.dataset.rowKey!==focus)el.querySelector(`[data-row-key="${focus}"]`)?.focus({preventScroll:true});}
const tableSort={b:{field:'',direction:0,ticket:0},s:{field:'',direction:0,ticket:0}};
let stockShowFull=false;
function stockPreviewActive(){return !S.board&&!stockShowFull;}
function stockRankingField(){return tableSort.s.direction?tableSort.s.field:S.metric==='active_pct'?'amv_pct':'net';}
function stockRankingKey(){return stockPreviewActive()?'leaders:'+stockRankingField():'full';}
function stockRankingParams(params){
 const query={...params,tax:'stocks',focus:'',via:''};
 if(stockPreviewActive())Object.assign(query,{leaders:'1',leader_field:stockRankingField()});
 return query;
}
function stockListReady(){
 if(!STOCK_DATA?.rows)return false;
 const scope=stockListBindings.get(STOCK_DATA);
 if(scope&&scope!==stockListScope())return false;
 return stockPreviewActive()?STOCK_DATA.stockLeaders?.field===stockRankingField():!STOCK_DATA.stockLeaders;
}
function toggleStockListMode(){
 if(S.board)return;
 stockShowFull=!stockShowFull;
 if(stockShowFull&&S.stock)locateSelection=S.stock;
 refreshStockRanking();
 renderResearch();
}
const researchPaneIds={board:'board-panel',stock:'stock-panel',detail:'research-detail'};
const researchPaneLabels={board:'板块榜单',stock:'个股榜单',detail:'详情'};
function setResearchPaneStatus(pane,state,message){
 const panel=$(researchPaneIds[pane]),feedback=panel.querySelector('.research-local-feedback');
 panel.dataset.readState=state;
 panel.setAttribute('aria-busy',String(state==='loading'));
 feedback.hidden=state!=='loading'&&state!=='error';
 feedback.querySelector('[role=status]').textContent=message||(state==='loading'?'正在加载'+researchPaneLabels[pane]+'…':state==='error'?researchPaneLabels[pane]+'暂未更新':'');
 feedback.querySelector('button').hidden=state!=='error';
}
function setStockListStatus(state,message){setResearchPaneStatus('stock',state,message);}
function sortScope(kind){return JSON.stringify([currentInsightScope(),kind==='s'?'stocks':S.tax,S.metric,kind==='s'?S.board:null]);}
async function fetchSort(kind){const s=tableSort[kind],scope=sortScope(kind);if(!s.direction||s.scope===scope||s.loading===scope)return;s.abort?.abort();const ticket=++s.ticket,field=s.field;s.loading=scope;s.abort=new AbortController();$('research-notice').textContent='正在按'+(kind==='b'?'全部板块':'当前范围全部个股')+'计算排序…';
 try{const data=await api('rank-sort',{...liveQuery(),start:S.start,end:S.end,tax:kind==='s'?'stocks':S.tax,metric:S.metric,kind,board:kind==='s'?S.board||'':'',field},{signal:s.abort.signal});if(ticket!==s.ticket||field!==s.field||scope!==sortScope(kind)||!s.direction)return;s.values=new Map(data.values);s.scope=scope;renderResearch();}
 catch(e){if(ticket===s.ticket&&e.name!=='AbortError'){$('research-notice').textContent='排序未更新：'+e.message;}}
 finally{if(ticket===s.ticket)s.loading=null;}}
function sortResearchRows(rows,kind){const s=tableSort[kind];if(!s.direction)return rows;if(s.field==='net'||kind==='b'&&s.field==='amv_pct'&&S.metric==='active_pct')return [...rows].sort((a,b)=>(a[s.field==='net'?1:7]-b[s.field==='net'?1:7])*s.direction||a[0]-b[0]).map((r,i)=>{const copy=[...r];copy[8]=i+1;return copy;});if(s.scope!==sortScope(kind)){fetchSort(kind);return rows;}return [...rows].sort((a,b)=>{const x=s.values.get(a[0]),y=s.values.get(b[0]),vx=Number.isFinite(x),vy=Number.isFinite(y);return vx!==vy?(vx?-1:1):vx?(x-y)*s.direction||a[0]-b[0]:a[0]-b[0];}).map((r,i)=>{const copy=[...r];copy[8]=i+1;return copy;});}
function sortHead(kind,field,label,title){const s=tableSort[kind],active=s.field===field&&s.direction,aria=active?(s.direction===1?'ascending':'descending'):'none';return `<th class="${field.endsWith('gap')?'trend-head':'num'}" aria-sort="${aria}"><button type="button" data-sort-kind="${kind}" data-sort-field="${field}" title="${esc(title+'；点击：正序（小到大）→倒序（大到小）→恢复默认')}" aria-label="${esc(label+'，'+(active?(s.direction===1?'正序':'倒序'):'默认'))}"><svg class="sort-arrow" width="8" height="10" viewBox="0 0 8 10" aria-hidden="true" style="visibility:${active?'visible':'hidden'};transform:rotate(${s.direction===1?0:180}deg)"><path d="M1 5L4 2L7 5M4 2V9" stroke="currentColor" fill="none"/></svg><span class="sort-label">${label}</span></button></th>`;}
document.addEventListener('click',e=>{const button=e.target.closest('[data-sort-field]');if(!button)return;const kind=button.dataset.sortKind,s=tableSort[kind],field=button.dataset.sortField,previous=kind==='s'?stockRankingKey():null;let direction=s.field!==field?1:s.direction===1?-1:s.direction===-1?0:1;if(s.field!==field||!direction){s.abort?.abort();++s.ticket;s.loading=null;s.scope=null;s.values=null;}s.direction=direction;s.field=direction?field:'';locateSelection=null;for(const [id,list] of rankLists)if(list.kind===kind){list.start=0;list.end=RANK_CHUNK;list.top=0;}if(kind==='s'&&stockPreviewActive()&&stockRankingKey()!==previous)refreshStockRanking();renderResearch();});
const entityDirectories=new WeakMap();
function displayEntities(meta){let entities=entityDirectories.get(meta.entities);if(!entities){entities=new Map(meta.entities.filter(e=>e.tax!=='dc2').map(e=>[e.key,e]));entityDirectories.set(meta.entities,entities);}return entities;}
function toggleResearchRow(key){
 const side=key.startsWith('b:')?'board':'stock';
 if(S[side]!==key){navigateResearch(key);return;}
 const focusChanged=S.focus!==key,state=$('research-detail').dataset.readState;
 S[side+'Open']=true;S.focus=key;prioritizeInsight(key);
 if(state==='error'||DATA?.detail?.key!==key&&(state!=='loading'||focusChanged)){refreshResearchSelection(true);return;}
 render();drawAll();
}
function toggleFromPlot(key){if(!ENT.has(key))return;locateSelection=key;toggleResearchRow(key);}
function currentStockRows(){return S.board?(BOARD_DATA?.detail?.members||[]):(STOCK_DATA?.rows||[]);}
function navigateResearch(key,via=null){
 const e=ENT.get(key);if(!e)return;researchNotice='';fullRelations=false;
 if(key.startsWith('b:')){S.board=key;S.boardOpen=true;S.tax=e.tax;S.stock=via?.startsWith('s:')?via:null;S.stockOpen=Boolean(S.stock);}
 else{if(S.board&&!currentStockRows().some(r=>'s:'+r[0]===key))researchNotice='该股不在当前成员列表，详情单独查看，列表范围保持';S.stock=key;S.stockOpen=true;}
 S.focus=key;S.via=key.startsWith('s:')?S.board:via;locateSelection=key;
 prioritizeInsight(key);
 if(typeof pendingRanks!=='undefined'&&pendingRanks?.ready){refreshResearchSelection();return;}
 if(typeof snapshotSyncBusy!=='undefined'&&(snapshotSyncBusy||snapshotReadSuspended)){update();return;}
 if(DATA&&BOARD_DATA){if(document.querySelector(`#research [data-row-key="${key}"]`))locateSelection=null;refreshResearchSelection();}else update();
}
function detailMarkup(d){
 if(!d)return '';const e=ENT.get(d.key),stock=d.key.startsWith('s:');
 const relations=stock?Object.keys(TAX).filter(t=>t!=='stocks').map(t=>{const keys=d.relations.filter(k=>ENT.get(k)?.tax===t);if(!keys.length)return '';const shown=fullRelations?keys:keys.slice(0,8);return `<div class="relation-group"><span>${TAX[t]}</span><div class="relation-links">${shown.map(k=>entity(k,d.key)).join('')}${!fullRelations&&keys.length>8?'<button data-expand-rel>更多</button>':''}</div></div>`;}).join(''):'';
 return `<div class="inline-detail" data-detail-key="${d.key}"><div class="focus-actions"><button data-add="contribution" data-key="${d.key}" ${d.count?'':'disabled'}>叠加${S.metric==='active_pct'?'涨跌幅':'贡献'}</button></div>${d.count?'<h3>贡献分项</h3>'+parts(d.v):'<p class="empty">本窗口无有效归因记录</p>'}${relations?`<div class="relations">${relations}</div>`:''}</div>`;
}
function rankedRows(list,from,to){return list.rows.slice(from,to).map(r=>{const key=list.kind+':'+r[0],chosen=key===(list.kind==='b'?(S.board||(S.focus?.startsWith('b:')?S.focus:null)):S.stock);return `<tr data-row-key="${key}" data-insight-key="${key}" tabindex="0" aria-selected="${chosen}" aria-controls="detail-content" class="${chosen?'selected':''}"><td class="select-cell">${exportCheckMarkup(key)}</td><td class="rank-position">${r[8]}</td><td class="rank-name">${entity(key,list.kind==='s'?S.board:null)}</td><td class="num ${sign(r[1])}">${fmt(r[1]*10)}‰</td>${insightCells(key)}</tr>`;}).join('');}
function listHTML(id,rows,kind,detail,label,preview=false){
 const old=rankLists.get(id),scope=[kind,kind==='b'?S.tax:S.board,S.start,S.end,S.metric,tableSort[kind].field,tableSort[kind].direction,preview].join('|'),saved=old?.scope===scope?old:null;
 const focus=kind==='b'?(S.board||(S.focus?.startsWith('b:')?S.focus:null)):S.stock,index=rows.findIndex(r=>kind+':'+r[0]===focus),locate=locateSelection===focus&&index>=0;
 const top=locate?Math.max(0,(index-3)*RANK_ROW_HEIGHT):saved?.top||0,{start,end}=rankWindow(rows.length,top,$(id)?.clientHeight||420);
 const list={rows,kind,detail,scope,start,end,top,locate:locate?focus:null};rankLists.set(id,list);
 return `<div class="table-scroll rank-scroll" id="${id}" tabindex="0" role="region" aria-label="${label}" data-rank-list="${id}"><table><thead><tr><th class="select-cell"><input type="checkbox" data-export-check-all="${id}" aria-label="${preview?'勾选短榜所列':'勾选'+label+'全部'}${rows.length}项"${rows.length?'':' disabled'}></th><th class="rank-position"${preview?' title="全市场由高到低的名次"':''}>名次</th><th class="rank-name">名称</th>${sortHead(kind,'net','指数贡献','所选区间原指数贡献，‰')}${sortHead(kind,'price_pct','区间涨跌','区间价格涨跌，个股前复权')}${sortHead(kind,'amv_pct','AMV涨跌','区间自身AMV涨跌')}${sortHead(kind,'amv_ma_gap','近30日AMV','当前AMV距离趋势线的百分比')}</tr></thead><tbody>${rows.length?rankedBody(list):'<tr><td colspan="7" class="empty">当前指标无正向或负向标的</td></tr>'}</tbody></table></div>`;
}
function renderRankGroups(rows,kind,detail){
 if(kind==='s'&&stockPreviewActive()){
  if(tableSort.s.direction===1)rows=[...rows].sort((a,b)=>a[7]-b[7]||a[0]-b[0]);
  $('members').innerHTML=listHTML('s-all',rows,'s',null,'全A个股正负各30只',true);return;
 }
 rows=sortResearchRows(rows,kind);
 if(kind==='s'){$('members').innerHTML=rows.length?listHTML('s-all',rows,'s',null,'按'+MET[S.metric]+'从优到劣排序'):'<div class="empty">当前范围没有有效个股</div>';return;}
 $('ranking').innerHTML=rows.length?listHTML('b-all',rows,'b',detail,'板块完整排名'):'<div class="empty">当前范围没有有效板块</div>';$('negative-ranking').innerHTML=$('zero-ranking').innerHTML='';
}
function clearResearch(keepStocks=false){
 cancelInsightRead();$('detail-content').innerHTML='<p class="empty">'+(S.focus?'读取详情…':'选择板块或个股查看详情')+'</p>';
 setResearchPaneStatus('board','idle');setResearchPaneStatus('detail','idle');
 for(const id of ['ranking','negative-ranking','zero-ranking','board-unranked'])$(id).innerHTML='';
 if(keepStocks)rankLists.delete('b-all');
 else{setStockListStatus('idle');rankLists.clear();$('members').innerHTML=$('stock-unranked').innerHTML='';$('members-title').textContent=S.board?'成分股':'全A个股';$('stock-list-mode').hidden=true;}
 $('export-members').disabled=true;$('period-days').textContent='';$('rank-title').textContent='板块';$('research-notice').textContent='';
}
function renderResearch(keepStocks=false){
 syncInsightScope();for(const [id,list] of rankLists){const el=$(id);if(el)list.top=el.scrollTop;}
 document.querySelectorAll('[data-tax]').forEach(b=>{const active=b.dataset.tax===S.tax;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 $('rank-title').textContent=BOARD_DATA?.rows?`板块 · ${BOARD_DATA.rows.length}`:'板块';$('period-days').textContent=DATA?.period?`${DATA.period.days}交易日`:'无归因记录';$('research-notice').textContent=researchNotice;
 renderMarketSummary();
 if(BOARD_DATA?.rows)renderRankGroups(BOARD_DATA.rows,'b',BOARD_DATA.detail);
 const haveStocks=S.board?BOARD_DATA?.detail?.key===S.board:stockListReady(),rows=haveStocks?currentStockRows():[];
 if(!keepStocks){if(haveStocks)renderRankGroups(rows,'s',STOCK_DATA?.detail);else{rankLists.delete('s-all');$('members').innerHTML='<div class="empty">个股排名按需加载</div>';}}
 const count=!S.board&&stockListReady()?(STOCK_DATA.stockLeaders?.total??rows.length):rows.length;
 $('members-title').textContent=(S.board?'成分股':'全A个股')+(haveStocks?' · '+count:'');$('all-stocks').hidden=!S.board;
 const mode=$('stock-list-mode');mode.hidden=Boolean(S.board||!(DATA||BOARD_DATA||STOCK_DATA));mode.textContent=stockShowFull?'正负各30':'查看完整榜';mode.title=stockShowFull?'按当前指标显示正负各30只':'当前显示正负各30只，查看完整榜';mode.setAttribute('aria-expanded',String(stockShowFull));
 $('board-unranked').innerHTML=$('stock-unranked').innerHTML='';
 for(const [id,list] of rankLists){const el=$(id);if(!el)continue;if(list.locate){const row=el.querySelector(`[data-row-key="${list.locate}"]`);if(row)el.scrollTop=row.getBoundingClientRect().top-el.getBoundingClientRect().top+el.scrollTop-36;}else el.scrollTop=list.top;}
 if(STOCK_DATA||S.board)$('research').style.minHeight='';
 if(locateSelection?.startsWith('b:')?BOARD_DATA?.rows:haveStocks)locateSelection=null;
 $('export-rank').disabled=$('export-members').disabled=!DATA?.period;updateExportSelectionUI();renderDetailPanel();scheduleInsightRead();
}
document.addEventListener('scroll',e=>{
 const el=e.target;if(!el.dataset?.rankList)return;const list=rankLists.get(el.dataset.rankList);if(!list||list.frame)return;
 list.frame=requestAnimationFrame(()=>{list.frame=0;if(rankLists.get(el.dataset.rankList)!==list)return;paintRankWindow(el,list);scheduleInsightRead();});
},true);
let ROW_TREND='amv',insightScope='',insightTimer=null,insightRequest=null,insightPaintFrame=0,insightPaintScope='';
let insightBatchSize=10,windowBatchSize=18,waitingDetail=null;
const rowInsights=new Map(),insightPaintKeys=new Set();
function queueInsightPaint(keys){
 const scope=currentInsightScope();if(insightPaintScope!==scope){insightPaintKeys.clear();insightPaintScope=scope;}for(const key of keys)insightPaintKeys.add(key);
 // Focused facts are complete when accepted, not when a future animation frame
 // happens to run. Keep only the many table sparklines in the batched painter.
 if(keys.includes(S.focus))renderDetailPanel();
 if(insightPaintFrame)return;insightPaintFrame=requestAnimationFrame(()=>{insightPaintFrame=0;const keys=[...insightPaintKeys];insightPaintKeys.clear();if(insightPaintScope!==currentInsightScope())return;for(const key of keys)if(rowInsights.has(key))paintInsight(key);syncSubstitutionNotice();});
}
function currentInsightScope(){return JSON.stringify([liveQuery(),S.start,S.end,LIVE_STATUS?.minute_revision,LIVE_STATUS?.index_amv_revision,LIVE_STATUS?.history_generation]);}
let stockListBindings=new WeakMap();
function stockListScope(q=stockRankingParams(baseParams())){
 return JSON.stringify([q.view,q.generation,q.version||'',q.date||'',q.days==='1'?'':q.days||'',q.archive_generation||'',q.start,q.end,q.metric,q.leaders||'',q.leader_field||'',q.board_quote_revision||'',LIVE_STATUS?.minute_revision,LIVE_STATUS?.index_amv_revision,LIVE_STATUS?.history_generation]);
}
function cancelInsightRead(){
 clearTimeout(insightTimer);insightRequest?.controller.abort();insightRequest=null;
 waitingDetail?.controller.abort();waitingDetail=null;
}
function prioritizeInsight(key){
 if(waitingDetail&&waitingDetail.focus!==key)cancelInsightRead();
 const cached=rowInsights.get(key);
 if(cached?.detailFailure){const {detailFailure,...table}=cached;if(table.compact)rowInsights.set(key,table);else rowInsights.delete(key);}
 else if(cached?.failed)rowInsights.delete(key);
 if(!waitingDetail&&insightRequest?.focus!==key&&(!cached||cached.compact||cached.failed||cached.detailFailure||insightRequest?.focus))cancelInsightRead();
}
const insightViews=new Map();
// A retry belongs to an individual failure in the committed view. Clearing
// that entry (selection, version, sign-out) also discards its retry ticket.
const retryInsightAt=new WeakMap();
let rowFailures=0,rowReadAfter=0;
function clearFailedInsights(){
 rowReadAfter=rowFailures=0;
 for(const [key,entry] of rowInsights){
  if(entry.detailFailure&&entry.compact){
   const {detailFailure,...summary}=entry;rowInsights.set(key,summary);
  }else if(entry.failed||entry.detailFailure)rowInsights.delete(key);
 }
}
function commitInsightView(scope,items){
 // A verified refresh (even at the same version) may retry failed rows.
 // A normal repaint or scroll must not restart a failed request.
 clearFailedInsights();
 if(scope!==insightScope){
  cancelInsightRead();
  if(insightScope){insightViews.delete(insightScope);insightViews.set(insightScope,new Map(rowInsights));}
  const held=insightViews.get(scope);insightViews.delete(scope);rowInsights.clear();for(const [key,value] of held||[])rowInsights.set(key,value);insightScope=scope;
  while(insightViews.size>3)insightViews.delete(insightViews.keys().next().value);
 }
 for(const [key,value] of Object.entries(items))rowInsights.set(key,value);
 while(rowInsights.size>500)rowInsights.delete(rowInsights.keys().next().value);
}
function clearInsightCache(){cancelInsightRead();insightViews.clear();rowInsights.clear();insightScope='';}
function syncInsightScope(){const scope=currentInsightScope();if(scope!==insightScope)commitInsightView(scope,{});}
function pctCell(value,title=''){return `<span class="${value==null?'muted':sign(value)}" title="${esc(title)}">${value==null?'—':fmt(value)+'%'}</span>`;}
function priceCell(d){if(d.price_pending_close)return '<span class="muted" title="板块原生实时行情未接入，等待盘后数据">待盘后数据</span>';const title=d.price_reason||d.failed||'区间价格涨跌 · 个股前复权',last=d.price_last||d.price_trend_last;return pctCell(d.price_pct,title)+(d.price_pct==null&&last?`<span class="data-cutoff" title="${esc(title)}">至${last.slice(5)}</span>`:'');}
function liveAMVUnavailable(){return LIVE_MODE&&LIVE_STATUS?.phase==='trading'&&Boolean(LIVE_STATUS.stale||LIVE_STATUS.rollover?.last_round_failed);}
function amvCell(d){return pctCell(d.amv_pct,d.amv_reason)+((d.amv_temporary||liveAMVUnavailable())&&d.amv_pct!=null?'<span title="部分成员数据缺失或异常，临时采用最近有效值">*</span>':'');}
function syncSubstitutionNotice(){const show=Boolean(liveAMVUnavailable()||(LIVE_MODE&&LIVE_STATUS?.summary?.amv_temporary_count)||[...rowInsights.values()].some(d=>d.amv_temporary||d.amv_temporary_dates?.length)||EVOLUTION?.series?.some(s=>s.temporary_dates?.length));$('substitution-note').hidden=!show;}
const miniTrendCache=new WeakMap();
function miniTrend(data,detail=false,mode=ROW_TREND){
 if(data.readError||data.detailFailure&&!data.compact)return '<span class="muted" title="点击此行重新读取">走势读取失败</span>';
 const cacheKey=mode+'|'+detail+'|'+OneChartTheme.mode,cached=miniTrendCache.get(data);if(cached?.has(cacheKey))return cached.get(cacheKey);
 const amv=mode==='amv',points=(data[amv?'amv_points':'price_points']||[]).filter(p=>Number.isFinite(p[1])),reason=data[amv?'amv_trend_reason':'price_trend_reason']||data.failed||'',last=points.at(-1)?.[0];if(!points.length)return `<span class="muted" title="${esc(reason||'暂无走势数据')}">${esc(detail?(reason||'暂无走势数据'):'暂无走势数据')}</span>`;
 const ma20=new Map(amv?[]:data.price_ma20||[]),ma=new Map(amv?data.amv_ma10||[]:data.price_ma10||[]),keys=[...new Set([...(data.amv_calendar||[]),...points.map(p=>p[0])])].sort(),positions=new Map(keys.map((k,i)=>[k,i])),width=detail?320:100,height=detail?155:26,left=detail?0:3,right=detail?58:3,top=detail?14:4,bottom=detail?24:4,values=[...points.map(p=>p[1]),...ma.values(),...(detail&&!amv?ma20.values():[])],lo=Math.min(0,...values),hi=Math.max(0,...values),x=d=>left+positions.get(d)*(width-left-right)/Math.max(1,keys.length-1),y=v=>height-bottom-(v-lo)*(height-top-bottom)/Math.max(hi-lo,1e-12),breaks=new Set(data[amv?'amv_breaks':'price_breaks']||[]),provisional=data[amv?'provisional_date':'price_provisional_date'],temporary=new Set(amv?data.amv_temporary_dates||[]:[]),color=amv?'#d4b477':'#9dc3f0';let paths=new Map();
 const priceColor=(v,m10,m20)=>v>m10?'#f27980':Number.isFinite(m20)&&v>=Math.min(m10,m20)&&v<=Math.max(m10,m20)?'#f0bf73':Number.isFinite(m20)&&v<m10&&v<m20?'#66c3a3':color;
 const segment=(a,b,c,dash=false)=>{const key=c+'|'+dash;paths.set(key,(paths.get(key)||'')+`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`);};
 points.forEach((p,i)=>{if(!i||breaks.has(p[0]))return;const a=points[i-1],A=[x(a[0]),y(a[1])],B=[x(p[0]),y(p[1])],dash=p[0]===provisional||a[0]===provisional||temporary.has(p[0])||temporary.has(a[0]),mA=ma.get(a[0]),mB=ma.get(p[0]),nA=ma20.get(a[0]),nB=ma20.get(p[0]),cuts=[0,1];for(const [d1,d2] of [[a[1]-mA,p[1]-mB],...(!amv?[[a[1]-nA,p[1]-nB]]:[])])if(Number.isFinite(d1)&&Number.isFinite(d2)&&d1*d2<0)cuts.push(d1/(d1-d2));cuts.sort((a,b)=>a-b);const mix=(a,b,t)=>a+(b-a)*t;for(let j=1;j<cuts.length;j++){const u=cuts[j-1],v=cuts[j],t=(u+v)/2,value=mix(a[1],p[1],t),m=mix(mA,mB,t),n=mix(nA,nB,t),c=amv?(value>m?'#f27980':color):priceColor(value,m,n);segment([mix(A[0],B[0],u),mix(A[1],B[1],u)],[mix(A[0],B[0],v),mix(A[1],B[1],v)],c,dash);}});
 {let previous=null;for(const key of keys){const v=ma.get(key);if(v==null){previous=null;continue;}const point=[x(key),y(v)];if(previous)segment(previous,point,'#96a3b0',detail&&!amv?'dot':false);previous=point;}}
 if(detail&&!amv){let previous=null;for(const key of keys){const v=ma20.get(key);if(v==null){previous=null;continue;}const point=[x(key),y(v)];if(previous)segment(previous,point,'#ffffff');previous=point;}}
 const label=amv?'AMV':data.price_adjust==='index'?'板块行情':'前复权价格',title=`近30交易日${label}${Number.isFinite(data[amv?'amv_ma_gap':'price_ma_gap'])?' · 距趋势线 '+fmt(data[amv?'amv_ma_gap':'price_ma_gap'])+'%':''} · ${points[0][0]}—${last}${provisional?' · 末点临时 '+(data.provisional_asof||''):''}${temporary.size?' · *部分成员采用已验证值临时替代':''}${reason?' · '+reason:''}`,p=points.at(-1),endColor=amv?(p[1]>ma.get(p[0])?'#f27980':color):priceColor(p[1],ma.get(p[0]),ma20.get(p[0])),axis=v=>fmt(v)+'%';
 const markup=`<svg class="${detail?'detail-chart':'mini-trend'}"${detail?' preserveAspectRatio="xMinYMid meet" overflow="visible"':''} viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title><line x1="${left}" x2="${width-right}" y1="${y(0)}" y2="${y(0)}" stroke="#536273" stroke-width=".7" stroke-dasharray="3 3"/>${detail?`<text x="${left+2}" y="${y(0)-4}" fill="#a1afbe" font-size="10">0</text>`:''}${[...paths].map(([key,path])=>{const [c,dash]=key.split('|');return `<path d="${path}" fill="none" stroke="${c}" stroke-width="1.4"${dash==='true'?' stroke-dasharray="3 2"':dash==='dot'?' stroke-dasharray="1 3" stroke-linecap="round"':''}/>`;}).join('')}<circle cx="${x(p[0])}" cy="${y(p[1])}" r="1.6" fill="${endColor}"/>${detail?`<g fill="#a1afbe" font-size="10"><text x="${width-2}" text-anchor="end" y="${top+6}">${axis(hi)}</text><text x="${width-2}" text-anchor="end" y="${height-bottom}">${axis(lo)}</text><text x="${left}" y="${height-4}">${points[0][0].slice(5)}</text><text x="${width-right}" y="${height-4}" text-anchor="end">${last.slice(5)}</text></g>`:''}</svg>`;const painted=OneChartTheme.svg(markup);if(!cached)miniTrendCache.set(data,new Map());miniTrendCache.get(data).set(cacheKey,painted);return painted;
}
function renderDetailPanel(){
 syncSubstitutionNotice();const key=S.focus,el=$('detail-content');
 const panel=$('research-detail');delete panel.dataset.trendReady;
 if(!key){el.innerHTML='<p class="empty">选择板块或个股查看详情</p>';return;}
 const e=ENT.get(key),candidate=key.startsWith('s:')?STOCK_DATA?.detail:BOARD_DATA?.detail;
 const d=candidate?.key===key?candidate:null;
 const insight=insightScope===currentInsightScope()?rowInsights.get(key):null;
 const summary=insight&&(insight.compact||!insight.detailFailure)?insight:null,data=summary&&!summary.compact?summary:null;
 if(!e||!d&&!data){el.innerHTML='<p class="empty">读取详情…</p>';return;}
 if(!d)panel.dataset.trendReady='true';
 const rank=!d?'读取中':d.rank==null?'未参与排名':d.rank+' / '+d.total;
 const stock=key.startsWith('s:'),scale=data?.free_mv==null?'—':num(data.free_mv/10000)+'亿元',loadingText=insight?.detailFailure?'暂未更新':'读取中',loading='<span class="muted">'+loadingText+'</span>';
 const auxiliaryError=insight?.detailFailure?`<div class="research-period-feedback"><span role="status">辅助数据暂未更新</span><button type="button" data-retry-insight title="${esc(insight.detailFailure)}">重试</button></div>`:'';
 const progress=waitingDetail?.focus===key?waitingDetail.seconds:0;
 const chartLoadingMarkup='<p class="muted detail-chart-pending">'+(insight?.detailFailure?'走势暂未更新':progress?'走势计算中，已等 '+progress+' 秒…':'读取走势…')+'</p>';
 const relations=stock&&d?Object.keys(TAX).filter(t=>t!=='stocks').map(t=>{const keys=d.relations.filter(k=>ENT.get(k)?.tax===t),shown=fullRelations?keys:keys.slice(0,8);return keys.length?`<div class="relation-group"><span>${TAX[t]}</span><div class="relation-links">${shown.map(k=>entity(k,d.key)).join('')}${!fullRelations&&keys.length>8?'<button data-expand-rel>更多</button>':''}</div></div>`:'';}).join(''):'';
 el.innerHTML=`<div class="detail-header"><div class="detail-identity"><div class="detail-name-line"><div class="detail-name">${esc(e.name)}</div><div class="detail-code">${esc(e.code)}${stock||!d?'':' · 成分 '+d.members.length}</div></div><div class="detail-rank muted"><span>${stock?'全A':'同分类'} ${rank}</span>${d?.via?`<span>成分内 ${d.via.rank==null?'未参与排名':d.via.rank+' / '+d.via.total}</span>`:''}</div></div><div class="detail-today"><div class="detail-today-value">${data?(data.today_price_pending_close?'<span class="muted">待盘后数据</span>':pctCell(data.today_pct,'最近交易日 '+data.today_date+' · '+data.today_asof+' · '+(data.today_reason||'已验证价格'))):loading}</div><span class="muted">今日涨跌</span></div></div><dl class="detail-summary detail-grid"><div><dt>区间涨跌</dt><dd>${summary?priceCell(summary):loading}</dd></div><div><dt>AMV涨跌</dt><dd>${summary?amvCell(summary):loading}</dd></div>${stock?`<div><dt>Z流通值</dt><dd title="${esc('区间末 '+(data?.free_mv_date||'无有效市值')+'；盘中股本沿已验证昨日基准')}">${data?scale:loading}</dd></div><div><dt>Z换手</dt><dd>${data?`<span class="${data.turnover_pct==null?'muted':''}" title="${esc(data.turnover_reason||'区间各日成交额/当日自由流通市值累计；盘中使用实际累计成交额')}">${data.turnover_pct==null?'—':num(data.turnover_pct)+'%'}</span>`:loading}</dd></div>`:`<div><dt>指数贡献</dt><dd class="${sign(d?.net)}">${!d?loading:d.count?fmt(d.net*10)+'‰':'—'}</dd></div>`}</dl>${auxiliaryError}<div class="detail-charts"><section class="detail-chart-panel" aria-label="价格走势"><div class="detail-chart-heading"><h3>价格</h3><span class="muted">近30交易日${stock?' · 前复权':''}</span></div>${data?miniTrend(data,true,'price'):chartLoadingMarkup}</section><section class="detail-chart-panel" aria-label="AMV走势"><div class="detail-chart-heading"><h3>AMV</h3><span class="muted">近30交易日</span></div>${data?miniTrend(data,true,'amv'):chartLoadingMarkup}</section></div>${!d?'':stock?(relations?`<div class="relations">${relations}</div>`:''):detailMarkup(d)}`;
 const read=selectionRead;
 if(data&&read?.key===key&&read.scope===researchScope()&&!read.painted&&!read.controller.signal.aborted){
  read.painted=true;recordTiming('selection-trends',read.started,data.failed?'missing':'ok');
 }
 // Data arrival and the first opportunity to see both plots are separate.
 // Re-check after a rendering opportunity: a rapid switch can replace either
 // the selected row or the entire view while the callbacks are queued.
 if(data&&!data.failed&&read?.key===key&&read.started!=null&&!read.plotsPending&&!read.plotsPainted
    &&read.scope===researchScope()&&!read.controller.signal.aborted){
  read.plotsPending=true;
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
   read.plotsPending=false;
   if(read!==selectionRead||read.controller.signal.aborted||S.focus!==key||read.scope!==researchScope()
      ||document.hidden||rowInsights.get(key)!==data)return;
   const charts=el.querySelectorAll('svg.detail-chart');
   if(charts.length!==2||![...charts].every(chart=>chart.getClientRects().length&&chart.querySelector('path[d],circle')))return;
   read.plotsPainted=true;recordTiming('selection-plots',read.started);
  }));
 }
}
function insightCells(key){const d=rowInsights.get(key),pending='<span class="muted">…</span>';return `<td class="num" data-row-price>${d?priceCell(d):pending}</td><td class="num" data-row-amv>${d?amvCell(d):pending}</td><td class="trend-cell" data-row-trend>${d?miniTrend(d,false,'amv'):pending}</td>`;}
function paintInsight(key){for(const tr of document.querySelectorAll(`[data-insight-key="${key}"]`)){const d=rowInsights.get(key);tr.querySelector('[data-row-price]').innerHTML=priceCell(d);tr.querySelector('[data-row-amv]').innerHTML=amvCell(d);if(tr.querySelector('[data-row-trend]'))tr.querySelector('[data-row-trend]').innerHTML=miniTrend(d,false,'amv');}}
function scheduleInsightRead(){clearTimeout(insightTimer);insightTimer=setTimeout(readVisibleInsights,80);}
async function readVisibleInsights(detailOnly=false){
 if(!DATA&&!detailOnly||typeof snapshotReadSuspended!=='undefined'&&snapshotReadSuspended)return;
 syncInsightScope();
 const now=Date.now(),scope=insightScope;
 let wakeAt=Infinity;
 function due(entry){
  const at=retryInsightAt.get(entry);
  if(at<=now)return true;
  if(at)wakeAt=Math.min(wakeAt,at);
  return false;
 }
 function wakeLater(){
  if(!Number.isFinite(wakeAt))return;
  clearTimeout(insightTimer);
  insightTimer=setTimeout(()=>{
   if(scope===insightScope&&scope===currentInsightScope())void readVisibleInsights();
  },Math.max(80,wakeAt-Date.now()));
 }
 const focus=S.focus&&ENT.has(S.focus)?S.focus:'',cached=rowInsights.get(focus);
 if(waitingDetail&&waitingDetail.focus!==focus){waitingDetail.controller.abort();waitingDetail=null;}
 let focused=focus&&!waitingDetail&&(!cached||cached.compact)&&!cached?.detailFailure;
 if(!waitingDetail&&!insightRequest&&!detailOnly&&!document.hidden&&cached?.detailFailure&&retryInsightAt.has(cached)&&DATA.detail?.key===focus){
  const panel=$('research-detail'),rect=panel.getBoundingClientRect();
  if(rect.bottom>0&&rect.top<innerHeight&&panel.dataset.readState==='ready')focused=due(cached);
 }
 if(insightRequest&&(focused||insightRequest.focus)&&insightRequest.focus!==focus){insightRequest.controller.abort();insightRequest=null;}
 if(insightRequest||!focused&&(detailOnly||document.hidden))return;
 // Back off only pending background batches. Explicit selections stay responsive.
 if(!focused&&rowReadAfter>now){
  wakeAt=Math.min(wakeAt,rowReadAfter);wakeLater();return;
 }
 // When the first state is still in flight, only the committed selection
 // can opt into parallel loading.
 if(focused&&!detailOnly&&DATA.detail?.key!==focus)return;
 // A slow live tick should not force all later window switches into six-row
 // batches. Keep one request at a time and back off the affected view only.
 const multi=!focused&&typeof WINDOW_DAYS!=='undefined'&&[3,5].includes(WINDOW_DAYS)&&INTRADAY_VIEW;
 const batchSize=focused?1:multi?windowBatchSize:insightBatchSize;
 const keys=focused?[focus]:[],retryRows=[],rectangles=new Map();
 if(!focused)for(const row of document.querySelectorAll('#research .research-period-data [data-insight-key]')){
  const key=row.dataset.insightKey,held=rowInsights.get(key);
  if(waitingDetail?.focus===key||held&&(!held.failed||!retryInsightAt.has(held))||keys.includes(key)||row.closest('[data-read-state=loading],[data-read-state=error]'))continue;
  const scroller=row.closest('.rank-scroll');if(!scroller)continue;
  if(!rectangles.has(scroller))rectangles.set(scroller,scroller.getBoundingClientRect());
  const r=row.getBoundingClientRect(),clip=rectangles.get(scroller);
  if(r.bottom<=Math.max(0,clip.top+28)||r.top>=Math.min(innerHeight+(held?0:48),clip.bottom))continue;
  if(!held)keys.push(key);
  else if(due(held)&&!retryRows.includes(key))retryRows.push(key);
  if(keys.length===batchSize)break;
 }
 // Finish untouched visible rows first. Retry separately, once per failed
 // key, on the same single request lane, with no nested transport retries.
 if(!keys.length)keys.push(...retryRows.slice(0,batchSize));
 if(!keys.length){wakeLater();return;}
 const recovery=retryInsightAt.has(rowInsights.get(keys[0]));
 if(recovery)for(const key of keys)retryInsightAt.delete(rowInsights.get(key));
 const task={scope:insightScope,focus:focused?focus:'',controller:new AbortController(),start:Date.now()};
 insightRequest=task;
 const owns=()=>task===insightRequest||task===waitingDetail;
 const current=()=>owns()&&task.scope===currentInsightScope()&&(!focused||task.focus===S.focus);
 try{
  const query={...liveQuery(),start:S.start,end:S.end,keys:keys.join(','),snapshot_only:'1',...(focused?{wait_detail:'1'}:{compact:'1'})};
  const onPending=seconds=>{
   if(!focused||!current())return;
   // Leave the existing row lane available once the server confirms that the
   // selected task is pending. There is at most one such selection.
   if(task===insightRequest){waitingDetail=task;insightRequest=null;scheduleInsightRead();}
   if(seconds>=2&&task.seconds!==seconds){
    task.seconds=seconds;
    const panel=$('detail-content');
    for(const line of panel?.querySelectorAll?.('.detail-chart-pending')||[])line.textContent='走势计算中，已等 '+seconds+' 秒…';
   }
  };
  const result=await api('rank-insights',query,{signal:task.controller.signal,background:recovery,onPending});
  if(!current())return;
  if(!focused){
   rowReadAfter=rowFailures=0;
   const elapsed=Date.now()-task.start;
   const next=elapsed>1000?Math.max(6,Math.floor(batchSize/2)):
    elapsed<(multi?600:300)&&keys.length===batchSize?Math.min(24,batchSize+4):batchSize;
   if(multi)windowBatchSize=next;else insightBatchSize=next;
  }
  for(const key of keys){const held=rowInsights.get(key);if(focused||!held||held.compact||recovery&&held.failed)rowInsights.set(key,result.items[key]||{failed:result.reason||'暂无数据'});}
  while(rowInsights.size>500)rowInsights.delete(rowInsights.keys().next().value);
  queueInsightPaint(keys);
 }catch(error){
  if(current()&&error.name!=='AbortError'){
   if(error.accessDenied){researchReadFailed('detail',error);return;}
   if(!focused){
    if(multi)windowBatchSize=6;else insightBatchSize=6;
    rowFailures=Math.min(rowFailures+1,5);
    rowReadAfter=Date.now()+500*2**(rowFailures-1);
   }
   const transient=!recovery&&(error.name==='TimeoutError'||error.insightRevisionChanged===true);
   const retryAt=transient?Date.now()+(focused?1500:3000)+Math.random()*750:0;
   for(const key of keys){
    if(!focused&&rowInsights.has(key)&&!(recovery&&rowInsights.get(key).failed))continue;
    const failed=focused?{...rowInsights.get(key),detailFailure:error.message||'读取失败'}:{failed:'读取失败：'+error.message,readError:true};
    rowInsights.set(key,failed);
    if(transient)retryInsightAt.set(failed,retryAt);
   }
   queueInsightPaint(keys);
  }
 }finally{
  if(owns()){
   if(task===waitingDetail)waitingDetail=null;else insightRequest=null;
   scheduleInsightRead();
  }
 }
}
window.addEventListener('scroll',scheduleInsightRead,{passive:true});document.addEventListener('visibilitychange',scheduleInsightRead);window.addEventListener('resize',scheduleInsightRead,{passive:true});

document.addEventListener('click',event=>{
 if(event.target.closest('#stock-list-mode'))toggleStockListMode();
 else if(event.target.closest('[data-retry-insight]')&&S.focus){clearFailedInsights();prioritizeInsight(S.focus);renderDetailPanel();scheduleInsightRead();}
});

document.addEventListener('keydown',e=>{if(!['Enter',' '].includes(e.key)||!e.target.matches('[data-row-key]'))return;e.preventDefault();const key=e.target.dataset.rowKey;toggleResearchRow(key);document.querySelector(`[data-row-key="${key}"]`)?.focus({preventScroll:true});});
