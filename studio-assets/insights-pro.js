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
  const PRO = {
    mode: 'basic', main: 'ma', subs: ['jrs3', 'amv'], tool: 'select',
    drawings: {}, selected: null, draft: null, hover: null, undo: [], geo: null,
    engine: 'solar-pro-canvas-v1', draws: 0, lastBoard: ''
  };
  try { PRO.drawings = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (_) { PRO.drawings = {}; }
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
    ['rsi', 'RSI'], ['vol', '量能'], ['mom', '动量']
  ];
  const TOOLS = [
    ['select', '光标'], ['trend', '趋势线'], ['ray', '射线'], ['hline', '水平线'],
    ['vline', '垂直线'], ['rect', '矩形'], ['arrow', '箭头'], ['measure', '测量'],
    ['fib', '黄金分割'], ['text', '文字标注']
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
  toolbar.innerHTML = html;
  const chartTop = stage.closest('.chart-card').querySelector('.chart-top');
  chartTop.insertAdjacentElement('afterend', toolbar);

  function syncButtons() {
    toolbar.querySelectorAll('[data-pro-main]').forEach((b) => {
      const on = b.dataset.proMain === PRO.main && PRO.mode === 'pro';
      b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on);
    });
    toolbar.querySelectorAll('[data-pro-sub]').forEach((b) => {
      const on = PRO.subs.includes(b.dataset.proSub);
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
  }
  function detail() {
    const m = DATA.modes[S.mode];
    return m && m.details ? m.details[S.boardByMode[S.mode]] || null : null;
  }
  function boardId() { return S.mode + ':' + S.boardByMode[S.mode]; }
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
    const n0 = d.chart.bars.length, start = Math.max(0, n0 - S.range);
    const bars = d.chart.bars.slice(start), lines = {};
    Object.keys(d.chart.lines || {}).forEach((k) => { lines[k] = (d.chart.lines[k] || []).slice(start); });
    if (!lines.MOM10) {
      lines.MOM10 = bars.map((b, i) => {
        const j = i - 10;
        if (j < 0) return null;
        const prev = bars[j][4], cur = b[4];
        return FINITE(prev) && FINITE(cur) && prev ? (cur - prev) / Math.abs(prev) * 100 : null;
      });
    }
    return { d, bars, lines, start, total: n0 };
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
    if (key === 'jrs3') return { title: 'JRS3', series: [['JRS3', c.purple, 'RSI3']] };
    if (key === 'macd') return { title: 'MACD', series: [['DIF', c.gold], ['DEA', c.sky]] };
    if (key === 'kdj') return { title: 'KDJ', series: [['K', c.gold], ['D', c.sky], ['J', c.purple]], range: [0, 100] };
    if (key === 'rsi') return { title: 'RSI', series: [['RSI6', c.gold], ['RSI12', c.sky], ['RSI24', c.purple]], range: [0, 100] };
    if (key === 'vol') return { title: '量能均线', series: [['VOL MA5', c.gold, 'VOL_MA5'], ['VOL MA10', c.sky, 'VOL_MA10']] };
    return { title: '动量 MOM10', series: [['MOM10', c.gold, 'MOM10']] };
  }
  function activeSubs() { return SUBS.map((x) => x[0]).filter((k) => PRO.subs.includes(k)); }
  function drawLineTool(ctx, d, g, c, selected) {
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
    const rect = overlay.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    overlay.hidden = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5), bw = Math.round(rect.width * dpr), bh = Math.round(rect.height * dpr);
    if (overlay.width !== bw || overlay.height !== bh) { overlay.width = bw; overlay.height = bh; }
    const W = rect.width, H = rect.height, ctx = overlay.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const c = colors(), bars = view.bars, lines = view.lines, n = bars.length;
    const left = W < 420 ? 40 : 50, right = W < 420 ? 7 : 12, top = 8, bottom = 23;
    const plotW = W - left - right, step = plotW / n, x = (i) => left + (i + .5) * step;
    const subs = activeSubs(), gap = 15;
    const innerH = H - top - bottom - gap * (subs.length + 1);
    const mainFrac = subs.length ? (subs.length >= 3 ? .51 : .56) : .76;
    const mainH = innerH * mainFrac, volH = innerH * (subs.length ? .12 : .24), subTotal = innerH - mainH - volH;
    const mainTop = top, mainBottom = mainTop + mainH, volTop = mainBottom + gap, volBottom = volTop + volH;
    let subTop = volBottom + gap;
    const defs = mainDefs();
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
    vols.forEach((v, i) => { const h = v / vmax * volH, up = bars[i][4] >= bars[i][1]; ctx.fillStyle = up ? c.up + 'bb' : c.down + 'bb'; ctx.fillRect(x(i) - cw / 2, volBottom - h, cw, Math.max(1, h)); });
    if (PRO.subs.includes('vol')) {
      ['VOL_MA5', 'VOL_MA10'].forEach((k, j) => { const vy = (v) => volBottom - v / vmax * volH; strokeSeries(ctx, lines[k] || [], x, vy, j ? c.sky : c.gold, 1.2); });
    }
    // 副图面板
    const subGeo = {};
    const subH = subs.length ? subTotal / subs.length : 0;
    subs.forEach((key, j) => {
      const st = subTop + j * (subH + gap), sb = st + subH, def = subDefs(key), all = [];
      def.series.forEach((s) => { const arr = lines[s[2] || s[0]] || []; arr.forEach((v) => { if (FINITE(v)) all.push(v); }); });
      if (key === 'macd') { lines.MACD.forEach((v) => { if (FINITE(v)) all.push(v); }); all.push(0); }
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
      if (key === 'macd') {
        const a = lines.MACD || [];
        a.forEach((v, i) => { if (!FINITE(v)) return; const yy = sy(v), zero = sy(0); ctx.fillStyle = v >= 0 ? c.up + 'cc' : c.down + 'cc'; ctx.fillRect(x(i) - cw / 2, Math.min(yy, zero), cw, Math.max(1, Math.abs(zero - yy))); });
      }
      def.series.forEach((s) => strokeSeries(ctx, lines[s[2] || s[0]] || [], x, sy, s[1], 1.25));
    });
    // 时间轴
    ctx.fillStyle = c.txt; ctx.textAlign = 'center'; ctx.font = '10px Consolas, "Microsoft YaHei UI", monospace';
    const tickCount = W < 420 ? 4 : 6;
    for (let j = 0; j < tickCount; j++) { const i = Math.round(j * (n - 1) / Math.max(1, tickCount - 1)); ctx.fillText(String(bars[i][0]).slice(5, 10), clamp(x(i), left + 15, W - right - 15), H - 8); }
    PRO.geo = { W, H, left, right, top, bottom, plotW, step, x, mainTop, mainBottom, volTop, volBottom, subGeo, y, syMain: y, invPrice, yvals: sc.ticks, view, defs, subs, n, mainH };
    // 用户画线，使用归一化坐标保存，窗口变化仍能定位
    drawings().forEach((d) => drawLineTool(ctx, d, PRO.geo, c, d.id === PRO.selected));
    if (PRO.draft) drawLineTool(ctx, PRO.draft, PRO.geo, c, false);
    if (PRO.hover != null) drawCrosshair(ctx, PRO.hover, c);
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
      def.series.forEach((s) => rows.push(row(prefix + s[0], fmt(valAt(v.lines, s[2] || s[0], idx), key === 'vol' ? 1 : 2))));
      if (key === 'macd') rows.push(row('MACD', fmt(valAt(v.lines, 'MACD', idx), 3)));
    });
    rows.push('<span class="tip-rule"></span>' + row('绘图', drawings().length + ' 条'));
    proTip.innerHTML = rows.join(''); proTip.hidden = false;
    const tw = proTip.offsetWidth, th = proTip.offsetHeight;
    proTip.style.left = Math.round(xx > g.W / 2 ? Math.max(4, xx - tw - 14) : Math.min(g.W - tw - 4, xx + 14)) + 'px';
    proTip.style.top = Math.round(Math.max(4, Math.min(g.H - th - 4, (g.mainTop + g.mainBottom) / 2 - th / 2))) + 'px';
  }
  function row(k, v, tone) { return '<div class="tip-row"><span>' + k + '</span><span' + (FINITE(tone) ? ' style="color:' + (tone >= 0 ? colors().up : colors().down) + '"' : '') + '>' + v + '</span></div>'; }

  /* ----- 绘图交互 ----- */
  const TOOL_COLORS = { trend: 'gold', ray: 'sky', hline: 'purple', vline: 'purple', rect: 'gold', arrow: 'up', measure: 'sky', fib: 'gold', text: 'white' };
  function pos(ev) { const r = overlay.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top, r }; }
  function snapshot() {
    const k = boardId(); PRO.undo.push({ key: k, data: JSON.stringify(PRO.drawings[k] || []) });
    if (PRO.undo.length > 40) PRO.undo.shift();
  }
  function finalize(d) {
    const g = PRO.geo, W = g.W, H = g.H;
    const colorMap = { gold: colors().gold, sky: colors().sky, purple: colors().purple, up: colors().up, down: colors().down, white: colors().white };
    d.id = 'd' + Date.now() + Math.floor(Math.random() * 1000); d.color = colorMap[d.color] || colors().gold;
    snapshot(); drawings().push(d); save(); PRO.selected = d.id; PRO.draft = null; render(); syncButtons();
  }
  function hit(px, py) {
    const g = PRO.geo, ds = drawings(), W = g.W, H = g.H;
    for (let j = ds.length - 1; j >= 0; j--) {
      const d = ds[j], pts = d.pts.map((p) => [p.x * W, p.y * H]);
      const dist = (a, b, c, e) => { const dx = c - a, dy = e - b, dd = dx * dx + dy * dy; if (!dd) return Math.hypot(px - a, py - b); let t = ((px - a) * dx + (py - b) * dy) / dd; t = clamp(t, 0, 1); return Math.hypot(px - (a + t * dx), py - (b + t * dy)); };
      if (d.tool === 'hline' && Math.abs(py - pts[0][1]) < 6) return d;
      if (d.tool === 'vline' && Math.abs(px - pts[0][0]) < 6) return d;
      if (d.tool === 'text' && Math.abs(px - pts[0][0]) < 48 && Math.abs(py - pts[0][1] + 9) < 14) return d;
      if (d.tool === 'rect' && pts[1]) { const x = Math.min(pts[0][0], pts[1][0]), q = Math.min(pts[0][1], pts[1][1]); if (px >= x && px <= Math.max(pts[0][0], pts[1][0]) && py >= q && py <= Math.max(pts[0][1], pts[1][1])) return d; }
      if (pts[1] && dist(pts[0][0], pts[0][1], pts[1][0], pts[1][1]) < 7) return d;
    }
    return null;
  }
  overlay.addEventListener('pointerdown', (ev) => {
    if (PRO.mode !== 'pro' || !PRO.geo) return;
    overlay.focus({ preventScroll: true });
    const p = pos(ev), g = PRO.geo;
    if (PRO.tool === 'select') {
      const d = hit(p.x, p.y); PRO.selected = d ? d.id : null; PRO.hover = clamp(Math.round((p.x - g.left) / g.step - .5), 0, g.n - 1); render(); syncButtons(); return;
    }
    if (p.x < g.left || p.x > g.W - g.right || p.y < g.mainTop || p.y > g.mainBottom) return;
    ev.preventDefault();
    const nx = p.x / g.W, ny = p.y / g.H;
    if (PRO.draft) {
      PRO.draft.pts[1] = { x: nx, y: ny, px: p.x, py: p.y }; return;
    }
    if (['hline', 'vline', 'text'].includes(PRO.tool)) {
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
    if (PRO.draft) {
      PRO.draft.pts[1] = { x: p.x / g.W, y: p.y / g.H, px: p.x, py: p.y }; PRO.hover = null; proTip.hidden = true; render(); return;
    }
    if (p.x >= g.left && p.x <= g.W - g.right && p.y >= g.mainTop && p.y <= g.mainBottom) {
      const idx = clamp(Math.round((p.x - g.left) / g.step - .5), 0, g.n - 1);
      if (PRO.hover !== idx || proTip.hidden) { PRO.hover = idx; render(); }
    } else if (PRO.hover != null) { PRO.hover = null; proTip.hidden = true; render(); }
  });
  overlay.addEventListener('pointerup', (ev) => {
    if (!PRO.draft) return;
    const p = pos(ev), q = PRO.draft.pts[0];
    if (PRO.draft.pts.length < 2 || Math.hypot(p.x - q.px, p.y - q.py) < 4) { PRO.draft.pts = [q]; return; }
    const d = PRO.draft; d.pts = d.pts.map((z) => ({ x: z.x, y: z.y })); finalize(d);
  });
  overlay.addEventListener('pointerleave', () => { if (!PRO.draft) { PRO.hover = null; proTip.hidden = true; render(); } });
  overlay.addEventListener('keydown', (ev) => {
    const g = PRO.geo; if (!g) return;
    if (ev.key === 'Escape') { PRO.draft = null; PRO.selected = null; render(); syncButtons(); return; }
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
  function undo() { const a = PRO.undo.pop(); if (!a) return; PRO.drawings[a.key] = JSON.parse(a.data); PRO.selected = null; PRO.draft = null; save(); render(); syncButtons(); }
  function enterPro() { PRO.mode = 'pro'; overlay.hidden = false; baseCanvas.style.visibility = 'hidden'; syncButtons(); render(); }
  function basic() { PRO.mode = 'basic'; PRO.hover = null; PRO.draft = null; PRO.selected = null; overlay.hidden = true; proTip.hidden = true; baseCanvas.style.visibility = ''; syncButtons(); }
  toolbar.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.proBasic) { basic(); return; }
    if (b.dataset.proMain) { PRO.main = b.dataset.proMain; PRO.selected = null; enterPro(); return; }
    if (b.dataset.proSub) {
      const k = b.dataset.proSub;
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
  syncButtons();
  window.__SOLAR_PRO_INSIGHTS__ = PRO;
})();
