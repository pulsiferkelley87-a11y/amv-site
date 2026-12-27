/* 小太阳研究台 · 自选、个股反查、名单与指标导出。纯本地渲染，数据来自内嵌归档。 */
(function () {
  'use strict';
  const DATA = window.__SOLAR_INSIGHTS__, S = window.__SOLAR_INSIGHTS_STATE__;
  const $ = (id) => document.getElementById(id);
  if (!DATA || !S) return;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const WATCH_KEY = 'solar.studio.watchlist.v1';
  const watch = { boards: [], stocks: [] };
  try { Object.assign(watch, JSON.parse(localStorage.getItem(WATCH_KEY) || '{}')); } catch (_) {}
  if (!Array.isArray(watch.boards)) watch.boards = []; if (!Array.isArray(watch.stocks)) watch.stocks = [];
  const saveWatch = () => { try { localStorage.setItem(WATCH_KEY, JSON.stringify(watch)); } catch (_) {} };
  function toast(msg) { const t = $('toast'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600); }
  const detail = () => { const m = DATA.modes[S.mode]; return m && m.details ? m.details[S.boardByMode[S.mode]] : null; };
  const board = () => { const m = DATA.modes[S.mode]; return m.boards.find((b) => b.key === S.boardByMode[S.mode]) || m.boards[0]; };
  const value = (v, text) => typeof v === 'number' && Number.isFinite(v) ? text : '—';
  const num = (v, d, suffix) => typeof v === 'number' && Number.isFinite(v) ? (v > 0 ? '+' : '') + v.toFixed(d == null ? 2 : d) + (suffix || '') : '—';
  const header = document.querySelector('.header-inner');
  const tools = document.createElement('div'); tools.className = 'pro-head-tools';
  tools.innerHTML = '<button type="button" id="pro-open-search" title="在已归档的成分股中搜索并反查所属板块">个股反查</button><button type="button" id="pro-open-watch">我的关注 <b>0</b></button>';
  header.insertBefore(tools, $('theme-toggle'));
  const memberHead = document.querySelector('.members-head');
  const exportBtn = document.createElement('button'); exportBtn.type = 'button'; exportBtn.id = 'pro-export-open'; exportBtn.className = 'pro-action-btn'; exportBtn.textContent = '导出名单';
  const watchBtn = document.createElement('button'); watchBtn.type = 'button'; watchBtn.id = 'pro-watch-board'; watchBtn.className = 'pro-action-btn'; watchBtn.textContent = '关注本板块';
  memberHead.appendChild(watchBtn); memberHead.appendChild(exportBtn);
  const modal = document.createElement('div'); modal.id = 'pro-modal'; modal.className = 'pro-modal'; modal.hidden = true;
  modal.innerHTML = '<div class="pro-modal-backdrop" data-pro-close="1"></div><section class="pro-dialog" role="dialog" aria-modal="true" aria-labelledby="pro-modal-title"><header><div><span class="pro-kicker">SOLAR WORKBENCH</span><h2 id="pro-modal-title">研究工具</h2></div><button type="button" class="pro-close" data-pro-close="1" aria-label="关闭">×</button></header><div id="pro-modal-body"></div></section>';
  document.body.appendChild(modal);
  const body = $('pro-modal-body');
  function open(title, html) { $('pro-modal-title').textContent = title; body.innerHTML = html; modal.hidden = false; document.body.classList.add('pro-modal-open'); }
  function close() { modal.hidden = true; document.body.classList.remove('pro-modal-open'); }
  modal.addEventListener('click', (e) => { if (e.target.closest('[data-pro-close]')) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  function updateWatchUI() {
    const n = watch.boards.length + watch.stocks.length, badge = tools.querySelector('#pro-open-watch b'); if (badge) badge.textContent = n;
    document.querySelectorAll('[data-pro-watch-board]').forEach((el) => {
      const on = watch.boards.includes(el.dataset.proWatchBoard); el.textContent = on ? '★' : '☆'; el.classList.toggle('is-on', on);
      el.setAttribute('aria-label', (on ? '取消关注 ' : '关注 ') + el.dataset.proWatchName);
      el.setAttribute('aria-pressed', String(on));
    });
    document.querySelectorAll('[data-pro-watch-stock]').forEach((el) => {
      const on = watch.stocks.includes(el.dataset.proWatchStock); el.textContent = on ? '★' : '☆'; el.classList.toggle('is-on', on);
      el.setAttribute('aria-label', (on ? '取消关注 ' : '关注 ') + el.dataset.proWatchStock);
    });
    const b = board(); watchBtn.textContent = watch.boards.includes(b.key) ? '★ 已关注' : '☆ 关注本板块'; watchBtn.classList.toggle('is-on', watch.boards.includes(b.key));
  }
  function toggleBoard(key, name) {
    const j = watch.boards.indexOf(key); if (j >= 0) watch.boards.splice(j, 1); else watch.boards.push(key);
    saveWatch(); updateWatchUI(); toast(j >= 0 ? '已取消关注 ' + name : '已关注 ' + name);
  }
  function toggleStock(code) { const j = watch.stocks.indexOf(code); if (j >= 0) watch.stocks.splice(j, 1); else watch.stocks.push(code); saveWatch(); updateWatchUI(); }
  function decorateBoards() {
    document.querySelectorAll('#board-list .board-row').forEach((row) => {
      if (row.querySelector(':scope > .pro-star')) return;
      const key = row.dataset.boardKey, name = (row.querySelector('.board-name') || {}).textContent || key;
      const b = document.createElement('span'); b.className = 'pro-star'; b.setAttribute('role', 'button'); b.tabIndex = 0; b.dataset.proWatchBoard = key; b.dataset.proWatchName = name; row.appendChild(b);
    });
    updateWatchUI();
  }
  function decorateMembers() {
    document.querySelectorAll('#member-rows tr').forEach((tr) => {
      const code = (tr.querySelector('.stock-code') || {}).textContent; if (!code) return;
      const cell = tr.querySelector('.name-cell'); if (!cell || cell.querySelector('.pro-member-star')) return;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pro-member-star'; b.dataset.proWatchStock = code; b.title = '关注 ' + code; cell.appendChild(b);
    });
    updateWatchUI();
  }
  $('board-list').addEventListener('click', (e) => { const s = e.target.closest('.pro-star'); if (!s) return; e.preventDefault(); e.stopPropagation(); toggleBoard(s.dataset.proWatchBoard, s.dataset.proWatchName); }, true);
  $('board-list').addEventListener('keydown', (e) => { const s = e.target.closest('.pro-star'); if (!s || (e.key !== 'Enter' && e.key !== ' ')) return; e.preventDefault(); e.stopPropagation(); toggleBoard(s.dataset.proWatchBoard, s.dataset.proWatchName); }, true);
  $('member-rows').addEventListener('click', (e) => { const s = e.target.closest('.pro-member-star'); if (!s) return; e.preventDefault(); e.stopPropagation(); toggleStock(s.dataset.proWatchStock); }, true);
  watchBtn.addEventListener('click', () => { const b = board(); toggleBoard(b.key, b.name); });
  const mo = new MutationObserver(() => { decorateBoards(); decorateMembers(); });
  mo.observe($('board-list'), { childList: true }); mo.observe($('member-rows'), { childList: true });
  decorateBoards(); decorateMembers();
  // 成分股和历史榜单的联合索引，用于散户常见的“这只股票属于哪些板块”反查。
  const stockMap = new Map();
  Object.keys(DATA.modes).forEach((mode) => {
    const m = DATA.modes[mode]; Object.keys(m.details || {}).forEach((bk) => {
      const d = m.details[bk], b = m.boards.find((x) => x.key === bk) || {};
      ((d.stocks && d.stocks.stocks) || []).forEach((s) => {
        const code = String(s.code || s.key || '').split(':').pop(); if (!code) return;
        if (!stockMap.has(code)) stockMap.set(code, { code, name: s.name, hits: [] });
        stockMap.get(code).hits.push({ mode, boardKey: bk, boardName: b.name || bk, boardCode: b.code || '', values: s.values || {} });
      });
    });
  });
  const stockList = Array.from(stockMap.values());
  function openSearch(query) {
    open('个股反查', '<p class="pro-hint">输入名称、六位代码或市场代码，查看它出现在哪些已归档板块，以及各板块中的表现。</p><div class="pro-search-box"><input id="pro-stock-input" type="search" placeholder="例如：北方稀土 / 000831 / 600111" autocomplete="off" aria-label="搜索个股"><span id="pro-stock-total">已索引 ' + stockList.length + ' 只成分股</span></div><div id="pro-stock-results" class="pro-results"></div>');
    const input = $('pro-stock-input'); input.value = query || '';
    const render = () => {
      const q = input.value.trim().toLowerCase().replace(/\s+/g, '');
      if (!q) { $('pro-stock-results').innerHTML = '<div class="pro-empty">输入关键词开始反查。支持简称、六位代码、带后缀代码。</div>'; return; }
      const hits = stockList.filter((s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)).slice(0, 30);
      $('pro-stock-total').textContent = '匹配 ' + hits.length + ' 只 · 已索引 ' + stockList.length + ' 只';
      if (!hits.length) { $('pro-stock-results').innerHTML = '<div class="pro-empty">没有匹配的已归档成分股。可换简称或六位代码。</div>'; return; }
      $('pro-stock-results').innerHTML = hits.map((s) => '<button type="button" class="pro-result" data-pro-stock="' + esc(s.code) + '"><span><strong>' + esc(s.name) + '</strong><small>' + esc(s.code) + '</small></span><em>' + s.hits.length + ' 个板块记录 →</em></button>').join('');
    };
    input.addEventListener('input', render); render(); input.focus();
    $('pro-stock-results').addEventListener('click', (e) => { const b = e.target.closest('[data-pro-stock]'); if (b) openStock(b.dataset.proStock); });
  }
  function openStock(code) {
    const s = stockMap.get(code); if (!s) { openSearch(code); return; }
    const rows = s.hits.map((h) => '<tr><td><b>' + esc(h.boardName) + '</b><small>' + esc(h.boardCode) + '</small></td><td>' + esc(h.mode === 'industry' ? '申万行业' : '概念') + '</td><td class="' + ((h.values.gain || 0) >= 0 ? 'is-up' : 'is-down') + '">' + num(h.values.gain, 2, '%') + '</td><td>' + num(h.values.contribution, 2, '‰') + '</td><td>' + num(h.values.amv, 2, '%') + '</td><td>' + (typeof h.values.flow === 'number' ? num(h.values.flow / 10000, 2, ' 亿') : '—') + '</td></tr>').join('');
    open(s.name + ' · 反查', '<div class="pro-stock-head"><div><span class="pro-code">' + esc(s.code) + '</span><h3>' + esc(s.name) + '</h3></div><button type="button" class="pro-action-btn" data-pro-search-back="1">← 继续搜索</button></div><p class="pro-hint">在 ' + s.hits.length + ' 条已归档板块成分记录中出现。下表是它在该板块观察日的截面数据，单位沿用板块原始口径。</p><div class="pro-table-wrap"><table class="pro-table"><thead><tr><th>所属板块</th><th>分类</th><th>涨幅</th><th>AMV贡献</th><th>AMV涨跌</th><th>主动资金</th></tr></thead><tbody>' + rows + '</tbody></table></div><p class="pro-footnote">当前归档保存了成分股截面，没有逐只股票的完整历史 K 线；这里提供板块归属与截面强弱反查。</p>');
    body.querySelector('[data-pro-search-back]').onclick = () => openSearch(s.code);
  }
  tools.querySelector('#pro-open-search').onclick = () => openSearch('');
  tools.querySelector('#pro-open-watch').onclick = () => {
    let bh = '';
    Object.keys(DATA.modes).forEach((mode) => { const m = DATA.modes[mode]; m.boards.filter((b) => watch.boards.includes(b.key)).forEach((b) => { const f = (b.factors || {}).pricePower; bh += '<button type="button" class="pro-result" data-pro-open-board="' + esc(mode) + '|' + esc(b.key) + '"><span><strong>' + esc(b.name) + '</strong><small>' + esc(b.code) + ' · ' + esc(mode === 'industry' ? '申万行业' : '概念') + '</small></span><em>领先度 ' + (typeof f === 'number' ? f.toFixed(1) : '—') + ' →</em></button>'; }); });
    const sh = watch.stocks.map((code) => { const s = stockMap.get(code); return '<button type="button" class="pro-result" data-pro-stock="' + esc(code) + '"><span><strong>' + esc(s ? s.name : code) + '</strong><small>' + esc(code) + '</small></span><em>查看板块归属 →</em></button>'; }).join('');
    open('我的关注', '<div class="pro-watch-summary"><span>自选板块 <b>' + watch.boards.length + '</b></span><span>自选个股 <b>' + watch.stocks.length + '</b></span><small>保存在当前浏览器，不上传账户信息。</small></div><h3 class="pro-subtitle">板块</h3><div class="pro-results">' + (bh || '<div class="pro-empty">点击榜单左侧的星标，或详情区的「关注本板块」。</div>') + '</div><h3 class="pro-subtitle">个股</h3><div class="pro-results">' + (sh || '<div class="pro-empty">在成分股表格的星标处添加自选。</div>') + '</div>');
  };
  body.addEventListener('click', (e) => {
    const s = e.target.closest('[data-pro-stock]'); if (s) { openStock(s.dataset.proStock); return; }
    const b = e.target.closest('[data-pro-open-board]'); if (b) {
      const [mode, key] = b.dataset.proOpenBoard.split('|'); close();
      const mb = document.querySelector('.mode-switch [data-mode="' + mode + '"]'); if (mb && S.mode !== mode) mb.click();
      const all = document.querySelector('.filter-tabs [data-filter="all"]'); if (all) all.click();
      const row = document.querySelector('#board-list [data-board-key="' + key + '"]'); if (row) { row.click(); toast('已定位到关注的板块'); }
    }
  });
  // 导出：名单 TXT、通达信 EBK、包含截面指标的 CSV。
  function download(name, text, mime) {
    const blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function csvCell(v) { const s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function exportCSV(rows) { return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'; }
  function openExport() {
    const d = detail(); if (!d || !d.stocks || !d.stocks.stocks || !d.stocks.stocks.length) { toast('当前板块没有归档的成分明细，先选跟踪中的板块。'); return; }
    const b = board(), stocks = d.stocks.stocks.slice(), date = DATA.asOf || '2026-12-25';
    open('导出 · ' + b.name, '<div class="pro-export-head"><div><b>' + esc(b.name) + '</b> <small>' + esc(b.code) + ' · ' + esc(date) + ' 收盘</small></div><span id="pro-export-count">' + stocks.length + ' 只成分股</span></div><p class="pro-hint">勾选要导出的成分股，可按名称或代码筛选。TXT 与 EBK 只包含名单，CSV 同时包含截面指标。</p><div class="pro-export-tools"><input id="pro-export-filter" type="search" placeholder="筛选成分股" autocomplete="off"><button type="button" data-export-pick="all">全选</button><button type="button" data-export-pick="none">清空</button></div><div class="pro-check-list" id="pro-check-list"></div><div class="pro-export-foot"><label>文件格式 <select id="pro-export-format"><option value="codes">TXT · 股票代码</option><option value="named">TXT · 名称（代码）</option><option value="ebk">EBK · 通达信板块名单</option><option value="csv">CSV · 成分股完整指标</option><option value="boards">CSV · 全部板块截面</option><option value="watch">TXT · 我的自选名单</option></select></label><button type="button" class="pro-primary" id="pro-export-download">下载文件</button></div>');
    const list = $('pro-check-list'), selected = new Set(stocks.map((s) => s.code || s.key));
    function draw() {
      const q = $('pro-export-filter').value.trim().toLowerCase();
      list.innerHTML = stocks.map((s, i) => ({ s, i, code: s.code || s.key })).filter((x) => !q || x.s.name.toLowerCase().includes(q) || x.code.toLowerCase().replace(/\s+/g, '').includes(q.replace(/\s+/g, ''))).map((x) => '<label><input type="checkbox" data-pro-export-item="' + esc(x.code) + '"' + (selected.has(x.code) ? ' checked' : '') + '><span>' + esc(x.s.name) + '</span><code>' + esc(x.code) + '</code></label>').join('') || '<div class="pro-empty">没有匹配的成分股。</div>';
      $('pro-export-count').textContent = '已选 ' + selected.size + ' / ' + stocks.length + ' 只';
    }
    draw(); $('pro-export-filter').addEventListener('input', draw);
    list.addEventListener('change', (e) => { const c = e.target.closest('[data-pro-export-item]'); if (!c) return; if (c.checked) selected.add(c.dataset.proExportItem); else selected.delete(c.dataset.proExportItem); $('pro-export-count').textContent = '已选 ' + selected.size + ' / ' + stocks.length + ' 只'; });
    body.querySelectorAll('[data-export-pick]').forEach((btn) => btn.onclick = () => { const q = $('pro-export-filter').value.trim().toLowerCase(); if (btn.dataset.exportPick === 'all') stocks.forEach((s) => { const code = s.code || s.key; if (!q || s.name.toLowerCase().includes(q) || code.toLowerCase().includes(q)) selected.add(code); }); else selected.clear(); draw(); });
    $('pro-export-download').onclick = () => {
      const picked = stocks.filter((s) => selected.has(s.code || s.key)), fmt = $('pro-export-format').value;
      if (!picked.length && fmt !== 'boards') { toast('先勾选至少一只成分股。'); return; }
      const rows = picked.map((s) => { const v = s.values || {}; return [s.code || s.key, s.name, v.gain, v.contribution, v.amv, typeof v.flow === 'number' ? v.flow / 10000 : null, v.flowPower]; });
      let name = 'solar-insights-' + date + '-constituents', text = '', mime = 'text/plain';
      if (fmt === 'codes') { name += '.txt'; text = '\ufeff' + picked.map((s) => s.code || s.key).join('\r\n') + '\r\n'; }
      else if (fmt === 'named') { name = 'solar-insights-' + date + '-constituents-named.txt'; text = '\ufeff' + picked.map((s) => s.name + '\t' + (s.code || s.key)).join('\r\n') + '\r\n'; }
      else if (fmt === 'ebk') { name += '.ebk'; text = picked.map((s) => { const code = String(s.code || s.key); return '\r\n' + (/\.SH$/i.test(code) ? '1' : '0') + code.replace(/[^0-9]/g, '').slice(0, 6); }).join(''); mime = 'application/octet-stream'; }
      else if (fmt === 'csv') { name += '.csv'; text = exportCSV([['代码', '名称', '涨幅(%)', 'AMV贡献(‰)', 'AMV涨跌(%)', '主动资金(亿元)', '资金强度(%)']].concat(rows)); mime = 'text/csv'; }
      else if (fmt === 'boards') {
        name = 'solar-insights-' + date + '-boards.csv';
        const mode = DATA.modes[S.mode]; text = exportCSV([['板块代码', '板块名称', '分类', '状态', '涨幅(%)', 'AMV贡献(‰)', 'AMV涨跌(%)', '领先度', '资金量分位', '资金比分位', '相对广度', '权重强弱', '成分数']].concat(mode.boards.map((b) => { const v = b.values || {}, f = b.factors || {}; return [b.code, b.name, mode.label, b.status || '', v.gain, v.contribution, v.amv, f.pricePower, f.flow, f.flowPower, f.breadth, f.size, b.count]; }))); mime = 'text/csv';
      } else {
        name = 'solar-insights-' + date + '-watchlist.txt';
        const codes = new Set(watch.stocks);
        stockList.forEach((s) => { if (watch.boards.includes(s.hits[0].boardKey)) s.hits.forEach((h) => { if (watch.boards.includes(h.boardKey)) codes.add(s.code); }); });
        const members = stocks.filter((s) => watch.boards.includes(b.key)).map((s) => s.code || s.key); members.forEach((c) => codes.add(c));
        if (!codes.size) { toast('自选名单为空：先关注板块或成分股。'); return; }
        text = '\ufeff' + Array.from(codes).join('\r\n') + '\r\n';
      }
      download(name, text, mime); toast('已生成 ' + name); close();
    };
  }
  exportBtn.addEventListener('click', openExport);
  window.__SOLAR_INSIGHTS_WORKBENCH__ = { watch, stockIndex: stockList, exportOpen: openExport, openStock, openSearch, toggleBoard, toggleStock };
})();
