// 验收：版本化日更数据加载、静态回退、带缓存的腾讯按需报价、恢复的原站六个窗口。
import { openPage, sleep } from '../interactive-rebuild/cdp.mjs';
import { signInLocal } from './qa_studio_session.mjs';
import fs from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:8798').replace(/\/$/, '');
const phase = process.argv[3] || 'release';
const out = 'F:/deepseek会话/studio-dark';
const report = { started: new Date().toISOString(), phase, checks: [], errors: [] };
const pass = [], fail = [];
function check(name, ok, detail) {
  const it = { name, ok: !!ok, detail }; report.checks.push(it); (ok ? pass : fail).push(it);
  console.log(ok ? 'PASS' : 'FAIL', name, typeof detail === 'string' ? detail.slice(0, 1100) : JSON.stringify(detail));
}
async function waitFor(p, expr, tries = 300, step = 100) {
  for (let i = 0; i < tries; i++) { try { if (await p.ev(`!!(${expr})`) === true) return true; } catch (_) {} await sleep(step); }
  return false;
}
async function maybeLogin(p) {
  await sleep(650);
  if (await p.ev(`location.pathname.endsWith('/studio-login.html')`)) await signInLocal(p);
}
async function js(page, expr) {
  const raw = await page.ev(`JSON.stringify(${expr})`);
  if (typeof raw !== 'string') throw new Error('browser JSON result unavailable: ' + typeof raw);
  return JSON.parse(raw);
}
const dataRuntime = `(()=>({boot:window.__SOLAR_DATA_BOOT__||null,rt:window.__SOLAR_DATA_RUNTIME__||null,asOf:window.__SOLAR_AMV__?.asOfDate||window.__SOLAR_INSIGHTS__?.asOf||null,resources:performance.getEntriesByType('resource').map(r=>r.name)}))()`;

