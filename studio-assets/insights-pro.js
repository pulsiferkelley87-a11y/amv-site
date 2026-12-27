/* 小太阳研究台 · 板块洞察专业工作区
 * 自研 Canvas 图表叠加层：多指标、十字光标、绘图工具与本地保存。
 * 只读取本站快照；不加载远程脚本或资源。
 */
(function () {
  'use strict';
  const DATA = window.__SOLAR_INSIGHTS__;
  const S = window.__SOLAR_INSIGHTS_STATE__;
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  if (!DATA || !S) return;
  const FINITE = (v) => typeof v === 'number' && Number.isFinite(v);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const STORE = 'solar.studio.drawings.v1';
  const HIDDEN_STORE = 'solar.studio.seriesHidden.v1';
  const PRO = {
    mode: 'pro', main: 'ma', subs: ['jrs3', 'amv'], tool: 'select',
   drawings: {}, hidden: {}, selected: null, draft: null, hover: null, undo: [], geo: null, drag: null,
   engine: 'solar-pro-canvas-v1', draws: 0, lastBoard: '',
   stock: null, view: null, pan: null, pinch: null, pointers: new Map(), boardPrefs: null, stockLoading: ''
  };
  try { PRO.drawings = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (_) { PRO.drawings = {}; }
  try { const h = JSON.parse(localStorage.getItem(HIDDEN_STORE) || '{}'); PRO.hidden = h && typeof h === 'object' && !Array.isArray(h) ? h : {}; } catch (_) { PRO.hidden = {}; }
  window.__SOLAR_PRO_INSIGHTS__ = PRO;
  const baseCanvas = $('main-chart');
  const stage = $('chart-stage');
  if (!baseCanvas || !stage) return;
  const overlay = document.createElement('canvas');
  overlay.id = 'pro-chart';
  overlay.className = 'pro-chart';
  overlay.tabIndex = 0;
  overlay.hidden = true;
  overlay.setAttribute('role', 'img');
  overlay.setAttribute('aria-label', '专业自研图表，可用鼠标查看指标，按 Delete 删除选中画线');
  const proTip = document.createElement('div');
  proTip.id = 'pro-tip';
  proTip.className = 'chart-tip pro-tip';
  proTip.hidden = true;
  stage.appendChild(overlay);
  stage.appendChild(proTip);

  const MAIN = [
    ['ma', 'MA'], ['bbi', 'BBI'], ['ema', 'EMA'], ['boll', 'BOLL'],
    ['dual', '双均线'], ['vwma', 'VWMA']
  ];
  const SUBS = [
    ['amv', 'AMV'], ['jrs3', 'JRS3'], ['macd', 'MACD'], ['kdj', 'KDJ'],
    ['rsi', 'RSI'], ['vol', 'VOL'], ['mom', '动能(自算)']
  ];
  const TOOLS = [
    ['select', '选择'], ['trend', '趋势线段'], ['ray', '射线'], ['extline', '延伸直线'],
    ['rayh', '水平射线'], ['hline', '标价横线'], ['vline', '垂直线'], ['rect', '矩形'],
    ['arrow', '箭头'], ['measure', '测量线'], ['fib', '斐波那契回撤'], ['text', '文字'],
    ['regression', '回归趋势'], ['pattern', 'K线形态'], ['keyk', '关键K标注'], ['position', '开仓计算']
  ];
  const toolbar = document.createElement('div');
  toolbar.className = 'pro-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', '专业图表工具');
  let html = '<div class="pro-row"><span class="pro-label">主图</span><div class="pro-btns">';
  MAIN.forEach((x) => { html += '<button type="button" data-pro-main="' + x[0] + '">' + x[1] + '</button>'; });
  html += '<button type="button" class="pro-reset" data-pro-basic="1" title="返回轻量标准视图">标准视图</button></div></div>';
  html += '<div class="pro-row"><span class="pro-label">副图</span><div class="pro-btns">';
  SUBS.forEach((x) => { html += '<button type="button" data-pro-sub="' + x[0] + '">' + x[1] + '</button>'; });
  html += '</div></div><div class="pro-row"><span class="pro-label">画线</span><div class="pro-btns">';
  TOOLS.forEach((x) => { html += '<button type="button" data-pro-tool="' + x[0] + '">' + x[1] + '</button>'; });
  html += '<span class="pro-divider"></span><button type="button" data-pro-action="undo" title="撤销上一条画线">撤销</button>'
    + '<button type="button" data-pro-action="delete" title="删除选中的画线">删除</button>'
    + '<button type="button" data-pro-action="clear" title="清空当前板块的画线">清空</button></div></div>';
  html += '<div class="pro-row pro-zoom-row"><span class="pro-label">K线缩放</span><div class="pro-btns pro-zoom" role="group" aria-label="K线缩放与平移">'
    + '<button type="button" data-pro-zoom="out" aria-label="缩小K线，显示更多交易日">− 缩小</button>'
    + '<output id="pro-zoom-readout" aria-live="polite">—</output>'
    + '<button type="button" data-pro-zoom="in" aria-label="放大K线，显示更少交易日">＋ 放大</button>'
    + '<button type="button" data-pro-zoom="reset" title="回到当前板块/个股的默认区间">复位</button>'
    + '<span class="pro-zoom-hint">滚轮或双指缩放 · 空白处拖动平移</span></div></div>';
  html += '<div id="pro-drawing-settings" class="pro-drawing-settings" hidden></div>';
  toolbar.innerHTML = html;
  const chartTop = stage.closest('.chart-card').querySelector('.chart-top');
  chartTop.insertAdjacentElement('afterend', toolbar);
  const legend = document.createElement('div');
  legend.id = 'pro-legend';
  legend.className = 'pro-legend';
  legend.setAttribute('role', 'group');
  legend.setAttribute('aria-label', '图例显示与隐藏');
  toolbar.insertAdjacentElement('afterend', legend);
  const stockBar = document.createElement('div');
  stockBar.id = 'pro-stock-context';
  stockBar.className = 'pro-stock-context';
  stockBar.hidden = true;
  stockBar.innerHTML = '<button type="button" class="pro-stock-back" data-pro-stock-back>← 返回板块</button>'
    + '<div class="pro-stock-identity"><span class="pro-stock-kicker">个股日K</span><strong id="pro-stock-name"></strong><code id="pro-stock-code"></code></div>'
    + '<span id="pro-stock-meta" class="pro-stock-meta"></span>'
    + '<span id="pro-stock-quote" class="pro-stock-quote"></span>';
  chartTop.insertAdjacentElement('afterend', stockBar);

  function isHidden(id) { return PRO.hidden[id] === true; }
  function saveHidden() { try { localStorage.setItem(HIDDEN_STORE, JSON.stringify(PRO.hidden)); } catch (_) {} }
  function subPrefix(key) {
    return ({ amv: 'AMV', jrs3: 'JRS3', macd: 'MACD', kdj: 'KDJ', rsi: 'RSI', vol: '量能均线', mom: '自算动能' })[key] || key;
  }
  function legendEntries() {
    const c = colors(), entries = [];
    mainDefs().forEach((d) => entries.push({ id: 'main:' + d[0], label: d[0], color: d[1], kind: '主图' }));
    entries.push({ id: 'vol:BARS', label: '成交量', color: c.up, kind: '成交量' });
    activeSubs().forEach((key) => {
      const def = subDefs(key), prefix = subPrefix(key);
      if (key === 'amv') entries.push({ id: 'sub:amv:hist', label: prefix + ' · 活跃柱', color: c.up, kind: '副图' });
      if (key === 'macd') entries.push({ id: 'sub:macd:MACD', label: prefix + ' · 柱', color: c.up, kind: '副图' });
      def.series.forEach((s) => entries.push({ id: 'sub:' + key + ':' + s[0], label: prefix + ' · ' + s[0], color: s[1], kind: '副图' }));
    });
    return entries;
  }
  function renderLegend() {
    legend.innerHTML = '';
    legendEntries().forEach((entry) => {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.proSeries = entry.id; b.title = (isHidden(entry.id) ? '显示 ' : '隐藏 ') + entry.label;
      b.setAttribute('aria-pressed', String(!isHidden(entry.id)));
      b.classList.toggle('is-off', isHidden(entry.id));
      const dot = document.createElement('i'); dot.style.background = entry.color; b.appendChild(dot);
      b.appendChild(document.createTextNode(entry.label));
      legend.appendChild(b);
    });
    const reset = document.createElement('button');
    reset.type = 'button'; reset.className = 'pro-legend-reset'; reset.textContent = '全部显示'; reset.hidden = !legendEntries().some((e) => isHidden(e.id));
    legend.appendChild(reset);
  }

  function syncButtons() {
    toolbar.querySelectorAll('[data-pro-main]').forEach((b) => {
      const on = b.dataset.proMain === PRO.main && PRO.mode === 'pro';
      b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on);
    });
    toolbar.querySelectorAll('[data-pro-sub]').forEach((b) => {
      const disallowed = !!PRO.stock && b.dataset.proSub === 'amv';
      const on = PRO.subs.includes(b.dataset.proSub) && !disallowed;
      b.disabled = disallowed;
      b.title = disallowed ? '个股日K不含板块活跃度 AMV' : '';
      b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on && PRO.mode === 'pro');
    });
    toolbar.querySelectorAll('[data-pro-tool]').forEach((b) => {
      const on = b.dataset.proTool === PRO.tool;
      b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on);
    });
    toolbar.classList.toggle('is-pro', PRO.mode === 'pro');
    const basic = toolbar.querySelector('[data-pro-basic]');
    if (basic) basic.classList.toggle('active', PRO.mode === 'basic');
    toolbar.querySelectorAll('[data-pro-action=delete]').forEach((b) => { b.disabled = !PRO.selected; });
    overlay.classList.toggle('drawing', PRO.tool !== 'select');
    renderLegend();
    renderSettings();
  }
  /* ---------- optional individual-stock context (lazy local archive) ---------- */
  const STOCK_FILE = 'stock-kline-data.js';
  const stockArchiveBase = () => (window.__SOLAR_DATA_RUNTIME__ && window.__SOLAR_DATA_RUNTIME__.stockBase) || 'studio-assets/';
  const QUOTE_ENDPOINT = 'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get';
  const liveRequests = new Map();
  const stockLines = {};
  function stockPack() { return PRO.stock && window.__SOLAR_STOCK_KLINES__ && window.__SOLAR_STOCK_KLINES__.stocks ? window.__SOLAR_STOCK_KLINES__.stocks[PRO.stock] || null : null; }
  function arrayMean(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function calculateStockLines(bars) {
    const n = bars.length, close = bars.map((b) => b[4]), out = {};
    const rolling = (N, src) => {
      const a = new Array(n).fill(null); let sum = 0;
      for (let i = 0; i < n; i++) { sum += src[i]; if (i >= N) sum -= src[i - N]; if (i >= N - 1) a[i] = sum / N; }
      return a;
    };
    const ema = (N, src) => {
      const a = new Array(n).fill(null), alpha = 2 / (N + 1); let prev = null;
      for (let i = 0; i < n; i++) { if (!FINITE(src[i])) continue; prev = prev == null ? src[i] : src[i] * alpha + prev * (1 - alpha); a[i] = prev; }
      return a;
    };
    const ma5 = rolling(5, close), ma10 = rolling(10, close), ma20 = rolling(20, close);
    out.MA5 = ma5; out.MA10 = ma10; out.MA20 = ma20;
    out.EMA12 = ema(12, close); out.EMA50 = ema(50, close);
    const ma3 = rolling(3, close), ma6 = rolling(6, close), ma12 = rolling(12, close), ma24 = rolling(24, close);
    out.BBI = close.map((_, i) => [ma3[i], ma6[i], ma12[i], ma24[i]].every(FINITE) ? (ma3[i] + ma6[i] + ma12[i] + ma24[i]) / 4 : null);
    out.BOLL_MID = ma20.slice();
    out.BOLL_UP = new Array(n).fill(null); out.BOLL_DOWN = new Array(n).fill(null);
    for (let i = 19; i < n; i++) {
      let v = 0; for (let j = i - 19; j <= i; j++) v += Math.pow(close[j] - ma20[i], 2);
      const sd = Math.sqrt(v / 20); out.BOLL_UP[i] = ma20[i] + 2 * sd; out.BOLL_DOWN[i] = ma20[i] - 2 * sd;
    }
    const vol = bars.map((b) => FINITE(b[6]) ? b[6] : 0);
    out.VWMA20 = new Array(n).fill(null);
    for (let i = 19; i < n; i++) { let pv = 0, vv = 0; for (let j = i - 19; j <= i; j++) { pv += close[j] * vol[j]; vv += vol[j]; } out.VWMA20[i] = vv ? pv / vv : null; }
    out.VOL_MA5 = rolling(5, vol); out.VOL_MA10 = rolling(10, vol);
    const e12 = ema(12, close), e26 = ema(26, close);
    out.DIF = close.map((_, i) => e12[i] == null || e26[i] == null ? null : e12[i] - e26[i]);
    out.DEA = new Array(n).fill(null);
    let prevDea = null; for (let i = 0; i < n; i++) { if (!FINITE(out.DIF[i])) continue; prevDea = prevDea == null ? out.DIF[i] : out.DIF[i] * .2 + prevDea * .8; out.DEA[i] = prevDea; }
    out.MACD = out.DIF.map((v, i) => FINITE(v) && FINITE(out.DEA[i]) ? 2 * (v - out.DEA[i]) : null);
    out.K = new Array(n).fill(null); out.D = new Array(n).fill(null); out.J = new Array(n).fill(null);
    let k = 50, d = 50;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 8); let hi = -Infinity, lo = Infinity;
      for (let j = a; j <= i; j++) { hi = Math.max(hi, bars[j][2]); lo = Math.min(lo, bars[j][3]); }
      const rsv = hi === lo ? 50 : (close[i] - lo) / (hi - lo) * 100;
      k = k * 2 / 3 + rsv / 3; d = d * 2 / 3 + k / 3; out.K[i] = k; out.D[i] = d; out.J[i] = 3 * k - 2 * d;
    }
    const rsi = (N) => {
      const a = new Array(n).fill(null); let au = 0, ad = 0;
      for (let i = 1; i < n; i++) { const delta = close[i] - close[i - 1]; au = (au * (N - 1) + Math.max(delta, 0)) / N; ad = (ad * (N - 1) + Math.max(-delta, 0)) / N; a[i] = au + ad ? au / (au + ad) * 100 : 50; }
      return a;
    };
    out.RSI3 = rsi(3); out.RSI6 = rsi(6); out.RSI12 = rsi(12); out.RSI24 = rsi(24);
    out.MOM10 = close.map((v, i) => i >= 10 && close[i - 10] ? (v - close[i - 10]) / Math.abs(close[i - 10]) * 100 : null);
    return out;
  }
  function stockDetail() {
    const pack = stockPack(), src = window.__SOLAR_STOCK_KLINES__; if (!pack || !src) return null;
    const bars = pack.bars.map((r) => [src.dates[r[0]], r[1], r[2], r[3], r[4], r[6], r[5], 1]);
    if (!stockLines[PRO.stock]) stockLines[PRO.stock] = calculateStockLines(bars);
    return { name: pack.name, code: PRO.stock, key: 'stock:' + PRO.stock, stock: true, adjustment: pack.adjustment === 'raw' ? 'raw' : 'qfq', chart: { asof: src.asOf, volumeUnit: '万股', bars, lines: stockLines[PRO.stock] } };
  }
  function detail() {
    if (PRO.stock) return stockDetail();
    const m = DATA.modes[S.mode];
    return m && m.details ? m.details[S.boardByMode[S.mode]] || null : null;
  }
  const stockTitle = $('chart-title'), stockSub = $('chart-sub'), stockNote = $('chart-note');
  const boardTitleText = stockTitle ? stockTitle.textContent : '', boardNoteText = stockNote ? stockNote.textContent : '';
  const stockScriptPromises = new Map();
  function loadStockScript(src, ready) {
    if (stockScriptPromises.has(src)) return stockScriptPromises.get(src);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => ready() ? resolve() : reject(new Error('个股K线档案为空'));
      s.onerror = () => { s.remove(); reject(new Error('个股K线档案加载失败')); };
      document.head.appendChild(s);
    }).catch((err) => { stockScriptPromises.delete(src); throw err; });
    stockScriptPromises.set(src, p); return p;
  }
  function quoteSymbol(code) {
    const m = /^(\d{6})\.(SH|SZ|BJ)$/.exec(String(code || ''));
    return m ? m[2].toLowerCase() + m[1] : '';
  }
  function quoteName(code) {
    const u = window.__SOLAR_STOCK_UNIVERSE__;
    if (u && Array.isArray(u.stocks)) {
      const row = u.stocks.find((x) => Array.isArray(x) && x[0] === code);
      if (row && row[1]) return String(row[1]);
    }
    return code;
  }
  function parseTencentQuote(payload, sym, code, src) {
    const node = payload && payload.data ? payload.data[sym] : null;
    const series = node && Array.isArray(node.qfqday) && node.qfqday.length ? 'qfqday'
      : node && Array.isArray(node.day) && node.day.length ? 'day' : '';
    if (!series) throw new Error('公开行情源暂无该证券日K（可能停牌、尚未上市或该市场暂不支持）');
    const rows = node[series], dateIndex = new Map(src.dates.map((d, i) => [d, i]));
    const bars = [], seen = new Set();
    let prev = null;
    const isStar = /^68[89]/.test(String(code).slice(0, 6));
    rows.forEach((p) => {
      if (!Array.isArray(p) || p.length < 6 || !/^\d{4}-\d{2}-\d{2}$/.test(p[0])) return;
      const date = p[0], o = Number(p[1]), c = Number(p[2]), h = Number(p[3]), l = Number(p[4]), rawVol = Number(p[5]);
      if (![o, c, h, l, rawVol].every(Number.isFinite) || Math.min(o, c, h, l) <= 0 || rawVol < 0 || h < Math.max(o, c) - 1e-5 || l > Math.min(o, c) + 1e-5) {
        if (Number.isFinite(c) && c > 0) prev = c;
        return;
      }
      // Tencent reports STAR-market volume in shares. Convert to lots first,
      // then to the archive's canonical 10,000-share unit ("万股").
      const lots = isStar ? rawVol / 100 : rawVol;
      const pct = prev && prev > 0 ? (c / prev - 1) * 100 : 0;
      prev = c;
      const di = dateIndex.get(date);
      if (di === undefined || seen.has(di)) return;
      seen.add(di);
      const r2 = (v) => Number(v.toFixed(2));
      bars.push([di, r2(o), r2(h), r2(l), r2(c), r2(lots / 100), r2(pct)]);
    });
    bars.sort((a, b) => a[0] - b[0]);
    if (!bars.length) throw new Error('公开行情源返回的日K与当前归档交易日没有重叠');
    return { bars, series };
  }
  function loadLiveStock(code, src) {
    const sym = quoteSymbol(code);
    if (!sym) return Promise.reject(new Error('证券代码格式不支持按需行情'));
    if (liveRequests.has(code)) return liveRequests.get(code);
    const param = sym + ',day,' + (src.dates && src.dates[0] || '2025-12-01') + ',' + (src.asOf || '2026-12-25') + ',400,qfq';
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 15000) : 0;
    const p = fetch(QUOTE_ENDPOINT + '?param=' + encodeURIComponent(param), { method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store', signal: controller ? controller.signal : undefined })
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((payload) => {
        if (payload && payload.code !== undefined && payload.code !== 0) throw new Error('行情源返回状态 ' + payload.code);
        const parsed = parseTencentQuote(payload, sym, code, src);
        const entry = { name: quoteName(code), bars: parsed.bars, live: true, provider: 'tencent', fetchedAt: new Date().toISOString() };
        if (parsed.series === 'day') entry.adjustment = 'raw';
        src.stocks[code] = entry;
        return entry;
      })
      .catch((err) => {
        const reason = err && err.name === 'AbortError' ? '公开行情请求超时，请稍后重试' : (err && err.message ? err.message : '公开行情请求失败');
        throw new Error(reason);
      })
      .finally(() => { if (timer) window.clearTimeout(timer); liveRequests.delete(code); });
    liveRequests.set(code, p);
    return p;
  }
  function loadStockArchive(code) {
    const baseReady = () => !!(window.__SOLAR_STOCK_KLINES__ && window.__SOLAR_STOCK_KLINES__.stocks && window.__SOLAR_STOCK_KLINES__.index);
    return loadStockScript(stockArchiveBase() + STOCK_FILE, baseReady).then(() => {
      const src = window.__SOLAR_STOCK_KLINES__, meta = src && src.index ? src.index[code] : null;
      if (src.stocks[code]) return src;
      if (meta) {
        const part = 'stock-kline-part-' + String(meta[0]).padStart(2, '0') + '.js';
        return loadStockScript(stockArchiveBase() + part, () => !!(window.__SOLAR_STOCK_KLINES__ && window.__SOLAR_STOCK_KLINES__.stocks[code])).then(() => {
          if (!window.__SOLAR_STOCK_KLINES__.stocks[code]) throw new Error('个股K线分片缺失该证券');
          return window.__SOLAR_STOCK_KLINES__;
        });
      }
      // The lightweight self-hosted archive covers archived constituents only.
      // Other A-share listings are resolved from the public quote feed on demand
      // and kept in memory, so browsing the 5,584-name directory stays light.
      return loadLiveStock(code, src).then(() => src);
    });
  }
  function syncStockContext() {
    const d = stockDetail();
    if (!PRO.stock || !d) { if (!PRO.stock) stockBar.hidden = true; return; }
    const bars = d.chart.bars, last = bars[bars.length - 1], src = window.__SOLAR_STOCK_KLINES__;
    stockBar.hidden = false;
    const sn = $('pro-stock-name'), sc = $('pro-stock-code'), sm = $('pro-stock-meta'), sq = $('pro-stock-quote');
    if (sn) sn.textContent = d.name; if (sc) sc.textContent = d.code;
    const adj = d.adjustment === 'raw' ? '未复权' : '前复权';
    const live = !!(src && src.stocks && src.stocks[d.code] && src.stocks[d.code].live);
    if (sm) {
      sm.textContent = (live ? '公开行情按需查询（腾讯）' : '公开行情归档') + ' · ' + adj + ' · ' + bars.length + ' 根 · ' + bars[0][0] + ' 至 ' + last[0];
      sm.title = live ? '腾讯公开日K接口，仅在打开该证券时按需查询；数据截至 ' + last[0] : (src && src.source ? src.source : '公开日K接口');
    }
    if (sq) {
      const pct = Number(last[5]) || 0;
      sq.textContent = '收盘 ' + last[4].toFixed(2) + '  ' + (pct > 0 ? '+' : '') + pct.toFixed(2) + '%';
      sq.classList.toggle('is-up', pct > 0); sq.classList.toggle('is-down', pct < 0);
    }
    if (stockTitle) stockTitle.textContent = d.name + ' · 个股日K';
    if (stockSub) stockSub.textContent = d.name + ' ' + d.code + ' · 日K · ' + adj + ' · ' + bars.length + ' 个交易日';
    if (stockNote) stockNote.textContent = live ? '个股日K为打开证券时按需读取的公开行情，与板块指数分别展示；成交量单位万股。' : '个股日K为自选公开行情归档，与板块指数分别展示；成交量单位万股。';
  }
  async function openStock(code) {
    if (!code || typeof code !== 'string') return false;
    if (PRO.stock === code && stockPack()) { stage.scrollIntoView({ behavior: 'smooth', block: 'center' }); return true; }
    const switchingStock = !!PRO.stock;
    if (!switchingStock) PRO.boardPrefs = { main: PRO.main, subs: PRO.subs.slice() };
    PRO.stock = code; PRO.stockLoading = code; PRO.view = null; PRO.pan = null; PRO.pinch = null; PRO.pointers.clear();
    PRO.drag = null; PRO.draft = null; PRO.selected = null; PRO.hover = null; proTip.hidden = true;
    if (!switchingStock) { PRO.main = 'ma'; PRO.subs = ['macd', 'vol']; }
    stockBar.hidden = false;
    const sn = $('pro-stock-name'), sc = $('pro-stock-code'), sm = $('pro-stock-meta'), sq = $('pro-stock-quote');
    if (sn) { const initial = quoteName(code); sn.textContent = initial; sc.textContent = code; }
    if (sm) sm.textContent = '正在读取个股日K（本地归档或公开行情）…'; if (sq) sq.textContent = '';
    if (PRO.mode !== 'pro') enterPro(); else { render(); syncButtons(); }
    try {
      await loadStockArchive(code);
      if (PRO.stock !== code) return false;
      const d = stockDetail(); if (!d) throw new Error('该证券暂无日K档案');
      PRO.stockLoading = ''; PRO.view = null; lastSig = ''; enterPro(); syncStockContext();
      stage.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('已切换至 ' + d.name + ' ' + code + ' · ' + (d.adjustment === 'raw' ? '未复权' : '前复权') + '日K');
      return true;
    } catch (err) {
      if (PRO.stock === code) {
        PRO.stock = null; PRO.stockLoading = ''; PRO.view = null;
        PRO.main = PRO.boardPrefs ? PRO.boardPrefs.main : 'ma'; PRO.subs = PRO.boardPrefs ? PRO.boardPrefs.subs.slice() : ['jrs3', 'amv']; PRO.boardPrefs = null;
        if (stockTitle) stockTitle.textContent = boardTitleText; if (stockNote) stockNote.textContent = boardNoteText;
        const bd = detail(); if (stockSub) stockSub.textContent = (bd ? bd.name : '当前板块') + ' · 日 K · 前复权板块指数 · 近 ' + S.range + ' 个交易日';
        syncButtons(); render(); toast('个股K线暂不可用：' + (err && err.message ? err.message : '档案加载失败'));
      }
      return false;
    }
  }
  function leaveStock(announce) {
    if (!PRO.stock) return false;
    const code = PRO.stock;
    PRO.stock = null; PRO.stockLoading = ''; PRO.view = null; PRO.pan = null; PRO.pinch = null; PRO.pointers.clear();
    PRO.drag = null; PRO.draft = null; PRO.selected = null; PRO.hover = null; proTip.hidden = true;
    if (PRO.boardPrefs) { PRO.main = PRO.boardPrefs.main; PRO.subs = PRO.boardPrefs.subs.slice(); PRO.boardPrefs = null; }
    stockBar.hidden = true; overlay.classList.remove('is-panning');
    if (stockTitle) stockTitle.textContent = boardTitleText; if (stockNote) stockNote.textContent = boardNoteText;
    const bd = detail(); if (stockSub) stockSub.textContent = (bd ? bd.name : '当前板块') + ' · 日 K · 前复权板块指数 · 近 ' + S.range + ' 个交易日';
    lastSig = ''; syncButtons(); render();
    if (announce) toast('已返回板块 · ' + (detail() && detail().name || '当前板块'));
    return true;
  }
  function boardId() { return PRO.stock ? 'stock:' + PRO.stock : S.mode + ':' + S.boardByMode[S.mode]; }
  function drawings() { return PRO.drawings[boardId()] || (PRO.drawings[boardId()] = []); }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(PRO.drawings)); } catch (_) {} }
  function colors() {
    const dark = root.dataset.theme === 'dark';
    return dark
      ? { grid: '#202b37', txt: '#8495a8', up: '#ff5b81', down: '#2dd4b0', gold: '#e4b15c', sky: '#7fb7ef', purple: '#b39ceb', white: '#dce4ec', bg: '#0b1016', tipBg: '#16212d' }
      : { grid: '#d9d3c7', txt: '#647067', up: '#cf5360', down: '#168b79', gold: '#aa6d15', sky: '#397bad', purple: '#7757b3', white: '#29372f', bg: '#f7f2e8', tipBg: '#fffaf0' };
  }
  function num(v) { return FINITE(v) ? v : (typeof v === 'number' && Number.isFinite(v) ? v : null); }
  function valAt(lines, key, i) { const a = lines[key]; return a && FINITE(a[i]) ? a[i] : null; }
  function getView() {
    const d = detail();
    if (!d || !d.chart || !Array.isArray(d.chart.bars)) return null;
    const n0 = d.chart.bars.length; if (!n0) return null;
    const key = boardId(), least = Math.min(5, n0);
    if (!PRO.view || PRO.view.key !== key) PRO.view = { key: key, count: Math.min(S.range, n0), end: n0 };
    PRO.view.count = clamp(Math.round(PRO.view.count), least, n0);
    PRO.view.end = clamp(Math.round(PRO.view.end), PRO.view.count, n0);
    const count = PRO.view.count, start = PRO.view.end - count;
    const bars = d.chart.bars.slice(start, start + count), lines = {};
    Object.keys(d.chart.lines || {}).forEach((k) => { lines[k] = (d.chart.lines[k] || []).slice(start, start + count); });
    if (!lines.MOM10) {
      lines.MOM10 = bars.map((b, i) => {
        const j = i - 10;
        if (j < 0) return null;
        const prev = bars[j][4], cur = b[4];
        return FINITE(prev) && FINITE(cur) && prev ? (cur - prev) / Math.abs(prev) * 100 : null;
      });
    }
    return { d, bars, lines, start, total: n0, count, end: PRO.view.end, key };
  }
  function niceScale(min, max, count) {
    if (max - min < 1e-10) { const p = Math.abs(max) * .01 || 1; min -= p; max += p; }
    const rough = (max - min) / count, pow = Math.pow(10, Math.floor(Math.log10(rough))), f = rough / pow;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
    const lo = Math.floor(min / step + 1e-9) * step, hi = Math.ceil(max / step - 1e-9) * step, ticks = [];
    const steps = Math.round((hi - lo) / step);
    for (let i = 0; i <= steps; i++) ticks.push(lo + i * step);
    return { lo, hi, ticks };
  }
  function strokeSeries(ctx, a, x, y, color, width, dash) {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width || 1.3; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath(); let started = false;
    for (let i = 0; i < a.length; i++) {
      if (!FINITE(a[i])) { started = false; continue; }
      const px = x(i), py = y(a[i]);
      if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
    }
    if (started) ctx.stroke(); ctx.restore();
  }
  function mainDefs() {
    const c = colors();
    if (PRO.main === 'ma') return [['MA5', c.gold], ['MA10', c.sky], ['MA20', c.purple]];
    if (PRO.main === 'bbi') return [['BBI', c.gold]];
    if (PRO.main === 'ema') return [['EMA12', c.gold], ['EMA50', c.sky]];
    if (PRO.main === 'boll') return [['BOLL_MID', c.gold], ['BOLL_UP', c.up], ['BOLL_DOWN', c.down]];
    if (PRO.main === 'dual') return [['DUAL_WHITE', c.white], ['DUAL_YELLOW', c.gold]];
    return [['VWMA20', c.gold]];
  }
  function subDefs(key) {
    const c = colors();
    if (key === 'amv') return { title: 'AMV 活跃总值', series: [['AMV', c.gold], ['MA10', c.sky, 'AMV_LINE10'], ['MA20', c.purple, 'AMV_LINE20']] };
    if (key === 'jrs3') return { title: 'JRS3', series: [['J', c.purple], ['RSI3', c.sky]], range: [-25, 115] };
    if (key === 'macd') return { title: 'MACD', series: [['DIF', c.gold], ['DEA', c.sky]] };
    if (key === 'kdj') return { title: 'KDJ', series: [['K', c.gold], ['D', c.sky], ['J', c.purple]], range: [0, 100] };
    if (key === 'rsi') return { title: 'RSI', series: [['RSI6', c.gold], ['RSI12', c.sky], ['RSI24', c.purple]], range: [0, 100] };
    if (key === 'vol') return { title: '量能均线', series: [['VOL MA5', c.gold, 'VOL_MA5'], ['VOL MA10', c.sky, 'VOL_MA10']] };
    return { title: '价格动能(自算10日，非原站专有公式)', series: [['MOM10', c.gold, 'MOM10']] };
  }
  function activeSubs() { return SUBS.map((x) => x[0]).filter((k) => PRO.subs.includes(k) && !(PRO.stock && k === 'amv')); }
  function advance(p, q, bounds, both) {
    const dx = q[0] - p[0], dy = q[1] - p[1];
    if (!dx && !dy) return q.slice();
    let lo = both ? -Infinity : 0, hi = Infinity;
    if (dx > 0) { hi = Math.min(hi, (bounds.right - p[0]) / dx); lo = both ? Math.max(lo, (bounds.left - p[0]) / dx) : lo; }
    else if (dx < 0) { hi = Math.min(hi, (bounds.left - p[0]) / dx); lo = both ? Math.max(lo, (bounds.right - p[0]) / dx) : lo; }
    if (dy > 0) { hi = Math.min(hi, (bounds.bottom - p[1]) / dy); lo = both ? Math.max(lo, (bounds.top - p[1]) / dy) : lo; }
    else if (dy < 0) { hi = Math.min(hi, (bounds.top - p[1]) / dy); lo = both ? Math.max(lo, (bounds.bottom - p[1]) / dy) : lo; }
    if (!FINITE(hi)) hi = 1;
    if (hi < 1 && !both) return q.slice();
    const k = both ? hi : Math.max(1, hi);
    if (!FINITE(k)) return q.slice();
    return [p[0] + dx * k, p[1] + dy * k];
  }
  function barPrice(bar, source) {
    if (!bar) return null;
    const vals = { open: bar[1], high: bar[2], low: bar[3], close: bar[4] };
    let v;
    if (source === 'hl2') v = (bar[2] + bar[3]) / 2;
    else if (source === 'hlc3') v = (bar[2] + bar[3] + bar[4]) / 3;
    else if (source === 'ohlc4') v = (bar[1] + bar[2] + bar[3] + bar[4]) / 4;
    else if (source === 'hlcc4') v = (bar[2] + bar[3] + bar[4] * 2) / 4;
    else v = vals[source] == null ? bar[4] : vals[source];
    return FINITE(v) && v > 0 ? v : null;
  }
  function regressionFit(d, g) {
    const p = d.pts.map((q) => [q.x * g.W, q.y * g.H]);
    if (!p[1]) return null;
    const idx = (sx) => clamp(Math.round((sx - g.left) / g.step - .5), 0, g.n - 1);
    const a = idx(p[0][0]), b = idx(p[1][0]), first = Math.min(a, b), last = Math.max(a, b);
    const opt = d.options || {}, rows = [];
    for (let i = first; i <= last; i++) {
      const price = barPrice(g.view.bars[i], opt.source || 'close');
      if (price != null) rows.push({ i, y: Math.log10(price) });
    }
    if (rows.length < 2) return null;
    const mx = rows.reduce((s, r) => s + r.i, 0) / rows.length, my = rows.reduce((s, r) => s + r.y, 0) / rows.length;
    let num = 0, den = 0;
    rows.forEach((r) => { num += (r.i - first - (mx - first)) * (r.y - my); den += Math.pow(r.i - first - (mx - first), 2); });
    if (!(den > 0)) return null;
    const slope = num / den, intercept = my - slope * (mx - first);
    const sigma = Math.sqrt(rows.reduce((s, r) => s + Math.pow(r.y - (intercept + slope * (r.i - first)), 2), 0) / rows.length);
    const end = opt.extend ? g.n - 1 : last;
    const at = (i, band) => {
      const price = Math.pow(10, intercept + slope * (i - first) + (band || 0) * sigma);
      return [g.x(i), g.y(price)];
    };
    return { first, last, end, slope, sigma, at };
  }
  function drawAdvancedTool(ctx, d, g, c, selected) {
    const W = g.W, H = g.H, pts = d.pts.map((p) => [p.x * W, p.y * H]);
    const col = d.color || c.gold, p0 = pts[0], p1 = pts[1] || p0;
    const edges = [];
    ctx.save(); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = selected ? 2.2 : 1.45; ctx.lineJoin = 'round';
    if (d.tool === 'extline') {
      const a = advance(p0, p1, g, true), b = advance(p1, p0, g, true);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); edges.push([a, b]);
    } else if (d.tool === 'rayh') {
      const end = [W - g.right, p0[1]];
      ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(end[0], end[1]); ctx.stroke(); edges.push([p0, end]);
      if (selected) { ctx.font = '10px Consolas,monospace'; ctx.fillStyle = c.gold; ctx.textAlign = 'right'; ctx.fillText(Number(g.invPrice(p0[1])).toFixed(2), W - g.right - 3, p0[1] - 5); }
    } else if (d.tool === 'regression') {
      const fit = regressionFit(d, g);
      if (fit) {
        const opt = d.options || {}, up = opt.upper == null ? 2 : Number(opt.upper), dn = opt.lower == null ? 2 : Number(opt.lower);
        const mid = [], hi = [], lo = [];
        for (let i = fit.first; i <= fit.end; i++) { mid.push(fit.at(i, 0)); hi.push(fit.at(i, up)); lo.push(fit.at(i, -dn)); }
        const path = (a) => { ctx.beginPath(); a.forEach((p, i) => { if (!i) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); }); };
        if (opt.fill !== false) {
          ctx.save(); ctx.beginPath(); hi.forEach((p, i) => { if (!i) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); }); lo.slice().reverse().forEach((p) => ctx.lineTo(p[0], p[1])); ctx.closePath(); ctx.fillStyle = c.sky + '17'; ctx.fill(); ctx.restore();
        }
        ctx.save(); ctx.strokeStyle = c.sky + 'bb'; ctx.setLineDash([5, 4]); path(hi); ctx.stroke(); ctx.strokeStyle = c.purple + 'bb'; path(lo); ctx.stroke(); ctx.restore();
        ctx.strokeStyle = col; path(mid); ctx.stroke(); edges.push(mid);
      }
    } else if (d.tool === 'pattern') {
      const shape = d.options && d.options.shape;
      const left = Math.min(p0[0], p1[0]), right = Math.max(p0[0], p1[0]), top = Math.min(p0[1], p1[1]), bottom = Math.max(p0[1], p1[1]);
      if (Array.isArray(shape) && shape.length) {
        const opt = d.options, step = (right - left) / shape.length, opacity = clamp(Number(opt.opacity == null ? 80 : opt.opacity), 5, 100) / 100, mono = opt.palette !== 'original';
        ctx.save(); ctx.globalAlpha = opacity; ctx.lineWidth = 1;
        let last = null;
        shape.forEach((row, i) => {
          if (!row) { last = null; return; }
          const cx = opt.flipX ? right - (i + .5) * step : left + (i + .5) * step;
          const vy = (v) => bottom - (opt.flipY ? 1 - v : v) * (bottom - top);
          const color = mono ? c.sky : row[3] >= row[0] ? c.up : c.down;
          if (opt.style === 'line') {
            const yy = vy(row[3]);
            if (last) { ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(cx, yy); ctx.stroke(); }
            last = [cx, yy]; return;
          }
          ctx.strokeStyle = color; ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(cx, vy(row[1])); ctx.lineTo(cx, vy(row[2])); ctx.stroke();
          const y1 = vy(row[0]), y2 = vy(row[3]); ctx.fillRect(cx - Math.max(.7, step * .34), Math.min(y1, y2), Math.max(1.2, step * .68), Math.max(1, Math.abs(y2 - y1)));
        });
        ctx.restore(); ctx.save(); ctx.strokeStyle = col + (selected ? 'ee' : '77'); ctx.lineWidth = 1; ctx.setLineDash(selected ? [] : [5, 4]); ctx.strokeRect(left, top, right - left, bottom - top); ctx.restore();
        edges.push([[left, top], [right, top]], [[right, top], [right, bottom]], [[right, bottom], [left, bottom]], [[left, bottom], [left, top]]);
      } else if (pts.length > 1) {
        ctx.save(); ctx.strokeStyle = col; ctx.setLineDash([5, 4]); ctx.strokeRect(left, top, right - left, bottom - top); ctx.restore();
        edges.push([[left, top], [right, top]], [[right, top], [right, bottom]], [[right, bottom], [left, bottom]], [[left, bottom], [left, top]]);
      }
    } else if (d.tool === 'keyk') {
      const bars = g.view.bars, i0 = bars.findIndex((b) => b[0] === d.date);
      if (i0 >= 0 && d.k) {
        const k = d.k, resistance = k.resistance, opt = d.options || {}, dy = resistance ? -1 : 1;
        const current = resistance ? k.high : k.low, previous = resistance ? k.prevHigh : k.prevLow;
        const color = resistance ? c.purple : c.gold, x = g.x(i0), y = g.y(current);
        ctx.strokeStyle = color; ctx.fillStyle = color;
        [-4, 4].forEach((dx) => { ctx.beginPath(); ctx.moveTo(x + dx, y + dy * 8); ctx.lineTo(x, y + dy * 3); ctx.stroke(); });
        const levels = [];
        [[opt.close !== false, k.close, resistance ? '压力' : '支撑', true], [opt.current !== false, current, resistance ? '最高' : '最低', false], [opt.previous !== false, previous, resistance ? '前高' : '前低', false]].forEach((a) => {
          if (!a[0] || levels.some((l) => Math.abs(l.price - a[1]) < 1e-10)) return;
          let end = i0;
          for (let j = i0; j < bars.length; j++) {
            const close = bars[j][4]; if (!FINITE(close)) break;
            end = j; const eps = Math.max(1e-10, Number.EPSILON * a[1] * 8);
            if (resistance ? close > a[1] + eps : close < a[1] - eps) break;
          }
          const yy = g.y(a[1]), xx1 = g.x(end); levels.push({ y: yy, x: xx1, price: a[1], name: a[2] });
          ctx.save(); ctx.globalAlpha = a[3] ? .95 : .68; ctx.setLineDash(a[3] ? [] : [5, 4]); ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(xx1, yy); ctx.stroke(); ctx.restore(); edges.push([[x, yy], [xx1, yy]]);
        });
        ctx.font = '10px Consolas, "Microsoft YaHei UI", monospace'; ctx.textAlign = 'left';
        levels.forEach((l) => { const tx = Math.min(l.x + 5, W - g.right - 88), yy = clamp(l.y - 5, g.mainTop + 8, g.mainBottom - 5); const tw = ctx.measureText(l.name + ' ' + l.price.toFixed(2)).width; ctx.fillStyle = c.tipBg + 'd8'; ctx.fillRect(tx - 2, yy - 7, tw + 4, 12); ctx.fillStyle = color; ctx.fillText(l.name + ' ' + l.price.toFixed(2), tx, yy); });
      }
    } else if (d.tool === 'position') {
      let o = d.options || {};
      if (!FINITE(Number(o.entry)) && pts.length > 1) { const e = g.invPrice(p0[1]), t = g.invPrice(p1[1]); o = { entry: e, stop: e - (t - e) / 2, target: t }; }
      const entry = Number(o.entry), stop = Number(o.stop), target = Number(o.target);
      if ([entry, stop, target].every((v) => FINITE(v) && v > 0)) {
        const pEnd = pts[3] || p1, x1 = Math.min(p0[0], pEnd[0]), x2 = Math.max(p0[0], pEnd[0]), ye = g.y(entry), ys = g.y(stop), yt = g.y(target);
        ctx.save(); ctx.fillStyle = c.down + '16'; ctx.fillRect(x1, Math.min(ye, ys), x2 - x1, Math.abs(ys - ye));
        ctx.fillStyle = c.up + '13'; ctx.fillRect(x1, Math.min(ye, yt), x2 - x1, Math.abs(yt - ye)); ctx.restore();
        [[entry, ye, c.gold, '入场'], [stop, ys, c.down, '止损'], [target, yt, c.up, '目标']].forEach((a) => {
          ctx.save(); ctx.strokeStyle = a[2]; ctx.fillStyle = a[2]; ctx.setLineDash(a[3] === '入场' ? [] : [6, 4]); ctx.beginPath(); ctx.moveTo(x1, a[1]); ctx.lineTo(x2 + 40, a[1]); ctx.stroke(); ctx.setLineDash([]);
          ctx.font = '600 10px Consolas, "Microsoft YaHei UI", monospace'; ctx.textAlign = 'right'; ctx.fillText(a[3] + ' ' + a[0].toFixed(2), Math.min(x2 + 39, W - g.right - 2), a[1] - 5); ctx.restore(); edges.push([[x1, a[1]], [x2 + 40, a[1]]]);
        });
        ctx.save(); ctx.strokeStyle = col + 'aa'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x2, g.mainTop); ctx.lineTo(x2, g.mainBottom); ctx.stroke(); ctx.restore();
        const risk = Math.abs(entry - stop), reward = Math.abs(target - entry);
        const label = '盈亏比 ' + (risk > 0 ? (reward / risk).toFixed(2) : '—') + (o.account != null && FINITE(Number(o.account)) ? ' · 可买 ' + Math.floor((Number(o.account) * Number(o.riskPercent) / 100) / risk / Math.max(1, Number(o.lotSize))) * Math.max(1, Number(o.lotSize)) + ' 股(按风险上限)' : '');
        ctx.font = '10px "Microsoft YaHei UI", sans-serif'; ctx.textAlign = 'left'; const tw = ctx.measureText(label).width + 12, lx = clamp(x1 + 5, g.left + 3, W - g.right - tw - 3), ly = clamp(Math.min(yt, ys) + 4, g.mainTop + 2, g.mainBottom - 21);
        ctx.fillStyle = c.bg + 'e6'; ctx.fillRect(lx, ly, tw, 18); ctx.fillStyle = col; ctx.fillText(label, lx + 6, ly + 13);
      }
    }
    if (selected) {
      ctx.fillStyle = c.bg; ctx.strokeStyle = col; ctx.lineWidth = 1.5;
      pts.forEach((p) => { ctx.beginPath(); ctx.arc(p[0], p[1], 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    }
    ctx.restore();
    return edges;
  }
  function drawLineTool(ctx, d, g, c, selected) {
    if (['extline', 'rayh', 'regression', 'pattern', 'keyk', 'position'].includes(d.tool)) return drawAdvancedTool(ctx, d, g, c, selected);
    const W = g.W, H = g.H, pts = d.pts.map((p) => [p.x * W, p.y * H]);
    const col = d.color || c.gold;
    ctx.save(); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = selected ? 2.2 : 1.45; ctx.lineJoin = 'round';
    const p0 = pts[0], p1 = pts[1] || p0;
    if (d.tool === 'hline') { ctx.beginPath(); ctx.moveTo(g.left, p0[1]); ctx.lineTo(W - g.right, p0[1]); ctx.stroke(); }
    else if (d.tool === 'vline') { ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(p0[0], g.top); ctx.lineTo(p0[0], g.mainBottom); ctx.stroke(); ctx.setLineDash([]); }
    else if (d.tool === 'rect') { const x = Math.min(p0[0], p1[0]), y = Math.min(p0[1], p1[1]); const w = Math.abs(p1[0] - p0[0]), h = Math.abs(p1[1] - p0[1]); ctx.fillStyle = col + '22'; ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h); }
    else if (d.tool === 'measure') {
      const price0 = g.invPrice(p0[1]), price1 = g.invPrice(p1[1]);
      const change = price0 ? (price1 - price0) / Math.abs(price0) * 100 : null;
      ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke(); ctx.setLineDash([]);
      const label = (change == null ? '—' : (change >= 0 ? '+' : '') + change.toFixed(2) + '%') + '  ' + Math.abs(Math.round((p1[0] - p0[0]) / g.step)) + ' 根K线';
      ctx.font = '11px ' + '"Microsoft YaHei UI", sans-serif'; const tw = ctx.measureText(label).width + 12;
      const lx = clamp((p0[0] + p1[0]) / 2 - tw / 2, g.left, W - g.right - tw), ly = clamp(p1[1] - 23, g.top, g.mainBottom - 21);
      ctx.fillStyle = c.bg; ctx.fillRect(lx, ly, tw, 19); ctx.strokeStyle = col; ctx.strokeRect(lx, ly, tw, 19); ctx.fillStyle = col; ctx.fillText(label, lx + 6, ly + 13);
    } else if (d.tool === 'fib') {
      const levels = [0, .236, .382, .5, .618, .786, 1];
      const xa = Math.min(p0[0], p1[0]), xb = Math.max(p0[0], p1[0]);
      levels.forEach((lv) => {
        const yy = p0[1] + (p1[1] - p0[1]) * lv, price = g.invPrice(yy);
        ctx.strokeStyle = lv === .5 ? col : col + '99'; ctx.lineWidth = 1; ctx.setLineDash(lv === .5 ? [] : [3, 4]);
        ctx.beginPath(); ctx.moveTo(xa, yy); ctx.lineTo(xb, yy); ctx.stroke();
        ctx.fillStyle = col; ctx.font = '10px Consolas,monospace'; ctx.fillText((lv * 100).toFixed(1) + '%  ' + Number(price).toFixed(2), xa + 4, yy - 3);
      });
      ctx.setLineDash([]); ctx.strokeStyle = col + '55'; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
    } else if (d.tool === 'text') {
      const label = d.text || '标注'; ctx.font = '600 12px ' + '"Microsoft YaHei UI", sans-serif';
      const tw = ctx.measureText(label).width + 12; ctx.fillStyle = c.tipBg; ctx.fillRect(p0[0], p0[1] - 18, tw, 21); ctx.strokeStyle = col; ctx.strokeRect(p0[0], p0[1] - 18, tw, 21); ctx.fillStyle = col; ctx.fillText(label, p0[0] + 6, p0[1] - 3);
    } else if (pts.length > 1) {
      let ex = p1[0], ey = p1[1];
      if (d.tool === 'ray' && (ex !== p0[0] || ey !== p0[1])) {
        const dx = ex - p0[0], dy = ey - p0[1]; let k = 10000;
        if (dx > 0) k = Math.min(k, (W - g.right - p0[0]) / dx); else if (dx < 0) k = Math.min(k, (g.left - p0[0]) / dx);
        if (dy > 0) k = Math.min(k, (g.top - p0[1]) / dy); else if (dy < 0) k = Math.min(k, (g.mainBottom - p0[1]) / dy);
        ex = p0[0] + dx * Math.max(1, k); ey = p0[1] + dy * Math.max(1, k);
      }
      ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(ex, ey); ctx.stroke();
      if (d.tool === 'arrow') {
        const ang = Math.atan2(ey - p0[1], ex - p0[0]);
        ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - 10 * Math.cos(ang - .45), ey - 10 * Math.sin(ang - .45)); ctx.lineTo(ex - 10 * Math.cos(ang + .45), ey - 10 * Math.sin(ang + .45)); ctx.closePath(); ctx.fill();
      }
    }
    if (selected) {
      ctx.fillStyle = c.bg; ctx.lineWidth = 1.5;
      pts.forEach((p) => { ctx.beginPath(); ctx.arc(p[0], p[1], 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    }
    ctx.restore();
  }
  function render() {
    const view = getView();
    if (!view || PRO.mode !== 'pro') return;
    if (PRO.stock) syncStockContext();
    const rect = overlay.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    overlay.hidden = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5), bw = Math.round(rect.width * dpr), bh = Math.round(rect.height * dpr);
    if (overlay.width !== bw || overlay.height !== bh) { overlay.width = bw; overlay.height = bh; }
    const W = rect.width, H = rect.height, ctx = overlay.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const c = colors(), bars = view.bars, lines = view.lines, n = bars.length, n0 = view.total, least = Math.min(5, n0);
    const left = W < 420 ? 40 : 50, right = W < 420 ? 7 : 12, top = 8, bottom = 23;
    const plotW = W - left - right, step = plotW / n, x = (i) => left + (i + .5) * step;
    const subs = activeSubs(), gap = 15;
    const innerH = H - top - bottom - gap * (subs.length + 1);
    const mainFrac = subs.length ? (subs.length >= 3 ? .51 : .56) : .76;
    const mainH = innerH * mainFrac, volH = innerH * (subs.length ? .12 : .24), subTotal = innerH - mainH - volH;
    const mainTop = top, mainBottom = mainTop + mainH, volTop = mainBottom + gap, volBottom = volTop + volH;
    let subTop = volBottom + gap;
    const defs = mainDefs().filter((d) => !isHidden('main:' + d[0]));
    let lo = Infinity, hi = -Infinity;
    bars.forEach((b) => { if (FINITE(b[3])) lo = Math.min(lo, b[3]); if (FINITE(b[2])) hi = Math.max(hi, b[2]); });
    defs.forEach((d) => { const a = lines[d[0]] || []; a.forEach((v) => { if (FINITE(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }); });
    if (!(hi > lo)) { lo = 0; hi = 1; }
    const sc = niceScale(lo, hi, Math.max(3, Math.round(mainH / 54))), y = (v) => mainBottom - (v - sc.lo) / (sc.hi - sc.lo) * mainH;
    const invPrice = (py) => sc.lo + (mainBottom - py) / mainH * (sc.hi - sc.lo);
    ctx.font = '10.5px Consolas, "Microsoft YaHei UI", monospace'; ctx.textBaseline = 'middle';
    sc.ticks.forEach((t) => {
      const yy = y(t); ctx.strokeStyle = c.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(left, yy); ctx.lineTo(W - right, yy); ctx.stroke();
      ctx.fillStyle = c.txt; ctx.textAlign = 'right'; ctx.fillText(Math.abs(t) >= 100 ? t.toFixed(1) : t.toLocaleString('zh-CN', { maximumFractionDigits: 3 }), left - 5, yy);
    });
    if (sc.lo < 0 && sc.hi > 0) { ctx.save(); ctx.strokeStyle = c.txt + '66'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(left, y(0)); ctx.lineTo(W - right, y(0)); ctx.stroke(); ctx.restore(); }
    const cw = Math.max(.8, Math.min(13, step * .64));
    bars.forEach((b, i) => {
      const up = b[4] >= b[1], col = up ? c.up : c.down, xx = x(i), high = y(b[2]), low = y(b[3]), open = y(b[1]), close = y(b[4]);
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(xx, high); ctx.lineTo(xx, low); ctx.stroke();
      const yy = Math.min(open, close), hh = Math.max(1, Math.abs(close - open));
      if (up) { ctx.fillRect(xx - cw / 2, yy, cw, hh); } else { ctx.fillRect(xx - cw / 2, yy, cw, hh); }
    });
    defs.forEach((d) => strokeSeries(ctx, lines[d[0]] || [], x, y, d[1], 1.5));
    // 成交量面板
    ctx.textAlign = 'left'; ctx.fillStyle = c.txt; ctx.fillText('成交量', left + 3, volTop - 1);
    const vols = bars.map((b) => FINITE(b[6]) ? b[6] : 0), vmax = Math.max(1, ...vols);
    ctx.strokeStyle = c.grid; ctx.beginPath(); ctx.moveTo(left, volBottom + .5); ctx.lineTo(W - right, volBottom + .5); ctx.stroke();
    if (!isHidden('vol:BARS')) vols.forEach((v, i) => { const h = v / vmax * volH, up = bars[i][4] >= bars[i][1]; ctx.fillStyle = up ? c.up + 'bb' : c.down + 'bb'; ctx.fillRect(x(i) - cw / 2, volBottom - h, cw, Math.max(1, h)); });
    if (PRO.subs.includes('vol')) {
      ['VOL_MA5', 'VOL_MA10'].forEach((k, j) => { if (isHidden('vol:' + k)) return; const vy = (v) => volBottom - v / vmax * volH; strokeSeries(ctx, lines[k] || [], x, vy, j ? c.sky : c.gold, 1.2); });
    }
    // 副图面板
    const subGeo = {};
    const subH = subs.length ? subTotal / subs.length : 0;
    subs.forEach((key, j) => {
      const st = subTop + j * (subH + gap), sb = st + subH, def = subDefs(key), all = [];
      const shown = def.series.filter((s) => !isHidden('sub:' + key + ':' + s[0]));
      shown.forEach((s) => { const arr = lines[s[2] || s[0]] || []; arr.forEach((v) => { if (FINITE(v)) all.push(v); }); });
      if (key === 'macd' && !isHidden('sub:macd:MACD')) { (lines.MACD || []).forEach((v) => { if (FINITE(v)) all.push(v); }); all.push(0); }
      if (key === 'amv' && !isHidden('sub:amv:hist')) (lines.AMV || []).forEach((v) => { if (FINITE(v)) all.push(v); });
      let mn = all.length ? Math.min(...all) : 0, mx = all.length ? Math.max(...all) : 1;
      if (def.range) { mn = def.range[0]; mx = def.range[1]; }
      if (key === 'rsi' || key === 'kdj') { mn = 0; mx = 100; }
      if (mx === mn) { mx += 1; mn -= 1; }
      const pad = (mx - mn) * .08; mn -= pad; mx += pad;
      const sy = (v) => sb - (v - mn) / (mx - mn) * subH;
      subGeo[key] = { top: st, bottom: sb, min: mn + pad, max: mx - pad };
      ctx.strokeStyle = c.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(left, st - 1); ctx.lineTo(W - right, st - 1); ctx.stroke();
      // 中间基准线
      const mid = key === 'macd' ? sy(0) : st + subH * .5;
      ctx.save(); ctx.strokeStyle = c.grid + '99'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(left, mid); ctx.lineTo(W - right, mid); ctx.stroke(); ctx.restore();
      ctx.fillStyle = c.txt; ctx.textAlign = 'left'; ctx.fillText(def.title, left + 3, st + 8);
      ctx.textAlign = 'right'; ctx.fillText(mx.toFixed(Math.abs(mx) < 5 ? 2 : 0), left - 5, st + 4); ctx.fillText(mn.toFixed(Math.abs(mn) < 5 ? 2 : 0), left - 5, sb - 3);
      if (key === 'amv' && !isHidden('sub:amv:hist')) {
        const a = lines.AMV || [], tones = lines.AMV_CHANGE || [];
        a.forEach((v, i) => {
          if (!FINITE(v)) return;
          const tone = FINITE(tones[i]) ? tones[i] : (FINITE(bars[i][5]) ? bars[i][5] : 0), yy = sy(v);
          ctx.fillStyle = tone >= 0 ? c.up + '88' : c.down + '88';
          ctx.fillRect(x(i) - cw / 2, yy, cw, Math.max(1, sb - yy));
        });
      }
      if (key === 'macd' && !isHidden('sub:macd:MACD')) {
        const a = lines.MACD || [];
        a.forEach((v, i) => { if (!FINITE(v)) return; const yy = sy(v), zero = sy(0); ctx.fillStyle = v >= 0 ? c.up + 'cc' : c.down + 'cc'; ctx.fillRect(x(i) - cw / 2, Math.min(yy, zero), cw, Math.max(1, Math.abs(zero - yy))); });
      }
      shown.forEach((s) => strokeSeries(ctx, lines[s[2] || s[0]] || [], x, sy, s[1], 1.25));
    });
    // 时间轴
    ctx.fillStyle = c.txt; ctx.textAlign = 'center'; ctx.font = '10px Consolas, "Microsoft YaHei UI", monospace';
    const tickCount = W < 420 ? 4 : 6;
    for (let j = 0; j < tickCount; j++) { const i = Math.round(j * (n - 1) / Math.max(1, tickCount - 1)); ctx.fillText(String(bars[i][0]).slice(5, 10), clamp(x(i), left + 15, W - right - 15), H - 8); }
    PRO.geo = { W, H, left, right, top, bottom, plotW, step, x, mainTop, mainBottom, volTop, volBottom, subGeo, y, syMain: y, invPrice, yvals: sc.ticks, view, defs, subs, n, mainH, hitPaths: {} };
    // 用户画线，使用归一化坐标保存，窗口变化仍能定位
    drawings().forEach((d) => {
      const edges = drawLineTool(ctx, d, PRO.geo, c, d.id === PRO.selected);
      if (edges) PRO.geo.hitPaths[d.id] = edges;
    });
    if (PRO.draft) drawLineTool(ctx, PRO.draft, PRO.geo, c, false);
    if (PRO.hover != null) drawCrosshair(ctx, PRO.hover, c);
    const zoomRead = document.getElementById('pro-zoom-readout');
    if (zoomRead) {
      zoomRead.textContent = n + ' / ' + n0 + ' 根';
      zoomRead.title = '当前显示 ' + String(bars[0][0]) + ' 至 ' + String(bars[n - 1][0]);
      const zin = toolbar.querySelector('[data-pro-zoom="in"]'), zout = toolbar.querySelector('[data-pro-zoom="out"]'), zr = toolbar.querySelector('[data-pro-zoom="reset"]');
      if (zin) zin.disabled = n <= least;
      if (zout) zout.disabled = n >= n0;
      if (zr) zr.disabled = n === Math.min(S.range, n0) && PRO.view.end === n0;
    }
    overlay.setAttribute('aria-label', (PRO.stock ? view.d.name + ' ' + view.d.code + ' 个股' + (view.d.adjustment === 'raw' ? '未复权' : '前复权') + '日K' : '专业自研板块图表')
      + '，显示 ' + n + ' / ' + n0 + ' 根，自 ' + bars[0][0] + ' 至 ' + bars[n - 1][0] + '。滚轮或双指缩放，选择工具下在空白处拖动平移；按加减键缩放，按 0 复位。');
    PRO.draws++; PRO.lastBoard = boardId();
  }
  function fmt(v, d) { return FINITE(v) ? Number(v).toFixed(d == null ? 2 : d) : '—'; }
  function drawCrosshair(ctx, idx, c) {
    const g = PRO.geo; if (!g) return;
    const v = g.view, b = v.bars[idx], xx = g.x(idx);
    ctx.save(); ctx.strokeStyle = c.txt + '99'; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(xx, g.top); ctx.lineTo(xx, g.volBottom + (g.subs.length ? g.subGeo[g.subs[g.subs.length - 1]].bottom - g.volBottom : 0)); ctx.stroke();
    ctx.restore();
    const rows = ['<strong>' + b[0] + '</strong>',
      row('开 / 收', fmt(b[1]) + ' / ' + fmt(b[4]), b[4] - b[1]),
      row('高 / 低', fmt(b[2]) + ' / ' + fmt(b[3])),
      row('涨跌 / 量', (FINITE(b[5]) ? (b[5] > 0 ? '+' : '') + fmt(b[5]) + '%' : '—') + ' / ' + (FINITE(b[6]) ? Number(b[6]).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) : '—'), b[5]),
      '<span class="tip-rule"></span>'];
    g.defs.forEach((d) => rows.push(row(d[0], fmt(valAt(v.lines, d[0], idx)))));
    g.subs.forEach((key) => {
      const def = subDefs(key);
      const prefix = key === 'macd' || key === 'kdj' ? def.title + ' · ' : '';
      def.series.forEach((s) => {
        if (isHidden('sub:' + key + ':' + s[0])) return;
        rows.push(row(prefix + s[0], fmt(valAt(v.lines, s[2] || s[0], idx), key === 'vol' ? 1 : 2)));
      });
      if (key === 'macd' && !isHidden('sub:macd:MACD')) rows.push(row('MACD', fmt(valAt(v.lines, 'MACD', idx), 3)));
      if (key === 'amv') { const ch = valAt(v.lines, 'AMV_CHANGE', idx); if (FINITE(ch)) rows.push(row('AMV涨跌', (ch > 0 ? '+' : '') + fmt(ch, 2) + '%', ch)); }
    });
    rows.push('<span class="tip-rule"></span>' + row('绘图', drawings().length + ' 条'));
    proTip.innerHTML = rows.join(''); proTip.hidden = false;
    const tw = proTip.offsetWidth, th = proTip.offsetHeight;
    proTip.style.left = Math.round(xx > g.W / 2 ? Math.max(4, xx - tw - 14) : Math.min(g.W - tw - 4, xx + 14)) + 'px';
    proTip.style.top = Math.round(Math.max(4, Math.min(g.H - th - 4, (g.mainTop + g.mainBottom) / 2 - th / 2))) + 'px';
  }
  function row(k, v, tone) { return '<div class="tip-row"><span>' + k + '</span><span' + (FINITE(tone) ? ' style="color:' + (tone >= 0 ? colors().up : colors().down) + '"' : '') + '>' + v + '</span></div>'; }

  /* ----- 绘图交互 ----- */
  const TOOL_COLORS = {
    trend: 'gold', ray: 'sky', extline: 'sky', rayh: 'sky', hline: 'purple', vline: 'purple',
    rect: 'gold', arrow: 'up', measure: 'sky', fib: 'gold', text: 'white',
    regression: 'gold', pattern: 'sky', keyk: 'gold', position: 'gold'
  };
  function pos(ev) { const r = overlay.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top, r }; }
  function snapshot() {
    const k = boardId(); PRO.undo.push({ key: k, data: JSON.stringify(PRO.drawings[k] || []) });
    if (PRO.undo.length > 40) PRO.undo.shift();
  }
  function prepareDrawing(d) {
    const g = PRO.geo, H = g.H;
    if (d.tool === 'regression') d.options = { source: 'close', upper: 2, lower: 2, extend: false, fill: true };
    if (d.tool === 'pattern') {
      const ix = (p) => clamp(Math.round((p.x * g.W - g.left) / g.step - .5), 0, g.n - 1);
      let a = ix(d.pts[0]), b = ix(d.pts[1]); if (a > b) { const t = a; a = b; b = t; }
      const rows = g.view.bars.slice(a, b + 1).map((bar) => {
        const vals = bar.slice(1, 5);
        if (vals.some((v) => !FINITE(v) || v <= 0)) return null;
        const [o, h, l, cl] = vals; if (h < Math.max(o, cl) || l > Math.min(o, cl)) return null;
        return vals.map((v) => Math.log10(v));
      });
      const prices = rows.flatMap((r) => r || []); if (!prices.length) { toast('所选区间缺少完整日 K。'); return false; }
      let low = Math.min(...prices), high = Math.max(...prices); if (low === high) { low -= .002; high += .002; }
      d.options = { shape: rows.map((r) => r && r.map((v) => (v - low) / (high - low))), style: 'candles', palette: 'mono', flipX: false, flipY: false, opacity: 80 };
      return true;
    }
    if (d.tool === 'position') {
      const p = d.pts, entry = g.invPrice(p[0].y * H), target = g.invPrice(p[1].y * H), stop = entry - (target - entry) / 2;
      if (![entry, target, stop].every((v) => FINITE(v) && v > 0) || Math.abs(target - entry) < 1e-9) { toast('请拖出有效的入场价与目标价，使止损价为正。'); return false; }
      d.options = { entry, stop, target, account: null, riskPercent: 1, lotSize: 100 };
      d.pts = [p[0], { x: p[0].x, y: g.y(stop) / H }, { x: p[0].x, y: g.y(target) / H }, p[1]];
      d.color = colors().gold;
      return true;
    }
    return true;
  }
  function finalize(d) {
    const g = PRO.geo;
    if (!prepareDrawing(d)) { PRO.draft = null; render(); return; }
    const colorMap = { gold: colors().gold, sky: colors().sky, purple: colors().purple, up: colors().up, down: colors().down, white: colors().white };
    d.id = 'd' + Date.now() + Math.floor(Math.random() * 1000); d.color = colorMap[d.color] || colors().gold;
    snapshot(); drawings().push(d); save(); PRO.selected = d.id; PRO.draft = null; render(); syncButtons();
  }
  function hit(px, py) {
    const g = PRO.geo, ds = drawings(), W = g.W, H = g.H;
    for (let j = ds.length - 1; j >= 0; j--) {
      const d = ds[j], pts = d.pts.map((p) => [p.x * W, p.y * H]);
      const dist = (a, b, c, e) => { const dx = c - a, dy = e - b, dd = dx * dx + dy * dy; if (!dd) return Math.hypot(px - a, py - b); let t = ((px - a) * dx + (py - b) * dy) / dd; t = clamp(t, 0, 1); return Math.hypot(px - (a + t * dx), py - (b + t * dy)); };
      const paths = g.hitPaths && g.hitPaths[d.id];
      if (paths && paths.some((edge) => dist(edge[0][0], edge[0][1], edge[1][0], edge[1][1]) < 7)) return d;
      if (d.tool === 'hline' && Math.abs(py - pts[0][1]) < 6) return d;
      if (d.tool === 'vline' && Math.abs(px - pts[0][0]) < 6) return d;
      if (d.tool === 'text' && Math.abs(px - pts[0][0]) < 48 && Math.abs(py - pts[0][1] + 9) < 14) return d;
      if ((d.tool === 'rect' || d.tool === 'pattern') && pts[1]) { const x = Math.min(pts[0][0], pts[1][0]), q = Math.min(pts[0][1], pts[1][1]); if (px >= x && px <= Math.max(pts[0][0], pts[1][0]) && py >= q && py <= Math.max(pts[0][1], pts[1][1])) return d; }
      if (pts[1] && dist(pts[0][0], pts[0][1], pts[1][0], pts[1][1]) < 7) return d;
    }
    return null;
  }
  function keyKAt(px, py) {
    const g = PRO.geo, idx = clamp(Math.round((px - g.left) / g.step - .5), 0, g.n - 1), bar = g.view.bars[idx];
    const full = detail().chart.bars, fi = full.findIndex((b) => b[0] === bar[0]), prev = full[fi - 1];
    if (!prev || ![...bar.slice(1, 5), ...prev.slice(1, 5)].every((v) => FINITE(v) && v > 0)) { toast('关键 K 需要当日与前一日完整、为正的 OHLC。'); return null; }
    if (fi === 0) { toast('归档首日没有前一日 K，无法计算关键 K 参考位。'); return null; }
    const resistance = bar[4] < bar[1] && bar[4] < prev[4];
    return {
      tool: 'keyk', pts: [{ x: px / g.W, y: py / g.H }], color: resistance ? 'purple' : 'gold', date: bar[0],
      k: { resistance, open: bar[1], close: bar[4], high: bar[2], low: bar[3], prevHigh: prev[2], prevLow: prev[3], prevClose: prev[4] },
      options: { resistance, close: true, current: true, previous: true }
    };
  }
  /* ---------- viewport: wheel / buttons / pinch / drag panning ---------- */
  function resetViewport(announce) {
    const d = detail(); if (!d || !d.chart) return false;
    const n0 = d.chart.bars.length, count = Math.min(S.range, n0);
    PRO.view = { key: boardId(), count: count, end: n0 }; PRO.hover = null; proTip.hidden = true;
    render(); syncButtons();
    if (announce) toast('K线已复位到默认 ' + count + ' 根');
    return true;
  }
  function zoomViewport(mult, anchorPx) {
    const g = PRO.geo; if (!g || !FINITE(mult) || mult <= 0) return false;
    const view = g.view, total = view.total, count = view.bars.length, least = Math.min(5, total);
    const frac = clamp((anchorPx - g.left) / Math.max(1, g.plotW), 0, 1);
    let next = mult > 1 ? Math.max(count + 1, Math.round(count * mult)) : Math.min(count - 1, Math.round(count * mult));
    next = clamp(next, least, total); if (next === count) return false;
    const anchorIndex = view.start + frac * count - .5;
    const nextStart = clamp(Math.round(anchorIndex - frac * next + .5), 0, total - next);
    PRO.view = { key: view.key, count: next, end: nextStart + next };
    PRO.hover = null; proTip.hidden = true; render(); syncButtons(); return true;
  }
  function wheelZoom(ev) {
    if (PRO.mode !== 'pro' || !PRO.geo) return;
    ev.preventDefault();
    const p = pos(ev), g = PRO.geo;
    // Trackpad wheels emit many small deltas; clamp each event and respond smoothly.
    const delta = clamp(ev.deltaY, -180, 180), mult = Math.exp(delta * .0022);
    zoomViewport(mult, p.x >= g.left && p.x <= g.W - g.right ? p.x : g.left + g.plotW * .5);
  }
  overlay.addEventListener('wheel', wheelZoom, { passive: false });
  overlay.addEventListener('dblclick', (ev) => { if (PRO.mode === 'pro') { ev.preventDefault(); resetViewport(false); } });
  overlay.addEventListener('pointerdown', (ev) => {
    if (PRO.mode !== 'pro' || !PRO.geo) return;
    overlay.focus({ preventScroll: true });
    const p = pos(ev), g = PRO.geo;
    if (ev.pointerType === 'touch') {
      PRO.pointers.set(ev.pointerId, { x: p.x, y: p.y });
      if (PRO.pointers.size >= 2) {
        const pts = Array.from(PRO.pointers.values()).slice(-2);
        PRO.pinch = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), mid: (pts[0].x + pts[1].x) / 2 };
        PRO.pan = null; PRO.drag = null; PRO.draft = null; PRO.hover = null; proTip.hidden = true;
        overlay.classList.remove('is-panning');
        try { overlay.setPointerCapture(ev.pointerId); } catch (_) {}
        ev.preventDefault(); return;
      }
    }
    if (PRO.tool === 'select') {
      const d = hit(p.x, p.y); PRO.selected = d ? d.id : null; PRO.hover = clamp(Math.round((p.x - g.left) / g.step - .5), 0, g.n - 1);
      if (d && d.tool !== 'keyk') { PRO.drag = { id: d.id, start: p, orig: JSON.parse(JSON.stringify(d.pts)), origOptions: d.options ? JSON.parse(JSON.stringify(d.options)) : null, moved: false }; try { overlay.setPointerCapture(ev.pointerId); } catch (_) {} }
      else if (!d && (ev.pointerType === 'touch' || ev.button === 0) && p.x >= g.left && p.x <= g.W - g.right && p.y >= g.top && p.y <= g.H - g.bottom) {
        PRO.pan = { pointerId: ev.pointerId, startX: p.x, startEnd: g.view.end, moved: false };
        overlay.classList.add('is-panning'); try { overlay.setPointerCapture(ev.pointerId); } catch (_) {}
      }
      render(); syncButtons(); renderSettings(); return;
    }
    if (p.x < g.left || p.x > g.W - g.right || p.y < g.mainTop || p.y > g.mainBottom) return;
    ev.preventDefault();
    const nx = p.x / g.W, ny = p.y / g.H;
    if (PRO.draft) {
      PRO.draft.pts[1] = { x: nx, y: ny, px: p.x, py: p.y }; return;
    }
    if (PRO.tool === 'keyk') { const d = keyKAt(p.x, p.y); if (d) finalize(d); return; }
    if (['hline', 'vline', 'text', 'rayh'].includes(PRO.tool)) {
      const d = { tool: PRO.tool, pts: [{ x: nx, y: ny }], color: TOOL_COLORS[PRO.tool] };
      if (PRO.tool === 'text') d.text = '标注';
      finalize(d); return;
    }
    PRO.draft = { tool: PRO.tool, pts: [{ x: nx, y: ny, px: p.x, py: p.y }], color: TOOL_COLORS[PRO.tool] };
    try { overlay.setPointerCapture(ev.pointerId); } catch (_) {}
    proTip.hidden = true; render();
  });
  overlay.addEventListener('pointermove', (ev) => {
    if (PRO.mode !== 'pro' || !PRO.geo) return;
    const p = pos(ev), g = PRO.geo;
    if (PRO.pointers.has(ev.pointerId)) PRO.pointers.set(ev.pointerId, { x: p.x, y: p.y });
    if (PRO.pinch && PRO.pointers.size >= 2) {
      const pts = Array.from(PRO.pointers.values()).slice(0, 2), dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const mid = (pts[0].x + pts[1].x) / 2;
      ev.preventDefault();
      if (dist > 0 && PRO.pinch.dist > 0 && Math.abs(dist - PRO.pinch.dist) > .5) {
        if (zoomViewport(PRO.pinch.dist / dist, mid)) { /* pinching apart (dist grows) reduces the bar count */ }
        PRO.pinch.dist = dist; PRO.pinch.mid = mid;
      }
      return;
    }
    if (PRO.pan && PRO.pan.pointerId === ev.pointerId) {
      const dx = p.x - PRO.pan.startX;
      if (!PRO.pan.moved && Math.abs(dx) < 3) return;
      PRO.pan.moved = true; PRO.hover = null; proTip.hidden = true;
      const total = g.view.total, count = g.view.bars.length, movedEnd = clamp(PRO.pan.startEnd - Math.round(dx / g.step), count, total);
      if (movedEnd !== g.view.end) { PRO.view = { key: g.view.key, count: count, end: movedEnd }; render(); }
      return;
    }
    if (PRO.drag) {
      const drag = PRO.drag, dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (!drag.moved && Math.hypot(dx, dy) < 2.5) return;
      const d = drawings().find((x) => x.id === drag.id); if (!d) { PRO.drag = null; return; }
      if (!drag.moved) { snapshot(); drag.moved = true; proTip.hidden = true; PRO.hover = null; }
      d.pts = drag.orig.map((q) => ({ x: clamp(q.x + dx / g.W, 0, 1), y: clamp(q.y + dy / g.H, 0, 1) }));
      if (d.tool === 'position' && drag.origOptions) {
        const prices = ['entry', 'stop', 'target'].map((k, i) => g.invPrice(drag.orig[i].y * g.H + dy));
        if (prices.every((v) => FINITE(v) && v > 0)) { d.options = Object.assign({}, drag.origOptions); d.options.entry = prices[0]; d.options.stop = prices[1]; d.options.target = prices[2]; }
      }
      render(); return;
    }
    if (PRO.draft) {
      PRO.draft.pts[1] = { x: p.x / g.W, y: p.y / g.H, px: p.x, py: p.y }; PRO.hover = null; proTip.hidden = true; render(); return;
    }
    if (p.x >= g.left && p.x <= g.W - g.right && p.y >= g.mainTop && p.y <= g.mainBottom) {
      const idx = clamp(Math.round((p.x - g.left) / g.step - .5), 0, g.n - 1);
      if (PRO.hover !== idx || proTip.hidden) { PRO.hover = idx; render(); }
    } else if (PRO.hover != null) { PRO.hover = null; proTip.hidden = true; render(); }
  });
  overlay.addEventListener('pointerup', (ev) => {
    if (PRO.pointers.has(ev.pointerId)) {
      PRO.pointers.delete(ev.pointerId);
      if (PRO.pinch) {
        if (PRO.pointers.size < 2) PRO.pinch = null;
        try { overlay.releasePointerCapture(ev.pointerId); } catch (_) {}
        render(); syncButtons(); return;
      }
    }
    if (PRO.pan && PRO.pan.pointerId === ev.pointerId) {
      const moved = PRO.pan.moved; PRO.pan = null; overlay.classList.remove('is-panning');
      try { overlay.releasePointerCapture(ev.pointerId); } catch (_) {}
      render(); syncButtons(); if (moved) toast('已平移K线 · ' + PRO.view.count + ' 根窗口'); return;
    }
    if (PRO.drag) { if (PRO.drag.moved) { save(); syncButtons(); renderSettings(); } PRO.drag = null; render(); return; }
    if (!PRO.draft) return;
    const p = pos(ev), q = PRO.draft.pts[0];
    if (PRO.draft.pts.length < 2 || Math.hypot(p.x - q.px, p.y - q.py) < 4) { PRO.draft.pts = [q]; return; }
    const d = PRO.draft; d.pts = d.pts.map((z) => ({ x: z.x, y: z.y })); finalize(d);
  });
  overlay.addEventListener('pointerleave', () => { if (!PRO.draft && !PRO.drag && !PRO.pan && !PRO.pinch && !PRO.pointers.size) { PRO.hover = null; proTip.hidden = true; render(); } });
  overlay.addEventListener('pointercancel', (ev) => {
    if (PRO.pointers.has(ev.pointerId)) PRO.pointers.delete(ev.pointerId);
    if (!PRO.pointers.size) { PRO.pinch = null; PRO.pan = null; overlay.classList.remove('is-panning'); }
    PRO.drag = null; PRO.draft = null; render();
  });
  overlay.addEventListener('keydown', (ev) => {
    const g = PRO.geo; if (!g) return;
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && (ev.key === '+' || ev.key === '=' || ev.key === '-' || ev.key === '_' || ev.key === '0')) {
      ev.preventDefault();
      const mid = g.left + g.plotW * .5;
      if (ev.key === '0') resetViewport(true);
      else if (ev.key === '+' || ev.key === '=') zoomViewport(1 / 1.25, mid);
      else zoomViewport(1.25, mid);
      return;
    }
    if (ev.key === 'Escape') { PRO.drag = null; PRO.draft = null; PRO.selected = null; render(); syncButtons(); renderSettings(); return; }
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      if (!PRO.selected) return; ev.preventDefault(); const ds = drawings(), j = ds.findIndex((d) => d.id === PRO.selected);
      if (j >= 0) { snapshot(); ds.splice(j, 1); PRO.selected = null; save(); render(); syncButtons(); } return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); undo(); return; }
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) {
      ev.preventDefault(); let i = PRO.hover == null ? g.n - 1 : PRO.hover;
      if (ev.key === 'ArrowLeft') i = Math.max(0, i - 1); else if (ev.key === 'ArrowRight') i = Math.min(g.n - 1, i + 1); else if (ev.key === 'Home') i = 0; else i = g.n - 1;
      PRO.hover = i; render();
    }
  });
  const settings = $('pro-drawing-settings');
  const TOOL_TITLES = Object.fromEntries(TOOLS.map((x) => [x[0], x[1]]));
  function ck(name, label, on) { return '<label class="pro-setting-check"><input type="checkbox" data-setting="' + name + '"' + (on ? ' checked' : '') + '><span>' + label + '</span></label>'; }
  function renderSettings() {
    if (!settings) return;
    const d = drawings().find((x) => x.id === PRO.selected);
    if (!d || PRO.mode !== 'pro') { settings.hidden = true; settings.innerHTML = ''; return; }
    let fields = '';
    if (d.tool === 'text') fields = '<label>文字 <input data-setting="text" type="text" maxlength="40" value="' + String(d.text || '标注').replace(/"/g, '&quot;') + '"></label>';
    else if (d.tool === 'regression') {
      const o = Object.assign({ source: 'close', upper: 2, lower: 2, extend: false, fill: true }, d.options);
      fields = '<label>价格源 <select data-setting="source">' + [['close', '收盘'], ['open', '开盘'], ['high', '最高'], ['low', '最低'], ['hl2', '(高+低)/2'], ['hlc3', '(高+低+收)/3'], ['ohlc4', '四价均值'], ['hlcc4', '加权四价']].map((x) => '<option value="' + x[0] + '"' + (o.source === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>'
        + '<label>上轨 σ <input data-setting="upper" type="number" step="0.1" min="0" value="' + o.upper + '"></label><label>下轨 σ <input data-setting="lower" type="number" step="0.1" min="0" value="' + o.lower + '"></label>'
        + ck('extend', '向右延伸', o.extend) + ck('fill', '通道填充', o.fill);
    } else if (d.tool === 'pattern') {
      const o = Object.assign({ style: 'candles', palette: 'mono', flipX: false, flipY: false, opacity: 80 }, d.options);
      fields = '<label>副本形态 <select data-setting="style"><option value="candles"' + (o.style === 'candles' ? ' selected' : '') + '>K 线</option><option value="line"' + (o.style === 'line' ? ' selected' : '') + '>收盘折线</option></select></label>'
        + '<label>配色 <select data-setting="palette"><option value="mono"' + (o.palette === 'mono' ? ' selected' : '') + '>单色</option><option value="original"' + (o.palette === 'original' ? ' selected' : '') + '>原色</option></select></label>'
        + '<label>不透明度% <input data-setting="opacity" type="number" min="5" max="100" step="1" value="' + o.opacity + '"></label>' + ck('flipX', '水平翻转', o.flipX) + ck('flipY', '垂直翻转', o.flipY);
    } else if (d.tool === 'keyk') {
      const o = d.options || {};
      fields = ck('close', o.resistance ? '收盘下沿' : '收盘上沿', o.close !== false) + ck('current', o.resistance ? '当日最高' : '当日最低', o.current !== false) + ck('previous', o.resistance ? '前高' : '前低', o.previous !== false);
    } else if (d.tool === 'position') {
      const o = d.options || {};
      fields = '<label>入场价 <input data-setting="entry" type="number" step="any" min="0" value="' + Number(o.entry).toFixed(4) + '"></label><label>止损价 <input data-setting="stop" type="number" step="any" min="0" value="' + Number(o.stop).toFixed(4) + '"></label><label>目标价 <input data-setting="target" type="number" step="any" min="0" value="' + Number(o.target).toFixed(4) + '"></label>'
        + '<label>规划资金(元) <input data-setting="account" type="number" step="any" min="0" placeholder="可留空" value="' + (o.account == null ? '' : o.account) + '"></label><label>风险上限% <input data-setting="riskPercent" type="number" step="any" min="0" max="100" value="' + o.riskPercent + '"></label><label>交易单位(股) <input data-setting="lotSize" type="number" step="1" min="1" value="' + o.lotSize + '"></label>';
    }
    const dragHint = d.tool === 'keyk' ? '关键 K 锚定当日，不随图面拖动。' : '在图表空白处拖动已选图形可平移；Esc 取消选择。';
    settings.innerHTML = '<span class="pro-setting-title">已选 · ' + (TOOL_TITLES[d.tool] || d.tool) + '</span>' + fields + (fields ? '<button type="button" class="pro-apply-settings">应用</button>' : '') + '<span class="pro-setting-hint">' + dragHint + '</span>';
    settings.hidden = false;
  }
  function applySettings() {
    const d = drawings().find((x) => x.id === PRO.selected); if (!d) return;
    const value = (name) => { const el = settings.querySelector('[data-setting="' + name + '"]'); return el ? (el.type === 'checkbox' ? el.checked : el.value) : undefined; };
    let changed = false;
    if (d.tool === 'text') { const text = String(value('text') || '').trim(); if (!text) { toast('文字标注不能为空。'); return; } snapshot(); d.text = text.slice(0, 40); changed = true; }
    else if (d.tool === 'regression') {
      const o = Object.assign({}, d.options), up = Number(value('upper')), dn = Number(value('lower'));
      if (!FINITE(up) || !FINITE(dn) || up < 0 || dn < 0) { toast('上下轨标准差倍数须为非负数。'); return; }
      snapshot(); d.options = { source: String(value('source')), upper: up, lower: dn, extend: value('extend'), fill: value('fill') }; changed = true;
    } else if (d.tool === 'pattern') {
      const opacity = Number(value('opacity')); if (!FINITE(opacity) || opacity < 5 || opacity > 100) { toast('不透明度须在 5–100 之间。'); return; }
      const style = value('style'), palette = value('palette'); if (!['candles', 'line'].includes(style) || !['mono', 'original'].includes(palette)) return;
      snapshot(); d.options = Object.assign({}, d.options, { style, palette, opacity, flipX: value('flipX'), flipY: value('flipY') }); changed = true;
    } else if (d.tool === 'keyk') { snapshot(); d.options = Object.assign({}, d.options, { close: value('close'), current: value('current'), previous: value('previous') }); changed = true; }
    else if (d.tool === 'position') {
      const en = Number(value('entry')), st = Number(value('stop')), ta = Number(value('target')), risk = Number(value('riskPercent')), lot = Number(value('lotSize')), rawAccount = String(value('account') || '').trim(), account = rawAccount === '' ? null : Number(rawAccount);
      if (![en, st, ta].every((v) => FINITE(v) && v > 0) || !((st < en && en < ta) || (ta < en && en < st))) { toast('止损与目标须在入场价两侧，三价均为正数。'); return; }
      if (!FINITE(risk) || risk <= 0 || risk > 100) { toast('风险上限须大于 0 且不超过 100%。'); return; }
      if (!Number.isInteger(lot) || lot < 1 || lot > 1e9) { toast('交易单位须为 1 至 10 亿之间的整数。'); return; }
      if (account !== null && (!FINITE(account) || account <= 0 || account > 1e15)) { toast('规划资金须为正数或留空。'); return; }
      snapshot(); d.options = { entry: en, stop: st, target: ta, account, riskPercent: risk, lotSize: lot };
      d.pts[0] = { x: d.pts[0].x, y: gY(en) }; d.pts[1] = { x: d.pts[0].x, y: gY(st) }; d.pts[2] = { x: d.pts[0].x, y: gY(ta) }; changed = true;
    }
    if (changed) { save(); render(); renderSettings(); syncButtons(); toast('已更新画线设置'); }
  }
  function gY(price) { const g = PRO.geo; return FINITE(g && g.H) ? g.y(price) / g.H : 0; }
  if (settings) {
    settings.addEventListener('click', (ev) => { if (ev.target.closest('.pro-apply-settings')) { ev.preventDefault(); ev.stopPropagation(); applySettings(); } });
    settings.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('input')) { ev.preventDefault(); applySettings(); } ev.stopPropagation(); });
  }
  function undo() { const a = PRO.undo.pop(); if (!a) return; PRO.drawings[a.key] = JSON.parse(a.data); PRO.selected = null; PRO.draft = null; PRO.drag = null; save(); render(); syncButtons(); renderSettings(); }
  function enterPro() { PRO.mode = 'pro'; overlay.hidden = false; baseCanvas.style.visibility = 'hidden'; syncButtons(); render(); }
  function basic() { PRO.mode = 'basic'; PRO.hover = null; PRO.draft = null; PRO.selected = null; overlay.hidden = true; proTip.hidden = true; baseCanvas.style.visibility = ''; syncButtons(); }
  legend.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.classList.contains('pro-legend-reset')) { PRO.hidden = {}; }
    else if (b.dataset.proSeries) { if (isHidden(b.dataset.proSeries)) delete PRO.hidden[b.dataset.proSeries]; else PRO.hidden[b.dataset.proSeries] = true; }
    else return;
    saveHidden(); syncButtons(); if (PRO.mode === 'pro') render();
  });
  toolbar.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.proZoom) {
      if (PRO.mode !== 'pro') enterPro();
      const g = PRO.geo; if (!g) return;
      if (b.dataset.proZoom === 'reset') resetViewport(true);
      else zoomViewport(b.dataset.proZoom === 'in' ? 1 / 1.25 : 1.25, g.left + g.plotW * .5);
      return;
    }
    if (b.dataset.proBasic) { basic(); return; }
    if (b.dataset.proMain) { PRO.main = b.dataset.proMain; PRO.selected = null; enterPro(); return; }
    if (b.dataset.proSub) {
      const k = b.dataset.proSub;
      if (PRO.stock && k === 'amv') { toast('个股日K不含板块活跃度 AMV'); return; }
      if (PRO.subs.includes(k)) { PRO.subs = PRO.subs.filter((q) => q !== k); }
      else { if (PRO.subs.length >= 4) { toast('副图最多同时叠加四个指标，先取消一个。'); return; } PRO.subs.push(k); }
      enterPro(); return;
    }
    if (b.dataset.proTool) { PRO.tool = b.dataset.proTool; PRO.draft = null; PRO.selected = null; if (PRO.mode !== 'pro') enterPro(); else { syncButtons(); render(); } return; }
    if (b.dataset.proAction === 'undo') { undo(); return; }
    if (b.dataset.proAction === 'delete') {
      if (!PRO.selected) return; const ds = drawings(), j = ds.findIndex((d) => d.id === PRO.selected);
      if (j >= 0) { snapshot(); ds.splice(j, 1); } PRO.selected = null; save(); render(); syncButtons(); return;
    }
    if (b.dataset.proAction === 'clear') {
      if (!drawings().length) return; snapshot(); PRO.drawings[boardId()] = []; PRO.selected = null; save(); render(); syncButtons();
    }
  });
  function toast(message) {
    const el = $('toast'); if (!el) return; el.textContent = message; el.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { el.hidden = true; }, 2400);
  }
  stockBar.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-pro-stock-back]')) leaveStock(true);
  });
  document.querySelectorAll('.range-switch [data-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!PRO.view && !PRO.stock) return;
      PRO.view = null; PRO.hover = null; proTip.hidden = true;
      if (PRO.mode === 'pro') { render(); syncButtons(); }
    });
  });
  let lastSig = '';
  function sync() {
    const d = detail(), r = stage.getBoundingClientRect();
    const sig = [PRO.mode, S.mode, S.boardByMode[S.mode], S.range, root.dataset.theme, Math.round(r.width), Math.round(r.height), d && d.chart ? 1 : 0].join('|');
    if (sig === lastSig) return; lastSig = sig;
    if (!d || !d.chart) { overlay.hidden = true; proTip.hidden = true; baseCanvas.style.visibility = ''; return; }
    if (PRO.mode === 'pro') { baseCanvas.style.visibility = 'hidden'; render(); }
  }
  window.setInterval(sync, 120);
  window.addEventListener('resize', () => { lastSig = ''; });
  if (window.MutationObserver) new MutationObserver(() => { if (PRO.mode === 'pro') render(); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  // 首次打开即进入专业视图时，先解除叠加层的 hidden 属性；否则隐藏元素量不到尺寸，同步循环也不会自行恢复。
  if (PRO.mode === 'pro') enterPro(); else syncButtons();
  PRO.openStock = openStock; PRO.leaveStock = leaveStock; PRO.zoom = zoomViewport; PRO.resetViewport = resetViewport;
  window.__SOLAR_PRO_INSIGHTS__ = PRO;
})();
