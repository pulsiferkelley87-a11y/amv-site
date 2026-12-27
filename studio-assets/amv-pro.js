/* 小太阳研究台 · AMV 自选与导出中心。全部名单来自本站归档，ZIP/CSV/EBK 均在浏览器本地生成。 */
(function () {
  'use strict';
  const DATA = window.__SOLAR_AMV__, S = window.__SOLAR_AMV_STATE__;
  const $ = (id) => document.getElementById(id);
  if (!DATA || !S) return;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'solar.studio.amv.watch.v1', watch = { boards: [], stocks: [] };
  try { Object.assign(watch, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) {}
  if (!Array.isArray(watch.boards)) watch.boards = []; if (!Array.isArray(watch.stocks)) watch.stocks = [];
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(watch)); } catch (_) {} };
  const P = () => DATA.periods[S.period];
  const periodLabel = (c) => (DATA.periods[c] ? DATA.periods[c].label : c);
  function toast(msg) { const t = $('toast'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2500); }
  const modal = document.createElement('div'); modal.id = 'amv-pro-modal'; modal.className = 'pro-modal'; modal.hidden = true;
  modal.innerHTML = '<div class="pro-modal-backdrop" data-amv-close="1"></div><section class="pro-dialog amv-pro-dialog" role="dialog" aria-modal="true" aria-labelledby="amv-modal-title"><header><div><span class="pro-kicker">SOLAR AMV WORKBENCH</span><h2 id="amv-modal-title">研究工作台</h2></div><button type="button" class="pro-close" data-amv-close="1" aria-label="关闭">×</button></header><div id="amv-modal-body"></div></section>';
  document.body.appendChild(modal);
  const body = $('amv-modal-body');
  function open(title, html) { $('amv-modal-title').textContent = title; body.innerHTML = html; modal.hidden = false; document.body.classList.add('pro-modal-open'); }
  function close() { modal.hidden = true; document.body.classList.remove('pro-modal-open'); }
  modal.addEventListener('click', (e) => { if (e.target.closest('[data-amv-close]')) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  function boardName(key, code) { const b = DATA.periods[code || S.period].boards.find((r) => r.key === key); return b ? b.name : key; }
  function stockName(key) { for (const c of ['1', '3', '5']) { const p = DATA.periods[c]; const r = p.stocks.find((x) => x.key === key); if (r) return r.name; const b = Object.keys(DATA.boardDetails[c] || {}).find((k) => (DATA.boardDetails[c][k] || []).some((m) => m.key === key)); if (b) { const m = DATA.boardDetails[c][b].find((x) => x.key === key); if (m) return m.name; } } return key; }
  function updateBadges() {
    const n = watch.boards.length + watch.stocks.length, b = document.querySelector('#amv-watch-open b'); if (b) b.textContent = n;
    document.querySelectorAll('[data-amv-watch-board]').forEach((el) => { const on = watch.boards.includes(el.dataset.amvWatchBoard); el.textContent = on ? '★' : '☆'; el.classList.toggle('is-on', on); el.setAttribute('aria-pressed', String(on)); el.setAttribute('aria-label', (on ? '取消自选 ' : '加入自选 ') + el.dataset.amvWatchName); });
    document.querySelectorAll('[data-amv-watch-stock]').forEach((el) => { const on = watch.stocks.includes(el.dataset.amvWatchStock); el.textContent = on ? '★' : '☆'; el.classList.toggle('is-on', on); el.setAttribute('aria-label', (on ? '取消自选 ' : '加入自选 ') + stockName(el.dataset.amvWatchStock)); });
  }
  function toggle(kind, key, name) {
    const arr = kind === 'board' ? watch.boards : watch.stocks, j = arr.indexOf(key);
    if (j >= 0) arr.splice(j, 1); else arr.push(key); save(); updateBadges();
    toast((j >= 0 ? '已取消自选 ' : '已加入自选 ') + (name || key));
  }
  function decorate() {
    document.querySelectorAll('#board-list .rank-row').forEach((row) => {
      if (row.querySelector(':scope > .amv-star')) return;
      const s = document.createElement('span'); s.className = 'amv-star'; s.setAttribute('role', 'button'); s.tabIndex = 0; s.dataset.amvWatchBoard = row.dataset.key; s.dataset.amvWatchName = (row.querySelector('.rank-name') || {}).textContent || row.dataset.key; row.appendChild(s);
    });
    document.querySelectorAll('#stock-list .rank-row').forEach((row) => {
      if (row.querySelector(':scope > .amv-star')) return;
      const s = document.createElement('span'); s.className = 'amv-star'; s.setAttribute('role', 'button'); s.tabIndex = 0; s.dataset.amvWatchStock = row.dataset.key; row.appendChild(s);
    });
    updateBadges();
  }
  function handleStar(e) {
    const s = e.target.closest('.amv-star'); if (!s) return false;
    e.preventDefault(); e.stopPropagation();
    if (s.dataset.amvWatchBoard) toggle('board', s.dataset.amvWatchBoard, s.dataset.amvWatchName);
    else if (s.dataset.amvWatchStock) toggle('stock', s.dataset.amvWatchStock, stockName(s.dataset.amvWatchStock));
    return true;
  }
  $('board-list').addEventListener('click', handleStar, true); $('stock-list').addEventListener('click', handleStar, true);
  ['board-list', 'stock-list'].forEach((id) => $(id).addEventListener('keydown', (e) => { const s = e.target.closest('.amv-star'); if (!s || (e.key !== 'Enter' && e.key !== ' ')) return; e.preventDefault(); e.stopPropagation(); handleStar({ target: s }); }, true));
  new MutationObserver(decorate).observe($('board-list'), { childList: true });
  new MutationObserver(decorate).observe($('stock-list'), { childList: true });
  decorate();
  $('amv-watch-open').onclick = () => {
    const bh = watch.boards.map((key) => '<button type="button" class="pro-result" data-amv-open-board="' + esc(key) + '"><span><strong>' + esc(boardName(key, S.period)) + '</strong><small>申万二级 · ' + esc(key) + '</small></span><em>定位 →</em></button>').join('');
    const sh = watch.stocks.map((key) => '<button type="button" class="pro-result" data-amv-open-stock="' + esc(key) + '"><span><strong>' + esc(stockName(key)) + '</strong><small>' + esc(key) + '</small></span><em>查看详情 →</em></button>').join('');
    open('我的自选', '<div class="pro-watch-summary"><span>自选板块 <b>' + watch.boards.length + '</b></span><span>自选个股 <b>' + watch.stocks.length + '</b></span><small>保存在本机浏览器；可随导出中心生成名单。</small></div><h3 class="pro-subtitle">板块</h3><div class="pro-results">' + (bh || '<div class="pro-empty">在板块贡献榜点击 ☆ 即可加入自选。</div>') + '</div><h3 class="pro-subtitle">个股</h3><div class="pro-results">' + (sh || '<div class="pro-empty">在个股贡献榜或完整榜单点击 ☆ 即可加入自选。</div>') + '</div>');
  };
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-amv-open-board]');
    if (b) {
      const key = b.dataset.amvOpenBoard; close(); const all = document.querySelector('[data-board-dir="all"]'); if (all) all.click();
      const row = document.querySelector('#board-list .rank-row[data-key="' + key + '"]'); if (row) { row.click(); toast('已定位自选板块 ' + boardName(key, S.period)); } else toast('该标的在当前周期榜单中');
      return;
    }
    const s = e.target.closest('[data-amv-open-stock]');
    if (s) {
      const key = s.dataset.amvOpenStock, r = P().stocks.find((x) => x.key === key); close();
      const input = $('stock-search'); input.value = r ? r.name : key; input.dispatchEvent(new Event('input', { bubbles: true }));
      const row = document.querySelector('#stock-list .rank-row[data-key="' + key + '"]'); if (row) row.click(); else toast('已填入搜索框，可继续切换周期查看');
    }
  });
  /* ---------- 导出：TXT / EBK / CSV / ZIP ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zipStore(files) {
    const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    files.forEach((f) => {
      const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data), size = data.length;
      const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...name]);
      parts.push(local, data); central.push({ name, crc, size, offset }); offset += local.length + size;
    });
    const cdir = [];
    central.forEach((f) => { const h = new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(f.crc), ...u32(f.size), ...u32(f.size), ...u16(f.name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(f.offset), ...f.name]); cdir.push(h); offset += h.length; });
    const cdSize = cdir.reduce((a, b) => a + b.length, 0), cdOffset = offset - cdSize;
    const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(cdOffset), ...u16(0)]);
    const all = parts.concat(cdir, [end]), out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let p = 0; all.forEach((a) => { out.set(a, p); p += a.length; }); return out;
  }
  function download(name, content, mime) { const blob = new Blob([content], { type: (mime || 'text/plain') + ';charset=utf-8' }), url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 12000); }
  const csvCell = (v) => { const s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = (rows) => '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  const ebkLine = (code) => { const s = String(code || ''), d = s.replace(/[^0-9]/g, '').slice(0, 6); return '\r\n' + (/\.SH$/i.test(s) ? '1' : '0') + d; };
  function membersOf(period, boardKey, direction) {
    const arr = (DATA.boardDetails[period] || {})[boardKey] || [];
    return arr.filter((m) => direction === 'positive' ? m.net > 0 : direction === 'negative' ? m.net < 0 : true);
  }
  function openExport(preset) {
    const selected = new Set(preset && preset.key ? [preset.key] : (S.selectedKind === 'board' && P().boards.some((b) => b.key === S.selectedKey) ? [S.selectedKey] : []));
    open('导出中心', '<div class="amv-export-grid"><div class="amv-export-side"><div class="amv-export-sum"><span>数据日 <b>' + esc(DATA.asOfDate) + '</b></span><span id="amv-exp-count">—</span></div><p class="pro-hint">勾选板块后导出其成分股、板块名称或完整指标。原始归档未生成原站文件，这里在本机即时计算并下载。</p><div class="pro-export-tools"><input id="amv-exp-filter" type="search" placeholder="筛选板块名称 / 代码" autocomplete="off"><button type="button" data-amv-pick="all">全选</button><button type="button" data-amv-pick="none">清空</button></div><div class="pro-check-list amv-check-list" id="amv-exp-list"></div></div><div class="amv-export-options"><h3 class="pro-subtitle">导出设置</h3><label>周期口径 <select id="amv-exp-period"><option value="1">当日</option><option value="3">三日</option><option value="5">五日</option></select></label><label>成分范围 <select id="amv-exp-direction"><option value="all">全部成分股</option><option value="positive">仅正向贡献</option><option value="negative">仅负向贡献</option></select></label><label>文件格式 <select id="amv-exp-format"><option value="codes">TXT · 成分股代码</option><option value="named">TXT · 名称（代码）</option><option value="ebk">EBK · 通达信板块名单</option><option value="csv">CSV · 成分贡献明细</option><option value="boards">TXT · 所选板块名称</option><option value="zip">ZIP · 每个板块一份名单</option><option value="watch">TXT · 我的自选股</option></select></label><div class="amv-export-note">EBK 使用通达信常见市场前缀：沪市 1、深市 0。CSV 含每个板块内的贡献排名与百分点。ZIP 内为各板块单独的 TXT，不混淆代码。</div><button type="button" class="pro-primary" id="amv-exp-download">生成并下载</button><p class="pro-footnote">文件仅包含名单与本站归档的公开行情截面，不含账户或其他私有数据。</p></div></div>');
    const list = $('amv-exp-list'); $('amv-exp-period').value = S.period;
    function draw() {
      const period = $('amv-exp-period').value, q = $('amv-exp-filter').value.trim().toLowerCase(), rows = DATA.periods[period].boards.slice().sort((a, b) => b.net - a.net);
      list.innerHTML = rows.filter((r) => !q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q)).map((r) => '<label title="' + esc(r.name) + '"><input type="checkbox" data-amv-exp-board="' + esc(r.key) + '"' + (selected.has(r.key) ? ' checked' : '') + '><span>' + esc(r.name) + '</span><code>' + (r.net > 0 ? '+' : '') + r.net.toFixed(2) + '%</code></label>').join('') || '<div class="pro-empty">没有匹配的板块。</div>';
      updateCount();
    }
    function updateCount() {
      const period = $('amv-exp-period').value, dir = $('amv-exp-direction').value; let rows = 0;
      selected.forEach((k) => { rows += membersOf(period, k, dir).length; });
      $('amv-exp-count').textContent = '已选 ' + selected.size + ' 个板块 · ' + rows + ' 条成分';
    }
    draw();
    $('amv-exp-filter').addEventListener('input', draw); $('amv-exp-period').addEventListener('change', draw); $('amv-exp-direction').addEventListener('change', updateCount);
    list.addEventListener('change', (e) => { const c = e.target.closest('[data-amv-exp-board]'); if (!c) return; if (c.checked) selected.add(c.dataset.amvExpBoard); else selected.delete(c.dataset.amvExpBoard); updateCount(); });
    body.querySelectorAll('[data-amv-pick]').forEach((b) => b.onclick = () => { if (b.dataset.amvPick === 'none') selected.clear(); else { const period = $('amv-exp-period').value, q = $('amv-exp-filter').value.trim().toLowerCase(); DATA.periods[period].boards.forEach((r) => { if (!q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q)) selected.add(r.key); }); } draw(); });
    $('amv-exp-download').onclick = () => {
      const period = $('amv-exp-period').value, dir = $('amv-exp-direction').value, fmt = $('amv-exp-format').value, date = DATA.asOfDate.replace(/-/g, ''), keys = DATA.periods[period].boards.map((b) => b.key).filter((k) => selected.has(k));
      if (!keys.length && fmt !== 'watch') { toast('先勾选至少一个板块。'); return; }
      const rows = []; keys.forEach((k) => { const b = DATA.periods[period].boards.find((x) => x.key === k); membersOf(period, k, dir).forEach((m) => rows.push({ board: b.name, boardCode: b.code, m })); });
      let name = 'solar-amv-' + date + '-' + period + 'd', content = '', mime = 'text/plain';
      if (fmt === 'codes' || fmt === 'watch') {
        let arr;
        if (fmt === 'watch') { arr = []; watch.stocks.forEach((k) => arr.push({ code: k.split(':').pop(), name: stockName(k), net: 0 })); const seen = new Set(arr.map((x) => x.code)); keys.forEach((k) => membersOf(period, k, dir).forEach((m) => { if (!seen.has(m.code)) { seen.add(m.code); arr.push(m); } })); if (!arr.length) { toast('自选清单为空，先勾选板块或个股星标。'); return; } name += '-watch.txt'; content = '\ufeff' + arr.map((m) => m.code).join('\r\n') + '\r\n'; download(name, content, mime); toast('已生成 ' + name); close(); return; }
        arr = rows; if (!arr.length) { toast('当前范围内没有成分记录。'); return; }
        name += '-members.txt'; content = '\ufeff' + arr.map((x) => x.m.code).join('\r\n') + '\r\n'; download(name, content, mime); toast('已生成 ' + name); close(); return;
      }
      if (fmt === 'named') { name += '-named.txt'; content = '\ufeff' + rows.map((x) => x.m.name + '\t' + x.m.code).join('\r\n') + '\r\n'; }
      else if (fmt === 'boards') { name += '-boards.txt'; content = '\ufeff' + keys.map((k) => { const b = DATA.periods[period].boards.find((x) => x.key === k); return b.name + '\t' + b.code; }).join('\r\n') + '\r\n'; }
      else if (fmt === 'ebk') { if (!rows.length) { toast('当前范围内没有成分记录。'); return; } name += '-members.ebk'; content = rows.map((x) => ebkLine(x.m.code)).join(''); mime = 'application/octet-stream'; }
      else if (fmt === 'csv') { name += '-members.csv'; content = csv([['周期', '板块代码', '板块名称', '股票代码', '股票名称', '成分贡献(%)', '板块内排名']].concat(rows.map((x) => [periodLabel(period), x.boardCode, x.board, x.m.code, x.m.name, x.m.net, x.m.rank]))); mime = 'text/csv'; }
      else if (fmt === 'zip') {
        const files = keys.map((k) => { const b = DATA.periods[period].boards.find((x) => x.key === k), list = membersOf(period, k, dir); return { name: b.code + '.txt', text: '\ufeff' + (dir === 'all' ? list : list).map((m) => m.code + '\t' + m.name).join('\r\n') + '\r\n' }; }).filter((f) => f.text.length > 2);
        if (!files.length) { toast('当前范围内没有成分记录。'); return; } content = zipStore(files); name += '-boards.zip'; mime = 'application/zip';
      } else { toast('当前范围内没有成分记录。'); return; }
      download(name, content, mime); toast('已生成 ' + name); close();
    };
  }
  $('amv-export-open').onclick = () => openExport();
  window.__SOLAR_AMV_PRO__ = { watch, openExport, openWatch: () => $('amv-watch-open').click(), membersOf, zipStore };
})();