if (phase === 'terminal') {
  const p = await openPage(`${base}/terminal.html?audit=${Date.now()}`);
 const ok = await waitFor(p, `window.__solarHub && document.querySelectorAll('.topbar button[data-oc]').length===9 && !!window.__solarHub.entry('selfcalc')`);
  const E = x => p.ev(x);
  const init = await js(p, `(()=>{const H=window.__solarHub;return {title:document.title,ok:!!H,current:H?.current?H.current():null,buttons:[...document.querySelectorAll('.topbar button[data-oc]')].map(b=>({key:b.dataset.oc||'',text:b.innerText.trim(),title:b.title})),frames:document.querySelectorAll('iframe').length,links:[...document.querySelectorAll('a')].map(a=>({href:a.getAttribute('href'),target:a.getAttribute('target')||'',rel:a.getAttribute('rel')||'',text:a.innerText||''})),modules:Object.fromEntries((H?.modules||[]).map(k=>[k,Object.assign({},H.entry(k)||{})])),overflow:document.documentElement.scrollWidth-innerWidth}})()`);
  check('launcher keeps all nine module buttons, including self-calc, and has no embedded external iframe', ok && init.frames === 0 && init.buttons.length === 9 && init.buttons.some(b => b.key === 'selfcalc') && init.overflow <= 0, init);
  const ext = ['market', 'cashflow', 'macro', 'research', 'calc', 'simu'];
  check('six previously removed original windows are wired to their intended destinations', ext.every(k => init.modules[k]?.external && init.modules[k].url.startsWith('https://')) && init.modules.market.url === 'https://onechartlab.com/' && init.modules.cashflow.url.endsWith('/cashflow/') && init.modules.macro.url.endsWith('/macro/') && init.modules.research.url === 'https://into.onechartlab.com/' && init.modules.calc.url === 'https://calc.onechartlab.com/' && init.modules.simu.url === 'https://simu.onechartlab.com/', init.modules);
  check('the two self-authored modules stay same-site and historical launcher pages remain reachable', !init.modules.amv.external && !init.modules.insights.external && init.modules.amv.local && init.modules.insights.local && init.modules.amv.url.startsWith('amv.html') && init.modules.insights.url.startsWith('insights.html') && ['chan.html','live.html','all.html','terminal.html'].every(n => init.links.some(x => x.href === n)), {modules:init.modules,links:init.links});
  const checks = [];
  for (const k of ext) {
    await E(`document.querySelector('.topbar button[data-oc="${k}"]').click();true`);
    await sleep(220);
    const r = await js(p, `(()=>({current:window.__solarHub.current(),hash:location.hash,text:document.getElementById('ocGate').innerText,links:[...document.querySelectorAll('#ocGate a')].map(a=>({href:a.href,target:a.target,rel:a.rel,text:a.innerText}))}))()`);
    const target = init.modules[k].url;
    const fallback = r.links.find(a => a.href.replace(/\/$/, '') === target.replace(/\/$/, ''));
    checks.push({ k, current: r.current, hash: r.hash, fallback, blank: fallback?.target === '_blank', safe: (fallback?.rel || '').split(/\s+/).includes('noopener'), textOk: r.text.includes('原站') || r.text.includes('新窗口') || r.text.includes('网页') });
  }
  check('each external module opens its own real link in a new window and shows a visible same-page fallback', checks.every(x => x.current === x.k && x.hash === '#' + x.k && x.fallback && x.blank && x.safe && x.textOk), checks);
  await p.screenshot(`${out}/qa_studio_refresh_terminal_external.png`);
  await E(`document.querySelector('.topbar button[data-oc="insights"]').click();true`);
  await sleep(220);
  const local = await js(p, `(()=>({path:location.pathname,current:window.__solarHub.current(),links:[...document.querySelectorAll('#ocGate a')].map(a=>({href:a.getAttribute('href'),local:a.dataset.openLocal||''})),text:document.getElementById('ocGate').innerText}))()`);
  check('selecting the self-authored insights module shows a real same-site entry card without leaving the launcher', local.path.endsWith('/terminal.html') && local.current === 'insights' && local.links.some(x => x.local === 'insights' && /^insights\.html/.test(x.href)) && /自研/.test(local.text), local);
  await E(`document.querySelector('#ocGate [data-open-local="insights"]').click();true`);
  const navIns = await waitFor(p, `location.pathname.endsWith('/insights.html')`, 120);
  await maybeLogin(p);
  const readyIns = await waitFor(p, `document.documentElement.dataset.studioAccess==='granted' && window.__SOLAR_DATA_BOOT__?.ok && window.__SOLAR_PRO_INSIGHTS__ && window.__SOLAR_INSIGHTS_WORKBENCH__ && document.querySelectorAll('#member-rows tr').length>=5`, 250);
  const landed = await js(p, `(()=>({path:location.pathname,runtime:window.__SOLAR_DATA_RUNTIME__?.source||'',stock:window.__SOLAR_PRO_INSIGHTS__?.stock||null,ready:!!document.querySelector('#member-rows tr'),rows:document.querySelectorAll('#member-rows tr').length}))()`);
  check('opening the launcher entry navigates in the same window and reaches the interactive gated insights workspace', navIns && readyIns && landed.path.endsWith('/insights.html') && landed.ready && landed.runtime !== '' && !landed.stock, landed);
  await p.close();
} else if (phase === 'fallback') {
  const p = await openPage(`${base}/insights.html?fallback=${Date.now()}`);
  await maybeLogin(p);
  const ok = await waitFor(p, `window.__SOLAR_DATA_BOOT__?.ok && window.__SOLAR_PRO_INSIGHTS__ && window.__SOLAR_INSIGHTS_WORKBENCH__ && window.__SOLAR_STOCK_UNIVERSE__ && __SOLAR_PRO_INSIGHTS__.geo?.view?.bars?.length===30`);
  const st = await js(p, dataRuntime);
  check('missing manifest falls back to the checked-in static archive without breaking insights', ok && st.boot.ok && st.rt.source === 'static-fallback' && st.boot.source === 'static-fallback' && st.rt.stockBase.endsWith('/studio-assets/') && st.asOf === '2026-12-25', st);
  const rendered = await js(p, `(()=>({rows:document.querySelectorAll('#member-rows tr').length,boards:document.querySelectorAll('#pro-board-list [data-pro-board]').length,draws:__SOLAR_PRO_INSIGHTS__.draws,errors:window.__SOLAR_DATA_BOOT__,stockLoaded:!!window.__SOLAR_STOCK_KLINES__}))()`);
  check('static fallback renders its boards/members and still lazy-loads no stock archive at startup', rendered.rows >= 5 && rendered.draws >= 1 && !rendered.stockLoaded, rendered);
  await p.close();
  const a = await openPage(`${base}/amv.html?fallback=${Date.now()}`);
  await maybeLogin(a);
  const aok = await waitFor(a, `window.__SOLAR_DATA_BOOT__?.ok && window.__SOLAR_AMV_UI__ && window.__SOLAR_AMV__ && document.querySelectorAll('#board-list .rank-row').length===130`);
  const ast = await js(a, dataRuntime);
  check('AMV has the same static fallback path when no release manifest is served', aok && ast.boot.ok && ast.rt.source === 'static-fallback' && ast.rt.stockBase.endsWith('/studio-assets/') && ast.asOf === '2026-12-25', ast);
  await a.close();
} else {
  const manifest = JSON.parse(fs.readFileSync(`${out}/build/studio-data/manifest.json`, 'utf8'));
  const p = await openPage(`${base}/insights.html?release=${Date.now()}`);
  await maybeLogin(p);
  const ready = await waitFor(p, `window.__SOLAR_DATA_BOOT__?.ok && window.__SOLAR_PRO_INSIGHTS__ && window.__SOLAR_INSIGHTS_WORKBENCH__ && window.__SOLAR_STOCK_UNIVERSE__ && __SOLAR_PRO_INSIGHTS__.geo?.view?.bars?.length===30 && document.querySelectorAll('#member-rows tr').length>=5`);
  const init = await js(p, `(()=>{const rt=window.__SOLAR_DATA_RUNTIME__,ins=window.__SOLAR_INSIGHTS__;return {boot:window.__SOLAR_DATA_BOOT__,rt,asOf:ins.asOf,capturedOn:ins.capturedOn,archiveDate:document.querySelector('.archive-date strong')?.textContent.trim(),latestDate:document.querySelector('.summary-strip .date-value')?.textContent.trim(),footerDate:document.getElementById('snapshot-footer-note')?.textContent||'',modes:Object.fromEntries(Object.entries(ins.modes).map(([k,v])=>[k,{boards:v.boards.length,details:Object.keys(v.details).length,snapshot:v.snapshotId}])),universe:window.__SOLAR_STOCK_UNIVERSE__?.total,universeCaptured:window.__SOLAR_STOCK_UNIVERSE__?.capturedAt,stock:__SOLAR_PRO_INSIGHTS__.stock||null,archiveLoaded:!!window.__SOLAR_STOCK_KLINES__,rows:document.querySelectorAll('#member-rows tr').length,draws:__SOLAR_PRO_INSIGHTS__.draws,resources:performance.getEntriesByType('resource').map(r=>r.name).filter(n=>/data\\.js|data-boot|insights\\.js|workbench/.test(n)),stockAssets:performance.getEntriesByType('resource').map(r=>r.name).filter(n=>n.includes('stock-kline'))}})()`);
  const insightsAsOf = (manifest.asOfBySection && manifest.asOfBySection.insights) || manifest.asOf;
  check('gated insights boots from the latest immutable release with its own dated snapshot', ready && init.boot.ok && init.boot.source === 'release' && init.rt.source === 'release' && init.rt.release === manifest.release && init.rt.asOf === insightsAsOf && init.asOf === insightsAsOf && !!init.capturedOn, { boot: init.boot, release: init.rt.release, sectionAsOf: init.rt.asOf, asOf: init.asOf, capturedOn: init.capturedOn });
  check('visible insights header and footer show the refreshed archive date instead of a hard-coded prior day', init.archiveDate === insightsAsOf + ' 收盘' && init.latestDate === insightsAsOf && init.footerDate.includes('数据为 ' + insightsAsOf + ' 收盘历史快照'), { archiveDate: init.archiveDate, latestDate: init.latestDate, footerDate: init.footerDate, expected: insightsAsOf });
  // Detail coverage follows the watchlist in the authenticated upstream snapshot;
  // board universes remain fixed, while detail counts can be fewer than the full universe.
  check('insights archive is complete and the page renders real members without downloading stock chunks at startup', init.modes.industry.boards === 134 && init.modes.industry.details >= 1 && init.modes.concept.boards === 357 && init.modes.concept.details >= 1 && init.rows >= 5 && init.draws >= 1 && init.universe === 5584 && !init.stock && !init.archiveLoaded && init.stockAssets.length === 0, init);
  check('both data and full-A directory are fetched from the release directory, never the stale asset files', init.resources.some(x => x.includes(`/studio-data/releases/${manifest.release}/insights-data.js`)) && init.resources.some(x => x.includes(`/studio-data/releases/${manifest.release}/stock-universe-data.js`)) && !init.resources.some(x => x.endsWith('/studio-assets/insights-data.js')) && !init.resources.some(x => x.endsWith('/studio-assets/stock-universe-data.js')), init.resources);
  await p.screenshot(`${out}/qa_studio_refresh_insights_release.png`);
  await p.ev(`__SOLAR_PRO_INSIGHTS__.openStock('600519.SH')`, true);
  const aok = await waitFor(p, `!__SOLAR_PRO_INSIGHTS__.stockLoading && __SOLAR_PRO_INSIGHTS__.geo?.view?.key==='stock:600519.SH' && window.__SOLAR_STOCK_KLINES__?.stocks?.['600519.SH']?.bars?.length===250`, 200);
  await sleep(250);
  const arch = await js(p, `(()=>{const P=__SOLAR_PRO_INSIGHTS__,v=P.geo.view,b=v.bars.at(-1),D=__SOLAR_STOCK_KLINES__;return {key:v.key,total:v.total,last:b,adjustment:D.stocks['600519.SH'].adjustment||'qfq',meta:document.getElementById('pro-stock-meta').textContent,assets:performance.getEntriesByType('resource').map(r=>r.name).filter(n=>n.includes('stock-kline'))}})()`);
  check('archived Moutai K-line lazily loads its full release base and one release chunk with correct prices', aok && arch.key === 'stock:600519.SH' && arch.total === 250 && Math.abs(arch.last[6] - 277.27) < .02 && Math.abs(arch.last[4] - 1528.00) < .001 && arch.last[0] === '2026-12-28' && arch.adjustment === 'qfq' && arch.meta.includes('公开行情归档'), arch);
  check('the K-line archive and its chunk both come from the versioned release directory', arch.assets.some(x => x.includes(`/studio-data/releases/${manifest.release}/stock-kline-data.js`)) && arch.assets.some(x => x.includes(`/studio-data/releases/${manifest.release}/stock-kline-part-`)) && !arch.assets.some(x => x.includes('/studio-assets/stock-kline')), arch.assets);
  await p.screenshot(`${out}/qa_studio_refresh_archive_stock.png`);
  await p.ev(`__SOLAR_PRO_INSIGHTS__.leaveStock();true`);
  await waitFor(p, `!__SOLAR_PRO_INSIGHTS__.stock && !__SOLAR_PRO_INSIGHTS__.stockLoading && __SOLAR_PRO_INSIGHTS__.geo?.view?.key.startsWith('industry:')`, 120);
  await p.ev(`__SOLAR_PRO_INSIGHTS__.openStock('000002.SZ')`, true);
  const lok = await waitFor(p, `!__SOLAR_PRO_INSIGHTS__.stockLoading && __SOLAR_PRO_INSIGHTS__.geo?.view?.key==='stock:000002.SZ' && window.__SOLAR_STOCK_KLINES__?.stocks?.['000002.SZ']?.live===true`, 350);
  await sleep(250);
  const live = await js(p, `(()=>{const P=__SOLAR_PRO_INSIGHTS__,v=P.geo.view,b=v.bars.at(-1);return {key:v.key,last:b,total:v.total,meta:document.getElementById('pro-stock-meta').textContent,toast:document.getElementById('toast').innerText,responses:(window.__qaNet||[]).slice(),urls:performance.getEntriesByType('resource').map(r=>r.name).filter(n=>n.includes('proxy.finance.qq.com'))}})()`);
  check('non-archived stocks still use the real on-demand Tencent feed after the endpoint change', lok && live.key === 'stock:000002.SZ' && live.total === 250 && live.last[0] === '2026-12-28' && Math.abs(live.last[4] - 2.45) < .001 && Math.abs(live.last[6] - 19923.62) < .02 && live.meta.includes('按需查询（腾讯）'), live);
  check('live fetch used the cache-capable finance.qq.com endpoint which returns the observed quote', live.urls.some(x => x.includes('proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get')), live.urls);
  await p.screenshot(`${out}/qa_studio_refresh_live_stock.png`);
  report.network = { insights: p.responsesAll.filter(x => /proxy\.finance\.qq\.com|studio-data\/manifest/.test(x.url || '')).map(x => ({ status: x.status, url: x.url })) };
  const errs = [...p.errors].filter(x => !/favicon|Failed to load resource.*404/.test(String(x)));
  check('no uncaught browser errors during versioned insights and stock interactions', errs.length === 0, errs);
  await p.close();

  const a = await openPage(`${base}/amv.html?release=${Date.now()}`);
  await maybeLogin(a);
  const aok2 = await waitFor(a, `window.__SOLAR_DATA_BOOT__?.ok && window.__SOLAR_AMV_UI__ && window.__SOLAR_AMV__ && window.__SOLAR_DATA_RUNTIME__?.release && document.querySelectorAll('#board-list .rank-row').length===130`);
  await sleep(330);
  const amv = await js(a, `(()=>{const A=__SOLAR_AMV__,rt=__SOLAR_DATA_RUNTIME__;return {boot:__SOLAR_DATA_BOOT__,release:rt.release,asOf:A.asOfDate,capturedOn:A.capturedOn,archive:A.archive,archiveDate:document.getElementById('archive-date')?.textContent.trim(),cutoff:document.getElementById('data-cutoff')?.textContent.trim(),footerDate:document.getElementById('snapshot-footer-note')?.textContent.trim()||'',rows:document.querySelectorAll('#board-list .rank-row').length,legend:document.querySelectorAll('#contrib-legend button').length,detail:document.getElementById('detail-name').innerText,detailNet:document.getElementById('detail-net').innerText,head:document.getElementById('head-change').innerText,leader:document.getElementById('head-leader').innerText,periods:Object.fromEntries(Object.entries(A.periods).map(([k,v])=>[k,{pts:v.curve.points.length,anchor:v.curve.anchor,last:v.curve.points.at(-1),change:v.marketChange,boards:v.boards.length,stocks:v.stockTotal,top:v.boards[0].name,net:v.boards[0].net}])),compacts:Object.keys(A.compacts).length,boardDetails:Object.fromEntries(Object.entries(A.boardDetails).map(([k,v])=>[k,Object.keys(v).length])),detailArrays:Object.values(A.boardDetails).every(v=>Object.values(v).every(Array.isArray)),detailMembers:A.detail.members.length,detailTop:A.detail.members[0],resources:performance.getEntriesByType('resource').map(r=>r.name).filter(n=>n.includes('amv-data'))}})()`);
  const amvAsOf = (manifest.asOfBySection && manifest.asOfBySection.amv) || manifest.asOf;
  check('gated AMV boots the same immutable release and renders the complete dashboard', aok2 && amv.boot.source === 'release' && amv.release === manifest.release && amv.asOf === amvAsOf && !!amv.capturedOn && amv.rows === 130 && amv.legend === 10 && amv.detailMembers >= 2 && amv.compacts === manifest.stats.amvCompacts && amv.boardDetails['1'] === 130 && amv.boardDetails['3'] === 130 && amv.boardDetails['5'] === 130 && amv.detailArrays === true, amv);
  check('visible AMV archive pill, data cutoff and footer follow the refreshed release date', amv.archiveDate === amvAsOf && amv.cutoff === amvAsOf + ' 15:00' && amv.footerDate.includes('数据为 ' + amvAsOf + ' 收盘后的真实归档'), { archiveDate: amv.archiveDate, cutoff: amv.cutoff, footerDate: amv.footerDate, expected: amvAsOf + ' 15:00' });
  const p1 = amv.periods['1'];
  const signedPct = n => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(2) + '%';
  check('AMV headline, detail and first-ranked member agree with the period-one snapshot', amv.head === '−' + Math.abs(p1.change).toFixed(2) + '%' && amv.leader === p1.top && amv.detail === p1.top && amv.detailNet === signedPct(p1.net) && !!amv.detailTop.code && Number.isFinite(amv.detailTop.net), { head: amv.head, leader: amv.leader, detail: amv.detail, net: amv.detailNet, top: amv.detailTop, period1: p1 });
  check('each 1/3/5-day period has its own real curve, anchor, market change and contributor ranking', ['1', '3', '5'].every(k => amv.periods[k].pts >= 240 && Array.isArray(amv.periods[k].anchor) && amv.periods[k].anchor[1] > 0 && Number.isFinite(amv.periods[k].change) && amv.periods[k].top && amv.periods[k].boards === 130 && amv.periods[k].stocks > 5000) && new Set(['1', '3', '5'].map(k => amv.periods[k].anchor[0])).size === 3 && new Set(['1', '3', '5'].map(k => amv.periods[k].pts)).size === 3 && amv.periods['1'].last[1] === amv.periods['1'].change, amv.periods);
  check('AMV reads the dynamic AMV archive only and has no horizontal overflow', amv.resources.some(x => x.includes(`/studio-data/releases/${manifest.release}/amv-data.js`)) && !amv.resources.some(x => x.endsWith('/studio-assets/amv-data.js')) && await a.ev(`document.documentElement.scrollWidth-innerWidth<=0`), amv.resources);
  await a.screenshot(`${out}/qa_studio_refresh_amv_release.png`);
  const aerr = [...a.errors].filter(x => !/favicon|Failed to load resource.*404/.test(String(x)));
  check('no uncaught browser errors on the versioned AMV dashboard', aerr.length === 0, aerr);
  await a.close();
}
report.pass = pass.length; report.fail = fail.length; report.finished = new Date().toISOString();
fs.writeFileSync(`${out}/qa_studio_refresh_${phase}_report.json`, JSON.stringify(report, null, 2));
console.log(`RESULT studio-refresh-${phase} passed=${pass.length} failed=${fail.length}`);
process.exitCode = fail.length ? 1 : 0;
