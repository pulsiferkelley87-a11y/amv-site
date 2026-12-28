/* 小太阳研究台 · 自算引擎工作台（独立行情试算，不读取原站响应） */
(function () {
  'use strict';
  var D = window.__SOLAR_SELFCALC__;
  var $ = function (id) { return document.getElementById(id); };
  function fail(msg) {
    var box = $('stock-rows');
    if (box) box.innerHTML = '<tr><td colspan="9" class="empty"></td></tr>';
    if (box) box.querySelector('td').textContent = msg;
    var s = $('source-label'); if (s) s.textContent = msg;
  }
  if (!D || !Array.isArray(D.stocks) || !D.history) { fail('独立行情快照未能载入'); return; }
  var FIN = Number.isFinite;
  function val(v) { return typeof v === 'number' && FIN(v) ? v : null; }
  function sign(v, d) { return v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(d == null ? 2 : d); }
  function esc(s) { return String(s).replace(/[&<>"\']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function last(a) { return a && a.length ? a[a.length - 1] : null; }
  var H = D.history, stocks = D.stocks;
  var latest = { covered: last(H.eligibleKnown), buff: last(H.buffCount), risk: last(H.riskCount), known: last(H.avgKnown), buffAvg: last(H.avgBuff) };

  // Header and provenance.
  $('source-label').textContent = '独立原始行情 · ' + D.source;
  $('coverage-label').textContent = D.coverage.from + ' → ' + D.coverage.to + ' · ' + D.coverage.tradingDays + ' 个交易日 · ' + stocks.length + ' 只证券';
  $('metric-covered').textContent = latest.covered == null ? '—' : String(latest.covered);
  $('metric-covered-total').textContent = '/ ' + stocks.length + ' 只';
  $('metric-buff').textContent = latest.buff == null ? '—' : String(latest.buff);
  $('metric-buff-avg').textContent = latest.buffAvg == null ? '—' : latest.buffAvg.toFixed(4);
  $('metric-risk').textContent = latest.risk == null ? '—' : String(latest.risk);
  $('metric-known').textContent = sign(latest.known, 2);
  $('history-range').textContent = H.dates[0] + ' — ' + H.dates[H.dates.length - 1];

  function spark(id, arr, color, ratio) {
    var svg = $(id); if (!svg || !arr) return;
    var vals = arr.map(function (v, i) { return val(v) == null ? null : (ratio ? v / (H.rawRows[i] || 1) : v); });
    var nums = vals.filter(function (v) { return v != null; });
    if (nums.length < 2) return;
    var lo = Math.min.apply(null, nums), hi = Math.max.apply(null, nums);
    if (hi - lo < 1e-15) { hi += 1; lo -= 1; }
    var ns = 'http://www.w3.org/2000/svg';
    var defs = document.createElementNS(ns, 'defs'), grad = document.createElementNS(ns, 'linearGradient');
    grad.id = id + '-fill'; grad.setAttribute('x1', '0'); grad.setAttribute('y1', '0'); grad.setAttribute('x2', '0'); grad.setAttribute('y2', '1');
    var st = document.createElementNS(ns, 'stop'), en = document.createElementNS(ns, 'stop');
    st.setAttribute('offset', '0'); st.setAttribute('stop-color', color); st.setAttribute('stop-opacity', '.22');
    en.setAttribute('offset', '1'); en.setAttribute('stop-color', color); en.setAttribute('stop-opacity', '0');
    grad.appendChild(st); grad.appendChild(en); defs.appendChild(grad); svg.appendChild(defs);
    var pts = [], area = [];
    vals.forEach(function (v, i) { if (v == null) return; var x = i / (vals.length - 1) * 260; var y = 44 - (v - lo) / (hi - lo) * 39; pts.push([x, y]); area.push([x, y]); });
    if (pts.length < 2) return;
    var p = document.createElementNS(ns, 'polygon');
    p.setAttribute('points', area.map(function (q) { return q[0].toFixed(2) + ',' + q[1].toFixed(2); }).join(' ') + ' ' + pts[pts.length - 1][0].toFixed(2) + ',48 ' + pts[0][0].toFixed(2) + ',48');
    p.setAttribute('fill', 'url(#' + id + '-fill)'); svg.appendChild(p);
    var line = document.createElementNS(ns, 'polyline');
    line.setAttribute('points', pts.map(function (q) { return q[0].toFixed(2) + ',' + q[1].toFixed(2); }).join(' '));
    line.setAttribute('fill', 'none'); line.setAttribute('stroke', color); line.setAttribute('stroke-width', '1.6'); line.setAttribute('stroke-linejoin', 'round'); line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(line);
  }
  spark('spark-covered', H.eligibleKnown, '#efb95c', false);
  spark('spark-buff', H.buffCount, '#ff6085', false);
  spark('spark-risk', H.riskCount, '#f3a64b', false);
  spark('spark-known', H.avgKnown, '#2ed3b0', false);

  // Formula ledger is admin-only. Ordinary accounts compute from the published
  // cross-section without loading the equation library or receiving its markup.
  if (window.SOLAR_ADMIN && window.SOLAR_ADMIN.ready && window.SOLAR_ADMIN.ready.then) {
    window.SOLAR_ADMIN.ready.then(function (admin) {
      if (!admin || !window.SOLAR_ADMIN.isAdmin() || !$('formula-grid')) return;
      var s = document.createElement('script');
      s.src = 'studio-assets/solar-engine.js?v=studio-admin-v1-20261228';
      s.onload = function () {
        var E = window.SolarEngine, grid = $('formula-grid');
        if (!E || !grid || !Array.isArray(E.formulas)) return;
        var LABEL = { exact: '精确验证', partial: '部分精确', candidate: '强候选' };
        grid.innerHTML = E.formulas.map(function (f) {
          return '<article class="formula-card" data-formula="' + esc(f.id) + '"><div class="formula-top"><strong>' + esc(f.label) + '</strong><span class="badge ' + esc(f.maturity) + '">' + esc(LABEL[f.maturity] || f.maturity) + '</span></div><div class="formula-expr">' + esc(f.expr) + '</div><p>' + esc(f.note) + '</p></article>';
        }).join('');
        window.__SOLAR_ENGINE_READY__ = true;
        try { document.dispatchEvent(new CustomEvent('solar:admin-formulas-ready')); } catch (_) {}
      };
      (document.head || document.documentElement).appendChild(s);
    });
  }

  /* ---------- responsive history canvas ---------- */
  var canvas = $('history-chart'), tip = $('history-tip'), M = { l: 43, r: 48, t: 17, b: 27 };
  var hitX = null, geom = null;
  function drawHistory() {
    if (!canvas) return;
    var w = canvas.clientWidth, h = canvas.clientHeight; if (w < 80 || h < 80) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    var ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    var pw = w - M.l - M.r, ph = h - M.t - M.b, n = H.dates.length;
    var ys = H.avgKnown.map(val).filter(function (v) { return v != null; });
    var lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys); if (lo > 0) lo = 0; if (hi < 0) hi = 0;
    var pad = (hi - lo) * .12 || 1; lo -= pad; hi += pad;
    var X = function (i) { return M.l + (n <= 1 ? 0 : i / (n - 1)) * pw; };
    var Y = function (v) { return M.t + (hi - v) / (hi - lo) * ph; };
    var YC = function (v) { return M.t + (1 - v / 100) * ph; };
    geom = { X: X, Y: Y, YC: YC, pw: pw, n: n, w: w, h: h };
    ctx.font = '10px Consolas, monospace'; ctx.textBaseline = 'middle';
    for (var g = 0; g <= 4; g++) {
      var gy = M.t + ph * g / 4, gv = hi - (hi - lo) * g / 4;
      ctx.strokeStyle = g === 4 ? 'rgba(57,80,99,.55)' : 'rgba(37,58,76,.56)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(M.l, gy + .5); ctx.lineTo(M.l + pw, gy + .5); ctx.stroke();
      ctx.fillStyle = '#6f8496'; ctx.textAlign = 'right'; ctx.fillText(gv.toFixed(1), M.l - 8, gy);
      ctx.textAlign = 'left'; ctx.fillText(Math.round(100 - g * 25) + '%', M.l + pw + 8, gy);
    }
    ctx.strokeStyle = 'rgba(160,183,201,.34)'; ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(M.l, Y(0)); ctx.lineTo(M.l + pw, Y(0)); ctx.stroke(); ctx.setLineDash([]);
    // Coverage line (right axis).
    ctx.strokeStyle = 'rgba(46,211,176,.62)'; ctx.lineWidth = 1.15; ctx.beginPath();
    var began = false;
    for (var i = 0; i < n; i++) {
      var c = val(H.eligibleKnown[i]); if (c == null) { began = false; continue; }
      var cov = c / (H.rawRows[i] || 1) * 100, cx = X(i), cy = YC(cov);
      if (!began) { ctx.moveTo(cx, cy); began = true; } else ctx.lineTo(cx, cy);
    }
    ctx.stroke();
    // Known-sum mean, with a soft area fill.
    var pts = [];
    for (var j = 0; j < n; j++) { var v = val(H.avgKnown[j]); pts.push(v == null ? null : [X(j), Y(v)]); }
    var first = pts.findIndex(function (p) { return p != null; }), lastI = -1; for (var k = pts.length - 1; k >= 0; k--) if (pts[k]) { lastI = k; break; }
    if (first >= 0 && lastI > first) {
      var grad = ctx.createLinearGradient(0, M.t, 0, M.t + ph); grad.addColorStop(0, 'rgba(239,185,92,.21)'); grad.addColorStop(.72, 'rgba(239,185,92,.035)'); grad.addColorStop(1, 'rgba(239,185,92,0)');
      ctx.beginPath(); ctx.moveTo(pts[first][0], Y(Math.max(lo, Math.min(hi, 0))));
      for (var a = first; a <= lastI; a++) if (pts[a]) ctx.lineTo(pts[a][0], pts[a][1]);
      ctx.lineTo(pts[lastI][0], Y(Math.max(lo, Math.min(hi, 0)))); ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
      ctx.beginPath(); var started = false;
      for (var b = first; b <= lastI; b++) { if (!pts[b]) { started = false; continue; } if (!started) { ctx.moveTo(pts[b][0], pts[b][1]); started = true; } else ctx.lineTo(pts[b][0], pts[b][1]); }
      ctx.strokeStyle = '#efb95c'; ctx.lineWidth = 2.1; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.shadowColor = 'rgba(239,185,92,.38)'; ctx.shadowBlur = 9; ctx.stroke(); ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
      var lx = pts[lastI][0], ly = pts[lastI][1]; ctx.beginPath(); ctx.arc(lx, ly, 3.1, 0, Math.PI * 2); ctx.fillStyle = '#efb95c'; ctx.fill(); ctx.strokeStyle = '#111c26'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    // Date ticks.
    ctx.fillStyle = '#6f8496'; ctx.font = '10px Consolas, monospace'; ctx.textBaseline = 'top';
    var ticks = [0, Math.round((n - 1) * .25), Math.round((n - 1) * .5), Math.round((n - 1) * .75), n - 1];
    ticks.forEach(function (ti, ix) { ctx.textAlign = ix === 0 ? 'left' : (ix === ticks.length - 1 ? 'right' : 'center'); ctx.fillText(H.dates[ti].slice(5), X(ti), M.t + ph + 11); });
    if (hitX != null && hitX >= M.l && hitX <= M.l + pw) {
      var idx = Math.max(0, Math.min(n - 1, Math.round((hitX - M.l) / pw * (n - 1))));
      var vx = X(idx); ctx.strokeStyle = 'rgba(207,225,239,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(vx, M.t); ctx.lineTo(vx, M.t + ph); ctx.stroke();
      var kv = val(H.avgKnown[idx]); if (kv != null) { ctx.beginPath(); ctx.arc(vx, Y(kv), 4, 0, Math.PI * 2); ctx.fillStyle = '#efb95c'; ctx.fill(); ctx.strokeStyle = '#0c1721'; ctx.lineWidth = 2; ctx.stroke(); }
      var cv = val(H.eligibleKnown[idx]); if (cv != null) { ctx.beginPath(); ctx.arc(vx, YC(cv / (H.rawRows[idx] || 1) * 100), 3.3, 0, Math.PI * 2); ctx.fillStyle = '#2ed3b0'; ctx.fill(); ctx.strokeStyle = '#0c1721'; ctx.lineWidth = 1.5; ctx.stroke(); }
      var cvd = cv == null ? '—' : (cv / (H.rawRows[idx] || 1) * 100).toFixed(1) + '%';
      tip.innerHTML = '<b>' + esc(H.dates[idx]) + '</b><br><i style="background:#efb95c"></i>已知四项均值 ' + sign(kv, 3) + '<br><i style="background:#2ed3b0"></i>可算覆盖 ' + esc(cvd);
      tip.hidden = false; var tw = tip.offsetWidth || 160; tip.style.left = Math.max(4, Math.min(w - tw - 4, vx + 12)) + 'px';
    } else { tip.hidden = true; }
  }
  if (canvas) {
    canvas.addEventListener('pointermove', function (e) { var r = canvas.getBoundingClientRect(); hitX = e.clientX - r.left; drawHistory(); });
    canvas.addEventListener('pointerleave', function () { hitX = null; tip.hidden = true; drawHistory(); });
    if (window.ResizeObserver) new ResizeObserver(function () { drawHistory(); }).observe(canvas); else window.addEventListener('resize', drawHistory);
    drawHistory();
  }

  /* ---------- searchable latest cross-section ---------- */
  var state = { query: '', sort: 'knownAsc', limit: 100 }, rowsEl = $('stock-rows'), more = $('stock-more'), search = $('stock-search'), sortEl = $('stock-sort');
  function cmpNum(field, dir) {
    return function (a, b) {
      var av = val(a[field]), bv = val(b[field]);
      if (av == null && bv == null) return a.code.localeCompare(b.code);
      if (av == null) return 1; if (bv == null) return -1;
      return av === bv ? a.code.localeCompare(b.code) : dir * (av - bv);
    };
  }
  function sortedFiltered() {
    var q = state.query.trim().toLowerCase();
    var out = stocks.filter(function (s) { return !q || s.code.toLowerCase().indexOf(q) >= 0 || String(s.name || '').toLowerCase().indexOf(q) >= 0; });
    var cmp;
    if (state.sort === 'code') cmp = function (a, b) { return a.code.localeCompare(b.code); };
    else if (state.sort === 'knownAsc') cmp = cmpNum('known', 1);
    else if (state.sort === 'knownDesc') cmp = cmpNum('known', -1);
    else if (state.sort === 'pctDesc') cmp = cmpNum('pct', -1);
    else if (state.sort === 'pctAsc') cmp = cmpNum('pct', 1);
    else if (state.sort === 'buffDesc') cmp = cmpNum('buff', -1);
    else cmp = cmpNum('volRatio', -1);
    return out.sort(cmp);
  }
  function td(text, cls) { var el = document.createElement('td'); el.textContent = text; if (cls) el.className = cls; return el; }
  function numCell(v, d, suffix, signed, colorMap) {
    var cls = 'num ';
    if (v == null) cls += 'val-muted'; else if (v > 0) cls += colorMap === 'pct' ? 'val-pos' : colorMap === 'buff' ? 'val-buff' : colorMap === 'pen' ? 'val-zero' : 'val-pos';
    else if (v < 0) cls += colorMap === 'pen' ? 'val-pen' : 'val-neg'; else cls += 'val-zero';
    return td(v == null ? '—' : (signed ? sign(v, d) : v.toFixed(d)) + (suffix || ''), cls);
  }
  function render() {
    var list = sortedFiltered(), shown = list.slice(0, state.limit);
    rowsEl.textContent = '';
    if (!list.length) {
      var empty = document.createElement('tr'), cell = document.createElement('td'); cell.colSpan = 9; cell.className = 'empty';
      cell.textContent = '没有匹配“' + state.query.trim() + '”的证券。试试六位代码或股票简称。'; empty.appendChild(cell); rowsEl.appendChild(empty);
    } else shown.forEach(function (s, i) {
      var tr = document.createElement('tr');
      var stock = document.createElement('td'), wrap = document.createElement('div'); wrap.className = 'stock-cell';
      var rk = document.createElement('span'); rk.className = 'stock-rank'; rk.textContent = String(i + 1).padStart(2, '0'); wrap.appendChild(rk);
      var b = document.createElement('b'); b.textContent = s.name; var small = document.createElement('small'); small.textContent = s.code; wrap.appendChild(b); wrap.appendChild(small); stock.appendChild(wrap); tr.appendChild(stock);
      tr.appendChild(td(s.close == null ? '—' : s.close.toFixed(2), 'num'));
      tr.appendChild(numCell(val(s.pct), 2, '%', true, 'pct'));
      tr.appendChild(td(s.volRatio == null ? '—' : s.volRatio.toFixed(2) + '×', 'num' + (s.volRatio != null && s.volRatio >= 5 ? ' val-buff' : '')));
      tr.appendChild(numCell(val(s.buff), 2, '', false, 'buff'));
      tr.appendChild(numCell(val(s.zpen), 2, '', true, 'pen'));
      tr.appendChild(numCell(val(s.jpen), 2, '', true, 'pen'));
      tr.appendChild(numCell(val(s.rpen), 2, '', true, 'pen'));
      tr.appendChild(numCell(val(s.known), 2, '', true, 'sum'));
      rowsEl.appendChild(tr);
    });
    var q = state.query.trim();
    $('scan-count').textContent = (q ? '匹配“' + q + '” ' + list.length + ' 只' : '全截面 ' + list.length + ' 只') + ' · 展示前 ' + Math.min(shown.length, list.length) + ' 只';
    $('scan-asof').textContent = '截面 ' + D.asOf + ' · ' + D.engine + ' · 独立试算';
    $('scan-foot').textContent = q ? '已按当前条件过滤 · 排序保持全局口径' : '数值为本站公式作用于独立原始行情的结果；完整四项可算 ' + latest.covered + ' 只';
    more.hidden = list.length <= state.limit;
    window.__SOLAR_SELFCALC_VIEW__ = { state: { query: state.query, sort: state.sort, limit: state.limit }, filtered: list.length, shown: shown.length, total: stocks.length, latest: latest, engine: D.engine, asOf: D.asOf };
  }
  if (search) search.addEventListener('input', function () { state.query = search.value; state.limit = 100; render(); });
  if (sortEl) sortEl.addEventListener('change', function () { state.sort = sortEl.value; render(); });
  if (more) more.addEventListener('click', function () { state.limit += 100; render(); });
  render(); drawHistory();
  try { document.dispatchEvent(new CustomEvent('solar:selfcalc-ready', { detail: window.__SOLAR_SELFCALC_VIEW__ })); } catch (_) {}
})();
