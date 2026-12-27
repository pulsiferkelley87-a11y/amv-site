/* Select in the research lists, inspect the resulting list, then download. */
'use strict';
const EXPORT_SELECTED={b:new Set(),s:new Set()},ex$=id=>document.getElementById(id);
let exportSession=null,exportPreview=null,exportAbort=null,exportRequest=0,exportPurpose='list',exportTarget='stocks',exportPreviewLimit=200,exportTimer=null;
const exportQuickTicket={b:0,s:0},exportQuickBusy={b:false,s:false};
function exportChecked(key){return EXPORT_SELECTED[key[0]]?.has(key)||false;}
function exportCheckMarkup(key){const e=ENT.get(key);return `<input type="checkbox" data-export-check="${key}" aria-label="勾选导出${esc(e?.name||key)}" ${exportChecked(key)?'checked':''}>`;}
function updateExportSelectionUI(){
 for(const el of document.querySelectorAll('[data-export-check]'))el.checked=exportChecked(el.dataset.exportCheck);
 for(const el of document.querySelectorAll('[data-export-check-all]')){const list=rankLists.get(el.dataset.exportCheckAll);if(!list)continue;const n=list.rows.filter(r=>exportChecked(list.kind+':'+r[0])).length;el.checked=Boolean(n&&n===list.rows.length);el.indeterminate=n>0&&n<list.rows.length;}
 for(const kind of ['b','s']){const count=EXPORT_SELECTED[kind].size,button=ex$(kind==='b'?'export-rank':'export-members');const label=kind==='b'?'导出板块':S.board?'导出成分':'导出个股';button.textContent=label+(count?` (${count})`:'');button.title=kind==='b'?'导出所勾选板块的名称或成员':'导出当前列表勾选的股票';button.disabled=!count||!DATA?.period||exportQuickBusy[kind];button.classList.toggle('has-selection',Boolean(count));for(const b of document.querySelectorAll(`[data-export-quick^="${kind}:"]`))b.disabled=!DATA?.period||exportQuickBusy[kind];document.querySelector(`[data-export-clear="${kind}"]`).hidden=!count;}
}
function cancelQuick(kind){++exportQuickTicket[kind];exportQuickBusy[kind]=false;}
function resetExportSelection(){for(const k of ['b','s']){EXPORT_SELECTED[k].clear();cancelQuick(k);}clearTimeout(exportTimer);exportAbort?.abort();++exportRequest;exportPreview=null;if(ex$('export-dialog').open)ex$('export-dialog').close();updateExportSelectionUI();}
function selectionScope(){return JSON.stringify([LIVE_GENERATION,LIVE_VERSION,S.start,S.end,S.tax,S.board]);}
async function selectContribution(kind,direction){
 if(!DATA?.period)return;const ticket=++exportQuickTicket[kind],scope=selectionScope(),board=S.board;exportQuickBusy[kind]=true;updateExportSelectionUI();
 try{
  const d=await api('state',{start:S.start,end:S.end,tax:kind==='b'?S.tax:'stocks',metric:'net',focus:kind==='s'&&board?board:'',via:''});
  if(ticket!==exportQuickTicket[kind])return;if(scope!==selectionScope())throw Error('区间或数据已变化，请重新勾选');
  const members=kind==='s'&&board?new Set((d.detail?.members||[]).map(r=>r[0])):null;
  const rows=d.rows.filter(r=>(!members||members.has(r[0]))&&(direction==='positive'?r[1]>1e-10:r[1]<-1e-10));EXPORT_SELECTED[kind].clear();for(const r of rows)EXPORT_SELECTED[kind].add(kind+':'+r[0]);
  researchNotice='';ex$('research-notice').textContent=rows.length?'':'该区间暂无符合条件的标的。';
 }catch(e){if(ticket===exportQuickTicket[kind])ex$('research-notice').textContent=e.message;}finally{if(ticket===exportQuickTicket[kind]){exportQuickBusy[kind]=false;updateExportSelectionUI();}}
}
function invalidateExport(message='正在更新名单…'){
 ++exportRequest;clearTimeout(exportTimer);exportAbort?.abort();exportPreview=null;ex$('ex-download').disabled=true;ex$('ex-retry').hidden=true;ex$('ex-status').textContent=message;ex$('ex-preview').setAttribute('aria-busy','true');
}
function syncExportOptions(){
 const analysis=exportPurpose==='analysis',members=exportTarget==='members';ex$('ex-board-choice').hidden=exportSession.kind!=='b';ex$('ex-member-options').hidden=!members;ex$('ex-group-wrap').hidden=!members||exportSession.boards.length<2;ex$('ex-format-wrap').hidden=analysis||exportTarget==='boards';
 for(const b of document.querySelectorAll('[data-ex-target]')){const active=b.dataset.exTarget===exportTarget;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));}
 ex$('ex-context').textContent=`${members?'按当前区间指数贡献筛选':'当前区间'} · ${exportSession.start} — ${exportSession.end}${exportSession.view==='live'?' · 日内／临时数据':''}`;
 ex$('ex-format-note').textContent=analysis?'分析CSV只包含代码、名称与勾选字段，保留完整数值精度。':exportTarget==='boards'?'名称清单仅供查找；添加自选股请导出成分股。':ex$('ex-format').value==='tdx'?'EBK可用于通达信板块名单交接。已按真实导出样本核对，建议先少量试导。':'TXT每行一个六位证券代码，不附带数值。';
 ex$('ex-download').textContent=analysis?'下载分析 CSV':members&&exportSession.boards.length>1&&ex$('ex-group').value==='separate'?'下载分板块 ZIP':exportTarget==='boards'?'下载名称 TXT':'下载自选名单';
}
function openExport(target){
 if(!DATA?.period||!LIVE_GENERATION)return;const kind=target==='boards'?'b':'s';
 if(exportQuickBusy[kind])return;
 if(!EXPORT_SELECTED[kind].size){researchNotice=`请先在${kind==='b'?'板块':'个股'}列表勾选需要的条目。`;ex$('research-notice').textContent=researchNotice;document.querySelector(kind==='b'?'#ranking [data-export-check]':'#members [data-export-check]')?.focus({preventScroll:true});return;}
 const pin={...liveQuery()};if(pin.view==='live'&&DATA.liveVersion)pin.version=DATA.liveVersion;
 exportSession={...pin,start:S.start,end:S.end,intraday:INTRADAY_VIEW?'1':'0',kind,boards:[...EXPORT_SELECTED.b],stocks:[...EXPORT_SELECTED.s]};exportTarget=kind==='b'?'members':'stocks';exportPurpose='list';
 const selected=kind==='b'?exportSession.boards:exportSession.stocks,names=selected.map(k=>ENT.get(k)?.name||k);ex$('export-title').textContent=`导出 ${selected.length} ${kind==='b'?'个板块':'只股票'}`;ex$('ex-selection').textContent=names.slice(0,3).join('、')+(names.length>3?` 等 ${names.length} 项`:'');ex$('ex-selection').title=names.join('、');
 ex$('ex-analysis').open=false;for(const c of ex$('ex-fields').querySelectorAll('input'))c.checked=false;ex$('ex-direction').value='all';ex$('ex-direction').querySelector('[value=selected]').hidden=!exportSession.stocks.length;ex$('ex-group').value='merge';ex$('ex-format').value='tdx';ex$('ex-date').min=META.dates[0];ex$('ex-date').max=META.dates.at(-1);ex$('ex-date').value=DATA.period.end;ex$('ex-date').disabled=INTRADAY_VIEW;
 ex$('ex-preview').hidden=true;syncExportOptions();ex$('export-dialog').showModal();requestExportPreview();
}
function renderExportPreview(){
 if(!exportPreview)return;
 const f=exportPreview.files[Number(ex$('ex-file').value)||0],plainStocks=exportPurpose==='list'&&exportTarget!=='boards';const columns=plainStocks?['名称','证券代码']:f.columns;
 const rows=f.rows.slice(0,exportPreviewLimit).map(row=>plainStocks?[row[1],ex$('ex-format').value==='tdx'?row[0].slice(1):row[0]]:row);
 ex$('ex-preview-head').innerHTML='<tr>'+columns.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr>';ex$('ex-preview-body').innerHTML=rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v==null?'—':typeof v==='number'?num(v):String(v))+'</td>').join('')+'</tr>').join('');
 ex$('ex-more').hidden=rows.length===f.count;ex$('ex-preview-note').textContent=(rows.length<f.count?`已显示 ${rows.length} / ${f.count} 项。`:'')+(exportPreview.missing_numeric_cells?`有 ${exportPreview.missing_numeric_cells} 格暂无数据，文件留空。`:'')+(exportPurpose==='analysis'?'显示最多两位小数，下载保留完整精度。':'')+(exportPreview.empty_groups.length?'无符合条件成员的板块未生成文件：'+exportPreview.empty_groups.join('、'):'');
}
function exportOptionsChanged(){syncExportOptions();invalidateExport();exportTimer=setTimeout(requestExportPreview,180);}
async function requestExportPreview(){
 if(!ex$('export-dialog').open)return;
 if(!exportSession||exportSession.generation!==LIVE_GENERATION){invalidateExport('数据目录已切换，请返回列表重新选择。');return;}
 const fields=[...ex$('ex-fields').querySelectorAll('input:checked')].map(x=>x.value);
 if(exportPurpose==='analysis'&&!fields.length){invalidateExport('勾选需要的字段，预览会自动更新。');return;}
 invalidateExport('正在读取名单…');const request=exportRequest;exportAbort=new AbortController();
 const params={view:exportSession.view,generation:exportSession.generation,...(exportSession.version?{version:exportSession.version}:{}),start:exportSession.start,end:exportSession.end,intraday:exportSession.intraday,purpose:exportPurpose,target:exportTarget,direction:exportTarget==='stocks'?'selected':exportTarget==='boards'?'all':ex$('ex-direction').value,grouping:exportTarget==='members'&&exportSession.boards.length>1?ex$('ex-group').value:'merge',format:exportTarget==='boards'?'names':ex$('ex-format').value,boards:exportSession.boards.map(k=>k.slice(2)).join(','),stocks:exportSession.stocks.map(k=>k.slice(2)).join(','),date:ex$('ex-date').value,fields:fields.join(',')};
 try{
  const response=await fetch('/api/export-preview?'+new URLSearchParams(params),{signal:exportAbort.signal}),d=await response.json();if(request!==exportRequest)return;if(!response.ok){const error=Error(d.error||'名单读取失败');error.retryable=response.status>=500;throw error;}if(d.generation!==exportSession.generation)throw Error('数据目录已变化，请返回列表重选');
  exportPreview=d;exportPreviewLimit=200;ex$('ex-file').innerHTML=d.files.map((f,i)=>`<option value="${i}">${esc(f.name)} · ${f.count}项</option>`).join('');ex$('ex-file').hidden=d.files.length===1;ex$('ex-total').textContent=exportTarget==='boards'?`${d.row_count} 个板块`:d.files.length>1?`${d.files.length} 份名单 · 共 ${d.row_count} 项`:`${d.row_count} 只股票`;
  ex$('ex-preview').hidden=false;ex$('ex-preview').setAttribute('aria-busy','false');ex$('ex-download').disabled=false;ex$('ex-status').textContent=d.source_asof?'已锁定源时刻 '+d.source_asof:exportPurpose==='analysis'?'数值日期 '+d.analysis_date:'';renderExportPreview();
 }catch(e){if(e.name!=='AbortError'&&request===exportRequest){ex$('ex-preview').hidden=true;ex$('ex-status').textContent=e.message;ex$('ex-retry').hidden=e.retryable===false;}}
}
function downloadExport(){
 if(!exportPreview)return;const d=exportPreview.download,bytes=Uint8Array.from(atob(d.base64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:d.mime})),a=document.createElement('a');a.href=url;a.download=d.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);ex$('ex-status').textContent='已下载 · '+d.name;
}
ex$('ex-close').onclick=()=>ex$('export-dialog').close();ex$('export-dialog').addEventListener('close',()=>{clearTimeout(exportTimer);exportAbort?.abort();++exportRequest;});ex$('ex-retry').onclick=requestExportPreview;ex$('ex-download').onclick=downloadExport;ex$('ex-file').onchange=()=>{exportPreviewLimit=200;renderExportPreview();};ex$('ex-more').onclick=()=>{exportPreviewLimit+=200;renderExportPreview();};
for(const id of ['ex-direction','ex-group','ex-format','ex-date'])ex$(id).onchange=exportOptionsChanged;
ex$('ex-fields').onchange=exportOptionsChanged;ex$('ex-analysis').addEventListener('toggle',()=>{if(!ex$('export-dialog').open)return;const purpose=ex$('ex-analysis').open?'analysis':'list';if(purpose!==exportPurpose){exportPurpose=purpose;exportOptionsChanged();}});
document.addEventListener('change',e=>{
 const key=e.target.dataset.exportCheck;
 if(key){researchNotice='';ex$('research-notice').textContent='';cancelQuick(key[0]);if(e.target.checked)EXPORT_SELECTED[key[0]].add(key);else EXPORT_SELECTED[key[0]].delete(key);updateExportSelectionUI();return;}
 const id=e.target.dataset.exportCheckAll;if(id){const list=rankLists.get(id);if(!list)return;researchNotice='';ex$('research-notice').textContent='';cancelQuick(list.kind);for(const r of list.rows){const key=list.kind+':'+r[0];if(e.target.checked)EXPORT_SELECTED[list.kind].add(key);else EXPORT_SELECTED[list.kind].delete(key);}updateExportSelectionUI();}
});
document.addEventListener('click',e=>{
 const quick=e.target.closest('[data-export-quick]');if(quick){const [kind,direction]=quick.dataset.exportQuick.split(':');selectContribution(kind,direction);return;}
 const clear=e.target.closest('[data-export-clear]');if(clear){researchNotice='';ex$('research-notice').textContent='';const kind=clear.dataset.exportClear;cancelQuick(kind);EXPORT_SELECTED[kind].clear();updateExportSelectionUI();return;}
 const target=e.target.closest('[data-ex-target]');if(target&&exportSession?.kind==='b'){exportTarget=target.dataset.exTarget;exportOptionsChanged();}
});
