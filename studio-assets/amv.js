/* 小太阳研究台 · 市场活跃度。原生 DOM + Canvas + SVG，全部为自有实现。 */
(function () {
  'use strict';
  const DATA = window.__SOLAR_AMV__;
  if (!DATA || !DATA.periods) return;
  const $ = id => document.getElementById(id);
  const NS = Math;
  const COLORS = { gold: '#efb95c', gold2: '#ffd58b', silver: '#cbd5df', up: '#ff5b81', down: '#2dd4b0', sky: '#5ec9ed', grid: '#1b2834', zero: '#304150', text: '#71869a', ink: '#e5edf4', bg: '#0c1219' };
  const SERIES_COLORS = ['#efb95c', '#e58bd9', '#69c9ea', '#b5d66d', '#ff8d7c', '#929cff', '#f0d47c', '#75dcc4', '#d4a0ff', '#ffad72'];
  const state = { period: '1', selectedKind: 'board', selectedKey: DATA.detailKey, boardSort: 'desc', boardDir: 'all', stockQuery: '', expanded: false, hoverMarket: null, hoverContrib: null, activeSeries: null, showMa: true, showArea: true };
  window.__SOLAR_AMV_STATE__ = state;
  window.__SOLAR_AMV_UI__ = { engine: 'solar-canvas-svg-v1', draws: 0, asOfDate: DATA.asOfDate || '' };

  /* Visible archive labels follow the immutable release actually loaded. */
  const snapshotDate = String(DATA.asOfDate || '');
  const snapshotTime = String(DATA.asOf || '').match(/T(\d{2}:\d{2})/);
  const snapshotCutoff = snapshotDate ? snapshotDate + (snapshotTime ? ' ' + snapshotTime[1] : '') : '—';
  const archiveDateEl = $('archive-date'); if (archiveDateEl) archiveDateEl.textContent = snapshotDate || '—';
  const cutoffEl = $('data-cutoff'); if (cutoffEl) cutoffEl.textContent = snapshotCutoff;
  const footerNoteEl = $('snapshot-footer-note');
  if (footerNoteEl) footerNoteEl.textContent = snapshotDate ? `数据为 ${snapshotDate} 收盘后的真实归档。` : '数据日期暂不可用。';

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const finite = v => typeof v === 'number' && isFinite(v);
  const tone = v => finite(v) && v > 0.0000001 ? 'pos' : finite(v) && v < -0.0000001 ? 'neg' : 'flat';
  function signed(v, n) {
    if (!finite(v)) return '—';
    n = n == null ? 2 : n;
    let s = Math.abs(v).toFixed(n);
    if (!/[1-9]/.test(s)) return s;
    return (v > 0 ? '+' : '−') + s;
  }
  const pct = (v, n) => finite(v) ? signed(v, n == null ? 2 : n) + '%' : '—';
  const plain = (v, n) => finite(v) ? v.toFixed(n == null ? 2 : n) : '—';
  const period = () => DATA.periods[state.period];
  function timeLabel(t, multi) {
    if (!t) return '';
    const tm = String(t).slice(11, 16), d = String(t).slice(5, 10);
    return multi ? d + ' ' + tm : tm;
  }
  function dayLabel(t) { return t ? String(t).slice(5, 10) : ''; }

  /* ---------- small responsive canvas helper ---------- */
  function fit(canvas) {
    const r = canvas.getBoundingClientRect();
    const w = Math.round(r.width), h = Math.round(r.height);
    if (w < 20 || h < 20) return null;
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2.5);
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }
  function niceNum(range, round) {
    if (!(range > 0)) return 0;
    const exp = NS.floor(NS.log10(range)), f = range / NS.pow(10, exp);
    let nf;
    if (round) nf = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
    else nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
    return nf * NS.pow(10, exp);
  }
  function scaleFor(min, max, count) {
    if (min === max) { min -= 1; max += 1; }
    const pad = (max - min) * .06; min -= pad; max += pad;
    const step = niceNum(niceNum(max - min, false) / (count - 1), true) || (max - min) / (count - 1);
    const lo = NS.floor(min / step) * step, hi = NS.ceil(max / step) * step;
    const ticks = []; for (let v = lo; v <= hi + step * .25; v += step) ticks.push(NS.abs(v) < step * 1e-7 ? 0 : v);
    return { lo, hi, ticks };
  }
  function drawAxes(ctx, g, xs, labels, yFormat, colors) {
    ctx.save();
    ctx.font = '10px ' + (getComputedStyle(document.body).fontFamily || 'sans-serif');
    ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    for (const t of g.ticks) {
      const y = g.y(t); const zero = NS.abs(t) < 1e-9;
      ctx.beginPath(); ctx.strokeStyle = zero ? COLORS.zero : COLORS.grid; ctx.lineWidth = 1;
      ctx.setLineDash(zero ? [3, 4] : []); ctx.moveTo(g.l, NS.round(y) + .5); ctx.lineTo(g.w - g.r, NS.round(y) + .5); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = COLORS.text; ctx.fillText(yFormat(t), g.l - 8, y);
    }
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center';
    for (let i = 0; labels && i < xs.length && i < labels.length; i++) {
      const x = xs[i]; const last = i === xs.length - 1;
      ctx.fillStyle = COLORS.text; ctx.fillText(labels[i], x, g.h - 7);
    }
    ctx.restore();
  }

  /* ---------- main market curve ---------- */
  let geomMarket = null;
  function drawMarket() {
    const canvas = $('market-chart'), f = fit(canvas); if (!f) return;
    const { ctx, w, h } = f, P = period(), pts = P.curve.points, n = pts.length;
    if (!n) return;
    const g = { w, h, l: 50, r: 15, t: 14, b: 27 };
    const vals = [0];
    for (const p of pts) { if (finite(p[1])) vals.push(p[1]); if (state.showMa && finite(p[2])) vals.push(p[2]); }
    const sc = scaleFor(NS.min(...vals), NS.max(...vals), 5);
    g.lo = sc.lo; g.hi = sc.hi; g.ticks = sc.ticks;
    g.x = i => g.l + (n === 1 ? .5 : i / (n - 1)) * (w - g.l - g.r);
    g.y = v => g.t + (g.hi - v) / (g.hi - g.lo) * (h - g.t - g.b);
    const multi = P.days > 1, xs = g.xs = pts.map((_, i) => g.x(i)), labels = [];
    for (let i = 0; i < 6; i++) { let idx = NS.round(i * (n - 1) / 5); if (i === 0) idx = 0; if (i === 5) idx = n - 1; labels.push(timeLabel(pts[idx][0], multi)); }
    drawAxes(ctx, g, [], [], v => pct(v, 1));
    // X labels are drawn separately so that six evenly spaced ticks stay readable.
    ctx.save(); ctx.font = '10px ' + getComputedStyle(document.body).fontFamily; ctx.fillStyle = COLORS.text; ctx.textBaseline = 'alphabetic';
    for (let i = 0; i < 6; i++) { const idx = i === 0 ? 0 : i === 5 ? n - 1 : NS.round(i * (n - 1) / 5); ctx.textAlign = i === 0 ? 'left' : i === 5 ? 'right' : 'center'; ctx.fillText(labels[i], g.x(idx), h - 7); }
    ctx.restore();
    const linePath = (getY) => { ctx.beginPath(); let started = false; for (let i = 0; i < n; i++) { const v = getY(pts[i]); if (!finite(v)) { started = false; continue; } const x = g.x(i), y = g.y(v); if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y); } };
    if (state.showArea) {
      ctx.save(); linePath(p => p[1]); ctx.lineTo(g.x(n - 1), h - g.b); ctx.lineTo(g.x(0), h - g.b); ctx.closePath();
      const gr = ctx.createLinearGradient(0, g.t, 0, h - g.b); gr.addColorStop(0, 'rgba(239,185,92,.25)'); gr.addColorStop(.62, 'rgba(239,185,92,.065)'); gr.addColorStop(1, 'rgba(239,185,92,0)'); ctx.fillStyle = gr; ctx.fill(); ctx.restore();
    }
    if (state.showMa) { ctx.save(); linePath(p => p[2]); ctx.strokeStyle = 'rgba(203,213,223,.62)'; ctx.lineWidth = 1.05; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore(); }
    ctx.save(); linePath(p => p[1]); ctx.strokeStyle = COLORS.gold; ctx.lineWidth = 1.85; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.shadowColor = 'rgba(239,185,92,.2)'; ctx.shadowBlur = 3; ctx.stroke(); ctx.restore();
    const lp = pts[n - 1]; if (finite(lp[1])) { ctx.save(); ctx.beginPath(); ctx.arc(g.x(n - 1), g.y(lp[1]), 3.1, 0, NS.PI * 2); ctx.fillStyle = COLORS.gold2; ctx.fill(); ctx.strokeStyle = '#0d131a'; ctx.lineWidth = 1.4; ctx.stroke(); ctx.restore(); }
    const idx = state.hoverMarket;
    if (idx != null && idx >= 0 && idx < n) {
      const x = g.x(idx), p = pts[idx]; ctx.save(); ctx.beginPath(); ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(202,217,232,.42)'; ctx.lineWidth = 1; ctx.moveTo(NS.round(x) + .5, g.t); ctx.lineTo(NS.round(x) + .5, h - g.b + 2); ctx.stroke(); ctx.setLineDash([]);
      if (finite(p[1])) { ctx.beginPath(); ctx.arc(x, g.y(p[1]), 3.6, 0, NS.PI * 2); ctx.fillStyle = COLORS.gold2; ctx.fill(); ctx.strokeStyle = '#111a23'; ctx.lineWidth = 1.5; ctx.stroke(); }
      if (state.showMa && finite(p[2])) { ctx.beginPath(); ctx.arc(x, g.y(p[2]), 2.7, 0, NS.PI * 2); ctx.fillStyle = COLORS.silver; ctx.fill(); }
      ctx.restore(); showMarketTip(idx);
    } else { $('market-tip').hidden = true; }
    geomMarket = g; window.__SOLAR_AMV_UI__.draws++;
    canvas.setAttribute('aria-label', `全市场${P.label}活跃指数分时图。${timeLabel(pts[0][0], multi)} 至 ${timeLabel(pts[n - 1][0], multi)}，${n} 个采样点，期末 ${pct(pts[n - 1][1], 2)}。方向键可查看逐点数值。`);
  }
  function showMarketTip(i) {
    const P = period(), p = P.curve.points[i], tip = $('market-tip'); if (!p) return;
    tip.innerHTML = `<strong>${esc(String(p[0]).slice(0, 16).replace('T', ' '))}</strong><div class="tip-row"><i style="background:${COLORS.gold}"></i><span>活跃指数</span><b class="${tone(p[1])}">${pct(p[1], 2)}</b></div><div class="tip-row"><i style="background:${COLORS.silver}"></i><span>MA10 · 10期均值</span><b>${pct(p[2], 2)}</b></div>`;
    const g = geomMarket; if (!g) return; const x = g.x(i); tip.hidden = false;
    const tw = tip.offsetWidth || 178;
    tip.style.left = Math.round(x > g.w * .64 ? NS.max(6, x - tw - 13) : NS.min(g.w - tw - 6, x + 12)) + 'px'; tip.style.top = '13px';
  }

  /* ---------- contributor curves ---------- */
  let geomContrib = null;
  function drawContrib() {
    const canvas = $('contrib-chart'), f = fit(canvas); if (!f) return;
    const { ctx, w, h } = f, P = period(), series = P.contributors, n = NS.max(...series.map(s => s.points.length), 1);
    const g = { w, h, l: 50, r: 13, t: 14, b: 27 }, vals = [0];
    for (const s of series) for (const p of s.points) if (finite(p[1])) vals.push(p[1]);
    const sc = scaleFor(NS.min(...vals), NS.max(...vals), 5); g.lo = sc.lo; g.hi = sc.hi; g.ticks = sc.ticks;
    g.x = i => g.l + (n === 1 ? .5 : i / (n - 1)) * (w - g.l - g.r); g.y = v => g.t + (g.hi - v) / (g.hi - g.lo) * (h - g.t - g.b);
    const multi = P.days > 1, base = series.reduce((a, s) => s.points.length > a.length ? s.points : a, []), xs = [];
    for (let i = 0; i < 6; i++) xs.push(g.x(i === 0 ? 0 : i === 5 ? n - 1 : NS.round(i * (n - 1) / 5)));
    drawAxes(ctx, g, xs, [], v => signed(v, 2) + '%', COLORS);
    ctx.save(); ctx.font = '10px ' + getComputedStyle(document.body).fontFamily; ctx.fillStyle = COLORS.text; ctx.textBaseline = 'alphabetic';
    for (let i = 0; i < 6; i++) { const idx = i === 0 ? 0 : i === 5 ? n - 1 : NS.round(i * (n - 1) / 5), p = base[idx]; ctx.textAlign = i === 0 ? 'left' : i === 5 ? 'right' : 'center'; ctx.fillText(timeLabel(p ? p[0] : '', multi), xs[i], h - 7); }
    ctx.restore();
    series.forEach((s, si) => {
      const dim = state.activeSeries != null && state.activeSeries !== si;
      ctx.save(); ctx.globalAlpha = dim ? .2 : .92; ctx.strokeStyle = SERIES_COLORS[si % SERIES_COLORS.length]; ctx.lineWidth = state.activeSeries === si ? 2.7 : 1.45; ctx.lineJoin = 'round'; ctx.beginPath(); let started = false;
      s.points.forEach((p, i) => { if (!finite(p[1])) { started = false; return; } const x = g.x(i), y = g.y(p[1]); if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y); }); ctx.stroke();
      if (!dim && s.points.length) { const lp = s.points[s.points.length - 1]; if (finite(lp[1])) { ctx.beginPath(); ctx.arc(g.x(s.points.length - 1), g.y(lp[1]), state.activeSeries === si ? 3.3 : 2.1, 0, NS.PI * 2); ctx.fillStyle = SERIES_COLORS[si % SERIES_COLORS.length]; ctx.fill(); } }
      ctx.restore();
    });
    const idx = state.hoverContrib;
    if (idx != null && idx >= 0 && idx < n) {
      const x = g.x(idx); ctx.save(); ctx.beginPath(); ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(202,217,232,.4)'; ctx.lineWidth = 1; ctx.moveTo(NS.round(x) + .5, g.t); ctx.lineTo(NS.round(x) + .5, h - g.b + 2); ctx.stroke(); ctx.setLineDash([]);
      series.forEach((s, si) => { const p = s.points[idx]; if (!p || !finite(p[1])) return; ctx.beginPath(); ctx.arc(x, g.y(p[1]), 2.9, 0, NS.PI * 2); ctx.fillStyle = SERIES_COLORS[si % SERIES_COLORS.length]; ctx.fill(); ctx.strokeStyle = COLORS.bg; ctx.lineWidth = 1; ctx.stroke(); });
      ctx.restore(); showContribTip(idx);
    } else { $('contrib-tip').hidden = true; }
    geomContrib = g;
    canvas.setAttribute('aria-label', `指数贡献演变图，${series.length} 个板块，${P.label} ${n} 个时点。最高期末贡献 ${esc(series.slice().sort((a,b)=>b.points[b.points.length-1][1]-a.points[a.points.length-1][1])[0].name)}。方向键可查看各时点贡献。`);
  }
  function showContribTip(i) {
    const series = period().contributors, tip = $('contrib-tip'), base = series.reduce((a, s) => s.points.length > a.length ? s.points : a, []), p = base[i]; if (!p) return;
    const at = series.map((s, si) => ({ name: s.name, color: SERIES_COLORS[si % SERIES_COLORS.length], v: s.points[i] ? s.points[i][1] : null, si })).filter(x => finite(x.v)).sort((a, b) => NS.abs(b.v) - NS.abs(a.v)).slice(0, 4);
    tip.innerHTML = `<strong>${esc(String(p[0]).slice(0, 16).replace('T', ' '))}</strong>` + at.map(x => `<div class="tip-row"><i style="background:${x.color}"></i><span>${esc(x.name)}</span><b class="${tone(x.v)}">${pct(x.v, 2)}</b></div>`).join('') + '<small>按该时点贡献绝对值取前四</small>';
    const g = geomContrib; if (!g) return; const x = g.x(i); tip.hidden = false; const tw = tip.offsetWidth || 185;
    tip.style.left = Math.round(x > g.w * .64 ? NS.max(6, x - tw - 13) : NS.min(g.w - tw - 6, x + 12)) + 'px'; tip.style.top = '13px';
  }
  function renderLegend() {
    const P = period(), ol = $('contrib-legend');
    ol.innerHTML = P.contributors.map((s, i) => { const last = s.points[s.points.length - 1]; const v = last ? last[1] : null; return `<li><button type="button" data-legend="${i}" title="查看 ${esc(s.name)}"><i style="background:${SERIES_COLORS[i % SERIES_COLORS.length]}"></i><span>${esc(s.name)}</span><b class="${tone(v)}">${pct(v, 2)}</b></button></li>`; }).join('');
    ol.querySelectorAll('button[data-legend]').forEach(btn => {
      const si = +btn.dataset.legend;
      btn.addEventListener('mouseenter', () => { state.activeSeries = si; drawContrib(); });
      btn.addEventListener('mouseleave', () => { state.activeSeries = null; drawContrib(); });
      btn.addEventListener('focus', () => { state.activeSeries = si; drawContrib(); });
      btn.addEventListener('blur', () => { state.activeSeries = null; drawContrib(); });
      btn.addEventListener('click', () => { const s = P.contributors[si]; if (s) selectEntity('board', s.key); });
    });
  }

  /* ---------- small, fully local SVG sparklines ---------- */
  let sparkSeq = 0;
  function sparkSvg(points, color, width, height, opts) {
    opts = opts || {}; const w = width || 64, h = height || 24, pad = opts.pad == null ? 2 : opts.pad;
    const clean = (points || []).filter(p => finite(p[1])); if (clean.length < 2) return '';
    const ys = clean.map(p => p[1]); let lo = NS.min(...ys), hi = NS.max(...ys); if (lo === hi) { lo -= 1; hi += 1; }
    const x = i => i / (clean.length - 1) * w, y = v => pad + (hi - v) / (hi - lo) * (h - pad * 2);
    const pts = clean.map((p, i) => x(i).toFixed(2) + ',' + y(p[1]).toFixed(2)).join(' ');
    const id = 'sg' + (++sparkSeq); let extra = '';
    if (opts.area) extra += `<path d="M0 ${h} L${clean.map((p, i) => x(i).toFixed(2) + ' ' + y(p[1]).toFixed(2)).join(' L')} L${w} ${h} Z" fill="url(#${id})"/>`;
    if (opts.secondary) { const sec = opts.secondary.filter(p => finite(p[1])); if (sec.length >= 2) { const sys = sec.map(p => p[1]), slo = NS.min(...ys, ...sys), shi = NS.max(...ys, ...sys); const sy = v => pad + (shi - v) / (shi - slo) * (h - pad * 2); extra += `<polyline points="${sec.map((p, i) => (i / (sec.length - 1) * w).toFixed(2) + ',' + sy(p[1]).toFixed(2)).join(' ')}" fill="none" stroke="${opts.secondaryColor || COLORS.silver}" stroke-width="${opts.secondaryWidth || 1.05}" opacity=".62" stroke-linejoin="round"/>`; } }
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true" focusable="false"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".24"/><stop offset="1" stop-color="${color}" stop-opacity=".015"/></linearGradient></defs>${extra}<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${opts.stroke || 1.25}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
  }

  /* ---------- contribution lists ---------- */
  function sparkFor(key) {
    const c = DATA.compacts[key]; if (!c) return '<span class="no-spark">—</span>';
    const arr = c.amv && c.amv.length ? c.amv : c.price;
    if (!arr || arr.length < 2) return '<span class="no-spark">—</span>';
    const t = tone(c.amvPct);
    const col = t === 'pos' ? COLORS.up : t === 'neg' ? COLORS.down : COLORS.gold;
    return sparkSvg(arr, col, 64, 24, { stroke: 1.2 });
  }
  function renderBoardList() {
    const P = period(), all = P.boards.slice().sort((a, b) => state.boardSort === 'desc' ? b.net - a.net : a.net - b.net);
    const rows = all.filter((r) => state.boardDir === 'all' || (state.boardDir === 'positive' ? r.net > 0 : r.net < 0));
    $('board-list').innerHTML = rows.map((r, i) => `<button type="button" class="rank-row" role="option" data-kind="board" data-key="${esc(r.key)}" aria-selected="${state.selectedKind === 'board' && state.selectedKey === r.key}" title="${esc(r.name)} ${esc(r.code)}"><span class="rank-no">${String(r.rank == null ? i + 1 : r.rank).padStart(2, '0')}</span><span class="rank-id"><span class="rank-name">${esc(r.name)}</span><span class="rank-code">${esc(r.code)}</span></span><span class="rank-net ${tone(r.net)}">${pct(r.net, 2)}</span><span class="rank-spark">${sparkFor(r.key)}</span></button>`).join('');
    $('board-sort').textContent = state.boardSort === 'desc' ? '贡献 ↓' : '贡献 ↑'; $('board-sort').setAttribute('aria-pressed', String(state.boardSort === 'desc'));
    $('board-total').textContent = `申万二级 · ${rows.length}${state.boardDir === 'all' ? '' : ' / ' + all.length}`; $('board-count-foot').textContent = rows.length;
    document.querySelectorAll('[data-board-dir]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.boardDir === state.boardDir)));
  }
  function filteredStocks() {
    const P = period(), q = state.stockQuery.trim().toLowerCase();
    const rows = q ? P.stocks.filter(r => String(r.name).toLowerCase().includes(q) || String(r.code).toLowerCase().includes(q) || r.key.toLowerCase().includes(q)) : P.stocks;
    return { P, q, rows };
  }
  function renderStockList() {
    const { P, q, rows } = filteredStocks(), limit = state.expanded ? rows.length : (q ? 80 : 60), shown = rows.slice(0, limit), list = $('stock-list');
    $('stock-total').textContent = q ? `匹配 ${rows.length} 只 · 全 A ${P.stockTotal}` : `全 A · ${P.stockTotal}`;
    if (!shown.length) { list.innerHTML = `<div class="rank-empty"><b>没有找到“${esc(state.stockQuery)}”</b>试试股票简称或六位代码，例如「北方稀土」或「600111」。</div>`; $('stock-foot').textContent = '当前归档的贡献榜里没有匹配项'; return; }
    list.innerHTML = shown.map((r, i) => `<button type="button" class="rank-row" role="option" data-kind="stock" data-key="${esc(r.key)}" aria-selected="${state.selectedKind === 'stock' && state.selectedKey === r.key}" title="${esc(r.name)} ${esc(r.code)}"><span class="rank-no">${String(r.rank == null ? i + 1 : r.rank).padStart(2, '0')}</span><span class="rank-id"><span class="rank-name">${esc(r.name)}</span><span class="rank-code">${esc(r.code)}</span></span><span class="rank-net ${tone(r.net)}">${pct(r.net, 2)}</span><span class="rank-spark">${sparkFor(r.key)}</span></button>`).join('');
    $('stock-foot').textContent = q ? `找到 ${rows.length} 只${rows.length > shown.length ? '，展示前 ' + shown.length + ' 只' : ''} · 按贡献从高到低` : `${state.expanded ? '完整贡献榜' : '贡献榜前'} ${shown.length} 只 / 全 A ${P.stockTotal} · 归档 ${P.stocks.length} 只，可搜索名称或代码`;
    const more = $('stock-more'); if (more) { more.hidden = !rows.length || rows.length <= (q ? 80 : 60); more.textContent = state.expanded ? '收起到前 60 只' : `显示完整榜单 · ${rows.length} 只`; more.setAttribute('aria-expanded', String(state.expanded)); }
  }
  function syncSelection() {
    document.querySelectorAll('.rank-row').forEach(el => el.setAttribute('aria-selected', String(el.dataset.kind === state.selectedKind && el.dataset.key === state.selectedKey)));
  }
  function selectEntity(kind, key) {
    state.selectedKind = kind; state.selectedKey = key; syncSelection(); renderDetail();
  }

  /* ---------- detail pane ---------- */
  function findAnywhere(kind, key) {
    const P = period();
    let r = (kind === 'board' ? P.boards : P.stocks).find(x => x.key === key);
    if (!r && kind === 'stock') r = DATA.detail.members.find(x => x.key === key);
    return r;
  }
  function renderDetail() {
    const P = period(), kind = state.selectedKind, key = state.selectedKey, row = findAnywhere(kind, key);
    if (!row) { $('detail-name').textContent = '选择一个标的'; $('detail-code').textContent = '—'; $('detail-rank').textContent = '—'; $('detail-net').textContent = '—'; $('detail-body').innerHTML = '<div class="detail-note">从榜单选择板块或个股，或点击贡献曲线图例。</div>'; return; }
    const comp = DATA.compacts[key];
    $('detail-kind').textContent = kind === 'board' ? '板块详情 · 申万二级' : '个股详情 · 贡献榜';
    $('detail-name').textContent = row.name; $('detail-code').textContent = row.code || key; $('detail-rank').textContent = row.rank ? `贡献排名 第 ${row.rank} 位` : '归档标的';
    $('detail-net').textContent = pct(row.net, 2); $('detail-net').className = tone(row.net);
    $('detail-card').dataset.kind = kind; $('detail-card').dataset.key = key;
    const members = kind === 'board' && DATA.boardDetails && DATA.boardDetails[state.period] ? DATA.boardDetails[state.period][key] : null;
    const memberHtml = members && members.length ? `<section class="detail-members" aria-label="成分贡献明细"><div class="detail-members-head"><h3>成分股贡献</h3><span>${members.length} 只 · ${esc(P.label)}口径</span></div><div class="detail-member-table"><table><thead><tr><th>排名</th><th>名称 / 代码</th><th>贡献 %</th></tr></thead><tbody>${members.map((m) => `<tr><td>${m.rank == null ? '—' : String(m.rank).padStart(2, '0')}</td><td><b>${esc(m.name)}</b><small>${esc(m.code)}</small></td><td class="${tone(m.net)}">${pct(m.net, 2)}</td></tr>`).join('')}</tbody></table></div></section>` : '';
    const memberships = kind === 'stock' && DATA.boardDetails && DATA.boardDetails[state.period] ? P.boards.filter((b) => (DATA.boardDetails[state.period][b.key] || []).some((s) => s.key === key)) : [];
    const memberOfHtml = memberships.length ? `<div class="detail-board-tags"><span>出现在 ${memberships.length} 个归档板块：</span>${memberships.map((b) => `<b>${esc(b.name)}</b>`).join('')}</div>` : '';
    if (!comp) {
      $('detail-body').innerHTML = `<div class="detail-metrics"><div><span>指数贡献</span><strong class="${tone(row.net)}">${pct(row.net, 2)}</strong></div><div><span>贡献排名</span><strong>#${row.rank == null ? '—' : row.rank}</strong></div><div><span>观察日</span><strong>${DATA.asOfDate.slice(5)}</strong></div><div><span>数据覆盖</span><strong>${members && members.length ? '完整成分 + 排名' : '榜单归档'}</strong></div></div><div class="detail-note"><b>${esc(row.name)}</b> 的贡献与排名已收录。${members && members.length ? '该板块在本周期的完整成分贡献如下。' : '当前归档为它保留了榜单数据，未收录其 30 日相对走势；这表示缺少走势样本，不影响榜单与成分查询。'}</div>${memberOfHtml}${memberHtml}`;
      return;
    }
    const hasPrice = comp.price && comp.price.length > 1, hasAmv = comp.amv && comp.amv.length > 1;
    const priceSeries = comp.price, amvSeries = comp.amv;
    const priceRange = hasPrice ? `${dayLabel(priceSeries[0][0])} → ${dayLabel(priceSeries[priceSeries.length - 1][0])}` : '未收录';
    const amvRange = hasAmv ? `${dayLabel(amvSeries[0][0])} → ${dayLabel(amvSeries[amvSeries.length - 1][0])}` : '未收录';
    const priceColor = tone(comp.pricePct) === 'neg' ? COLORS.down : COLORS.up;
    const amvCol = tone(comp.amvPct) === 'neg' ? COLORS.down : COLORS.up;
    const priceSvg = hasPrice ? sparkSvg(priceSeries, priceColor, 240, 66, { pad: 4, area: true, secondary: comp.priceMa10, secondaryColor: COLORS.sky, stroke: 1.5 }) : '';
    const amvSvg = hasAmv ? sparkSvg(amvSeries, amvCol, 240, 66, { pad: 4, area: true, secondary: comp.ma10, secondaryColor: COLORS.gold, stroke: 1.5 }) : '';
    const tags = [`样本：近 ${NS.max(priceSeries ? priceSeries.length : 0, amvSeries ? amvSeries.length : 0)} 个交易日`];
    if (key === DATA.detailKey) { tags.push('申万二级贡献榜首'); tags.push(`${DATA.detail.count} 只成分股`); }
    if (kind === 'board' && comp.amvPct != null) tags.push('贡献与活跃度口径由归档数据提供');
    $('detail-body').innerHTML = `<div class="detail-metrics"><div><span>区间涨跌</span><strong class="${tone(comp.pricePct)}">${pct(comp.pricePct, 2)}</strong></div><div><span>AMV 涨跌</span><strong class="${tone(comp.amvPct)}">${pct(comp.amvPct, 2)}</strong></div><div><span>指数贡献</span><strong class="${tone(row.net)}">${pct(row.net, 2)}</strong></div><div><span>${kind === 'board' ? '板块贡献排名' : '个股贡献排名'}</span><strong>#${row.rank == null ? '—' : row.rank}</strong></div></div>
      <div class="detail-charts">
        <section class="mini-chart" aria-label="价格相对走势"><div class="mini-head"><h3>价格相对走势 · 30日</h3><b class="${tone(comp.pricePct)}">${pct(comp.pricePct, 2)}</b></div><div class="mini-svg">${priceSvg || '<span class="no-spark">暂无走势</span>'}</div><div class="mini-foot"><span>${priceRange}</span><span>源归一值</span></div></section>
        <section class="mini-chart" aria-label="AMV相对走势"><div class="mini-head"><h3>AMV 相对走势 · 30日</h3><b class="${tone(comp.amvPct)}">${pct(comp.amvPct, 2)}</b></div><div class="mini-svg">${amvSvg || '<span class="no-spark">暂无走势</span>'}</div><div class="mini-foot"><span>${amvRange}</span><span>源归一值</span></div></section>
      </div><div class="detail-tags">${tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>${memberOfHtml}${memberHtml}`;
  }

  /* ---------- period and event wiring ---------- */
  function resetHover() {
    state.hoverMarket = null; state.hoverContrib = null; state.activeSeries = null; $('market-tip').hidden = true; $('contrib-tip').hidden = true;
  }
  function setPeriod(code) {
    if (!DATA.periods[code]) return; state.period = code; resetHover(); state.stockQuery = '';
    const input = $('stock-search'); if (input) input.value = '';
    document.querySelectorAll('[data-period]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.period === code)));
    const P = period(); $('head-period').textContent = P.label;
    const hc = $('head-change'); hc.textContent = pct(P.marketChange, 2); hc.className = tone(P.marketChange);
    const leader = P.boards[0]; $('head-leader').textContent = leader ? leader.name : '—';
    $('range-copy').textContent = `${P.label}观察 · ${P.start}${P.end !== P.start ? ' → ' + P.end : ''} · 指数变化为相对窗口前收盘`;
    $('market-sub').textContent = `${P.label}${P.days > 1 ? '连续' : ''}分时 · 相对前收盘 · ${P.curve.points.length} 个采样点`;
    const finalPt = P.curve.points[P.curve.points.length - 1];
    const hv = $('hero-value'); hv.textContent = pct(finalPt[1], 2); hv.className = tone(finalPt[1]);
    $('hero-note').textContent = `MA10 ${pct(finalPt[2], 2)} · 归档期末`;
    const finitePrices = P.curve.points.filter(p => finite(p[1])).map(p => p[1]);
    $('market-foot').textContent = `${P.label}全市场 AMV 活跃指数 · ${String(finalPt[0]).slice(0, 16).replace('T', ' ')} 期末 · 区间最高 ${pct(NS.max(...finitePrices), 2)} / 最低 ${pct(NS.min(...finitePrices), 2)} · 锚点 ${P.curve.anchor[0]} ${plain(P.curve.anchor[1], 2)}`;
    if (!P.boards.some(r => r.key === state.selectedKey) && !P.stocks.some(r => r.key === state.selectedKey)) { state.selectedKind = 'board'; state.selectedKey = DATA.detailKey; }
    renderLegend(); renderBoardList(); renderStockList(); renderDetail(); drawMarket(); drawContrib();
  }
  document.querySelectorAll('[data-period]').forEach(btn => btn.addEventListener('click', () => setPeriod(btn.dataset.period)));
  document.querySelectorAll('[data-toggle]').forEach(btn => btn.addEventListener('click', () => {
    const key = btn.dataset.toggle, prop = key === 'ma' ? 'showMa' : 'showArea'; state[prop] = !state[prop]; btn.setAttribute('aria-pressed', String(state[prop])); if (key === 'ma') drawMarket();
  }));
  $('board-sort').addEventListener('click', () => { state.boardSort = state.boardSort === 'desc' ? 'asc' : 'desc'; renderBoardList(); });
  document.querySelectorAll('[data-board-dir]').forEach(btn => btn.addEventListener('click', () => { state.boardDir = btn.dataset.boardDir; renderBoardList(); }));
  $('board-list').addEventListener('click', e => { const b = e.target.closest('.rank-row'); if (b) selectEntity('board', b.dataset.key); });
  $('stock-list').addEventListener('click', e => { const b = e.target.closest('.rank-row'); if (b) selectEntity('stock', b.dataset.key); });
  $('stock-search').addEventListener('input', e => { state.stockQuery = e.target.value || ''; renderStockList(); });
  const stockMore = $('stock-more'); if (stockMore) stockMore.addEventListener('click', () => { state.expanded = !state.expanded; renderStockList(); });
  document.addEventListener('keydown', e => { if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''))) { e.preventDefault(); $('stock-search').focus(); } });

  function bindPointer(canvasId, kind) {
    const c = $(canvasId);
    const update = ev => {
      const g = kind === 'market' ? geomMarket : geomContrib; if (!g) return; const r = c.getBoundingClientRect(), mx = ev.clientX - r.left;
      const idxCount = kind === 'market' ? period().curve.points.length : NS.max(...period().contributors.map(s => s.points.length), 1);
      const idx = clamp(NS.round((mx - g.l) / NS.max(1, g.w - g.l - g.r) * (idxCount - 1)), 0, idxCount - 1);
      if (kind === 'market') { state.hoverMarket = idx; drawMarket(); } else { state.hoverContrib = idx; drawContrib(); }
    };
    const clear = () => { if (kind === 'market') { state.hoverMarket = null; drawMarket(); } else { state.hoverContrib = null; drawContrib(); } };
    c.addEventListener('pointermove', update); c.addEventListener('pointerdown', ev => { if (ev.pointerType !== 'mouse') update(ev); });
    c.addEventListener('pointerleave', clear); c.addEventListener('pointercancel', clear); c.addEventListener('blur', clear);
    c.addEventListener('keydown', ev => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(ev.key)) return; ev.preventDefault();
      const n = kind === 'market' ? period().curve.points.length : NS.max(...period().contributors.map(s => s.points.length), 1); let cur = kind === 'market' ? state.hoverMarket : state.hoverContrib;
      if (ev.key === 'Escape') cur = null; else if (ev.key === 'Home') cur = 0; else if (ev.key === 'End') cur = n - 1; else if (cur == null) cur = ev.key === 'ArrowLeft' ? n - 1 : 0; else cur = clamp(cur + (ev.key === 'ArrowLeft' ? -1 : 1), 0, n - 1);
      if (kind === 'market') { state.hoverMarket = cur; drawMarket(); } else { state.hoverContrib = cur; drawContrib(); }
    });
  }
  bindPointer('market-chart', 'market'); bindPointer('contrib-chart', 'contrib');
  let scheduled = false;
  function redrawAll() { if (scheduled) return; scheduled = true; requestAnimationFrame(() => { scheduled = false; drawMarket(); drawContrib(); }); }
  window.addEventListener('resize', redrawAll);
  if (window.ResizeObserver) { const ro = new ResizeObserver(redrawAll); ro.observe(document.querySelector('.top-grid')); ro.observe($('market-chart').parentElement); ro.observe($('contrib-chart').parentElement); }
  setPeriod('1');
})();
