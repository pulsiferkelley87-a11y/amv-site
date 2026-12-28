/* 小太阳研究台 · 行业离散度（XSD-MAD 透明代理）
 * 仅读取本页先载入的 window.__MACRO_SNAPSHOT__；不请求任何网络资源。
 * 主指标：横截面绝对中位差均值 D_t = (1/N) Σ|r_i,t − median(r_t)|（百分点）。
 */
(function () {
  'use strict';

  var doc = document;
  function $(id) { return doc.getElementById(id); }
  function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function fmtFixed(v, d) { return isNum(v) ? Number(v).toFixed(d) : '—'; }
  function fmtSigned(v, d) {
    if (!isNum(v)) return '—';
    var a = Math.abs(v).toFixed(d);
    if (Number(a) === 0) return a;
    return (v > 0 ? '+' : '-') + a;
  }
  function fmtPct(v, d) { var s = fmtSigned(v, d); return s === '—' ? s : s + '%'; }
  function fmtPp(v, d) { var s = fmtSigned(v, d); return s === '—' ? s : s + ' pp'; }
  function fmtInt(v) { return isNum(v) ? String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '—'; }
  function deltaClass(v) { return !isNum(v) || Math.abs(v) < 1e-12 ? 'is-flat' : (v > 0 ? 'is-up' : 'is-down'); }
  function setDelta(el, v, text) {
    if (!el) return;
    el.classList.remove('is-up', 'is-down', 'is-flat');
    el.classList.add(deltaClass(v));
    if (text !== undefined) el.textContent = text;
  }
  function announce(text) {
    var el = $('sr-status');
    if (el) el.textContent = String(text || '');
  }
  function el(tag, cls, text) {
    var node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  var state = {
    snapshot: null, meta: null, latest: null, dates: [], T: 0, N: 0,
    D: [], centers: [], pcts: [], changes1: [], industries: [], byCode: Object.create(null),
    fullMedianD: 0, windowSize: 'all', activeIndex: 0, hoverChart: null,
    selectedCode: '', industryMode: 'relative', sortKey: 'contribution', sortDir: 'desc',
    search: '', visibleCount: 0, geom: { main: null, industry: null }, byCodeList: []
  };
  window.__MACRO_READY__ = false;
  window.__MACRO_ERROR__ = null;

  function validateSnapshot(snap) {
    if (!snap || typeof snap !== 'object') throw new Error('未找到本地嵌入快照 window.__MACRO_SNAPSHOT__');
    if (snap.schema !== 'solar.macro.dispersion.v1') throw new Error('本地快照 schema 不匹配');
    var h = snap.history, m = snap.meta, L = snap.latest, inds = snap.industries;
    if (!h || !m || !L || !Array.isArray(inds) || !Array.isArray(h.dates)) throw new Error('本地快照结构不完整');
    var T = h.dates.length, N = inds.length;
    if (T < 2 || N < 2) throw new Error('本地快照样本不足，不能展示离散度');
    ['dispersion', 'center', 'percentile', 'change1', 'change5', 'change20'].forEach(function (k) {
      if (!Array.isArray(h[k]) || h[k].length !== T) throw new Error('历史序列 ' + k + ' 长度不一致');
    });
    for (var t = 0; t < T; t++) {
      if (!isNum(h.dispersion[t]) || h.dispersion[t] < 0) throw new Error('主指标在第 ' + (t + 1) + ' 日不是有效非负数');
      if (!isNum(h.center[t])) throw new Error('中位数在第 ' + (t + 1) + ' 日缺失');
      if (!isNum(h.percentile[t]) || h.percentile[t] < 0 || h.percentile[t] > 100) throw new Error('历史分位越界');
      ['change1', 'change5', 'change20'].forEach(function (k) {
        if (h[k][t] !== null && !isNum(h[k][t])) throw new Error('变化序列 ' + k + ' 含非法值');
      });
    }
    for (var i = 0; i < N; i++) {
      var ind = inds[i];
      if (!ind || typeof ind.code !== 'string' || typeof ind.name !== 'string') throw new Error('行业条目缺少名称或代码');
      if (!Array.isArray(ind.returns) || ind.returns.length !== T || !Array.isArray(ind.relative) || ind.relative.length !== T) throw new Error('行业 ' + ind.name + ' 序列长度不一致');
      for (var j = 0; j < T; j++) {
        if (!isNum(ind.returns[j]) || !isNum(ind.relative[j])) throw new Error('行业 ' + ind.name + ' 含非数值单元格');
      }
      if (!isNum(ind.ret) || !isNum(ind.contribution) || !isNum(ind.contributionShare)) throw new Error('行业 ' + ind.name + ' 最新截面字段缺失');
    }
    if (!isNum(L.dispersion) || !isNum(L.percentile) || !isNum(L.change1) || !isNum(L.change5) || !isNum(L.change20)) throw new Error('最新截面摘要缺失');
    if (L.percentile < 0 || L.percentile > 100) throw new Error('最新分位越界');
    return true;
  }

  function showUnavailable(message) {
    window.__MACRO_READY__ = false;
    window.__MACRO_ERROR__ = message;
    var box = $('data-error');
    if (box) { box.hidden = false; box.textContent = '无法展示离散度：' + message + '。本页不显示推算数值，请先生成本地快照。'; }
    var sl = $('source-label'); if (sl) sl.textContent = '本地快照不可用';
    var cl = $('coverage-label'); if (cl) cl.textContent = '未载入数据';
    ['main-chart', 'industry-chart'].forEach(function (id) { var c = $(id); if (c) c.setAttribute('aria-label', '本地快照不可用，没有可展示的离散度数据'); });
  }

  /* ---------- 初始化数据 ---------- */
  function hydrate(snap) {
    validateSnapshot(snap);
    state.snapshot = snap;
    state.meta = snap.meta;
    state.latest = snap.latest;
    state.dates = snap.history.dates.slice();
    state.T = state.dates.length;
    state.N = snap.industries.length;
    state.D = snap.history.dispersion.slice();
    state.centers = snap.history.center.slice();
    state.pcts = snap.history.percentile.slice();
    state.changes1 = snap.history.change1.slice();
    state.industries = snap.industries.map(function (ind) {
      var copy = {};
      Object.keys(ind).forEach(function (k) { copy[k] = ind[k]; });
      copy.returns = ind.returns.slice();
      copy.relative = ind.relative.slice();
      return copy;
    });
    state.byCode = Object.create(null);
    state.byCodeList = state.industries;
    state.industries.forEach(function (ind) { state.byCode[ind.code] = ind; });
    var sortedD = state.D.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sortedD.length / 2);
    state.fullMedianD = sortedD.length % 2 ? sortedD[mid] : (sortedD[mid - 1] + sortedD[mid]) / 2;
    state.activeIndex = state.T - 1;
  }

  /* ---------- 摘要与温度面板 ---------- */
  function fillHeaderAndMetrics() {
    var L = state.latest, m = state.meta, T = state.T, N = state.N;
    $('source-label').textContent = m.source;
    $('coverage-label').textContent = N + ' 个行业 × ' + T + ' 个交易日 · 截至 ' + L.asOf;
    $('metric-dispersion').textContent = fmtFixed(L.dispersion, 3);
    $('metric-dispersion-note').textContent = N + ' 个行业当日涨跌幅相对横截面中位数的绝对偏离均值';
    setDelta($('metric-change1'), L.change1, fmtSigned(L.change1, 3));
    $('metric-prev').textContent = '相对前一交易日 · 前值 ' + (isNum(state.D[T - 2]) ? fmtFixed(state.D[T - 2], 3) + ' pp' : '—');
    setDelta($('metric-change5'), L.change5, fmtSigned(L.change5, 3));
    setDelta($('metric-change20'), L.change20, fmtSigned(L.change20, 3));
    $('metric-percentile').textContent = fmtFixed(L.percentile, 1);
    $('metric-band').textContent = L.band;
    $('metric-percentile-note').textContent = '当前值在全部 ' + T + ' 个有效交易日中的中秩分位（含当日）';
    var pct = clamp(L.percentile, 0, 100);
    $('mini-gauge-fill').style.width = pct + '%';
    $('mini-gauge-marker').style.left = pct + '%';
    $('temp-percent').textContent = fmtFixed(L.percentile, 1);
    $('temp-band').textContent = L.band;
    var gauge = $('percentile-gauge');
    gauge.setAttribute('aria-valuenow', String(pct));
    gauge.setAttribute('aria-valuetext', fmtFixed(L.percentile, 1) + '%，' + L.band);
    $('gauge-fill').style.width = pct + '%';
    $('gauge-marker').style.left = pct + '%';
    $('stat-median').textContent = fmtPct(L.median, 2);
    $('stat-n').textContent = String(N);
    $('stat-up').textContent = String(L.up);
    $('stat-flat').textContent = String(L.flat);
    $('stat-down').textContent = String(L.down);
    $('stat-asof').textContent = L.asOf;
    var up = L.up / N * 100, flat = L.flat / N * 100, down = L.down / N * 100;
    $('breadth-up').style.width = up + '%';
    $('breadth-flat').style.width = flat + '%';
    $('breadth-down').style.width = down + '%';
    $('breadth-bar').setAttribute('aria-label', '上涨行业 ' + L.up + ' 个，平盘 ' + L.flat + ' 个，下跌行业 ' + L.down + ' 个');
    buildSparkline($('spark-disp'), state.D);
  }

  function buildSparkline(svg, values) {
    if (!svg) return;
    svg.replaceChildren();
    var ns = svg.namespaceURI, W = 260, H = 42, pad = 3;
    var min = Math.min.apply(null, values), max = Math.max.apply(null, values);
    var span = max - min || 1;
    var pts = values.map(function (v, i) {
      return [pad + (i / (values.length - 1)) * (W - pad * 2), pad + (max - v) / span * (H - pad * 2)];
    });
    var area = doc.createElementNS(ns, 'polygon');
    area.setAttribute('points', pts.map(function (p) { return p[0].toFixed(2) + ',' + p[1].toFixed(2); }).join(' ') + ' ' + (W - pad) + ',' + H + ' ' + pad + ',' + H);
    area.setAttribute('fill', 'rgba(239,185,92,.12)');
    svg.appendChild(area);
    var line = doc.createElementNS(ns, 'polyline');
    line.setAttribute('points', pts.map(function (p) { return p[0].toFixed(2) + ',' + p[1].toFixed(2); }).join(' '));
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', '#efb95c');
    line.setAttribute('stroke-width', '1.7');
    line.setAttribute('stroke-linejoin', 'round');
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(line);
  }

  function renderMethod() {
    var m = state.meta, c = m.coverage, fg = $('formula-grid');
    fg.replaceChildren();
    m.formula.forEach(function (f, i) {
      var card = el('article', 'formula-card');
      var top = el('div', 'formula-top');
      top.appendChild(el('strong', '', f.label));
      top.appendChild(el('code', '', '0' + (i + 1) + ' / ' + f.id.toUpperCase()));
      card.appendChild(top);
      card.appendChild(el('div', 'formula-expr', f.expr));
      card.appendChild(el('p', '', f.detail));
      fg.appendChild(card);
    });
    var dl = $('coverage-list');
    dl.replaceChildren();
    var rows = [
      ['行业样本', c.industriesUsed + ' 个（归档可用 ' + c.archiveFilesFound + ' 个）'],
      ['有效交易日', c.dates + ' 日（共同交集）'],
      ['对齐区间', c.from + ' → ' + c.to],
      ['有效观测单元格', fmtInt(c.alignedCells) + ' 个'],
      ['丢弃 / 裁剪', c.droppedDates + ' 个非共同日期 / ' + fmtInt(c.trimmedRows) + ' 行'],
      ['原归档 inPool 标记', c.inPoolIncluded + ' 个为真（样本仍纳入全部可用行业）'],
      ['快照生成（UTC）', m.generatedAt]
    ];
    rows.forEach(function (row) {
      var wrap = el('div');
      wrap.appendChild(el('dt', '', row[0]));
      wrap.appendChild(el('dd', '', row[1]));
      dl.appendChild(wrap);
    });
    var sumContrib = state.industries.reduce(function (a, b) { return a + b.contribution; }, 0);
    var sumShare = state.industries.reduce(function (a, b) { return a + b.contributionShare; }, 0);
    var re = $('recheck-list');
    re.replaceChildren();
    function checkRow(label, value, ok) {
      var d = el('div');
      d.appendChild(el('span', '', label));
      d.appendChild(el('strong', '', value + (ok ? ' ✓' : ' !')));
      re.appendChild(d);
    }
    checkRow('Σ 行业贡献 = 当日 XSD', fmtFixed(sumContrib, 4) + ' = ' + fmtFixed(state.latest.dispersion, 4) + ' pp', Math.abs(sumContrib - state.latest.dispersion) < 0.001);
    checkRow('Σ 贡献占比', fmtFixed(sumShare, 2) + '% ≈ 100%', Math.abs(sumShare - 100) < 0.02);
    checkRow('当前分位 ∈ [0,100]', fmtFixed(state.latest.percentile, 1) + ' ∈ [0,100]', state.latest.percentile >= 0 && state.latest.percentile <= 100);
    checkRow('样本单元格 N × T', state.N + ' × ' + state.T + ' = ' + fmtInt(state.N * state.T), state.N * state.T === c.alignedCells);
    $('coverage-note').textContent = m.sourceNote + ' ' + m.bandRule;
  }

  /* ---------- 行业表格（一次建行，排序/搜索只移动或藏现行） ---------- */
  function cellStack(label, mainText, subText, mainClass) {
    var td = el('td', 'num');
    td.setAttribute('data-label', label);
    var stack = el('span', 'cell-stack');
    var main = el('span', 'ind-cell-main' + (mainClass ? ' ' + mainClass : ''), mainText);
    stack.appendChild(main);
    if (subText) stack.appendChild(el('span', 'ind-cell-sub', subText));
    td.appendChild(stack);
    return td;
  }

  function renderTableRows() {
    var tbody = $('industry-rows');
    tbody.replaceChildren();
    var frag = doc.createDocumentFragment();
    state.industries.forEach(function (ind) {
      var tr = el('tr', 'industry-row');
      tr.dataset.code = ind.code;
      tr.dataset.name = ind.name;
      tr.dataset.ret = String(ind.ret);
      tr.dataset.return20 = ind.return20 === null || ind.return20 === undefined ? '' : String(ind.return20);
      tr.dataset.dev = String(ind.dev);
      tr.dataset.contribution = String(ind.contribution);
      tr.dataset.share = String(ind.contributionShare);
      var th = el('th');
      th.scope = 'row';
      var btn = el('button', 'industry-link');
      btn.type = 'button';
      btn.dataset.code = ind.code;
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('title', '查看 ' + ind.name + ' 的相对强弱与离散贡献');
      btn.appendChild(el('span', 'ind-name', ind.name));
      btn.appendChild(el('span', 'ind-code', ind.code));
      th.appendChild(btn);
      tr.appendChild(th);
      tr.appendChild(cellStack('当日涨跌', fmtPct(ind.ret, 2), null, 'delta ' + deltaClass(ind.ret)));
      tr.appendChild(cellStack('20 日强度', fmtPct(ind.return20, 2), null, 'delta ' + deltaClass(ind.return20)));
      tr.appendChild(cellStack('相对偏离', fmtPp(ind.dev, 2), null, 'delta ' + deltaClass(ind.dev)));
      tr.appendChild(cellStack('当日贡献', fmtFixed(ind.contribution, 4) + ' pp', '占 ' + fmtFixed(ind.contributionShare, 2) + '%', ''));
      frag.appendChild(tr);
    });
    tbody.appendChild(frag);
  }

  var collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  var SORT_LABEL = { name: '行业名称', ret: '当日涨跌', return20: '20 日强度', dev: '相对偏离', contribution: '当日贡献' };
  var SORT_KEYS = ['name', 'ret', 'return20', 'dev', 'contribution'];

  function visibleRange() {
    var T = state.T;
    var size = state.windowSize === 'all' ? T : Math.min(T, parseInt(state.windowSize, 10) || T);
    var start = Math.max(0, T - size);
    return { start: start, end: T - 1, count: T - start };
  }

  function applyFilter(raw, opts) {
    opts = opts || {};
    var needle = String(raw || '').trim().toLowerCase();
    state.search = needle;
    var rows = $('industry-rows').querySelectorAll('tr.industry-row');
    var shown = 0;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i], ind = state.byCode[row.dataset.code];
      var hay = (ind.name + ' ' + ind.code + ' ' + ind.code.replace(/[.]/g, ' ')).toLowerCase();
      var match = !needle || hay.indexOf(needle) >= 0;
      row.hidden = !match;
      if (match) shown++;
    }
    state.visibleCount = shown;
    $('table-empty').hidden = shown !== 0;
    var trimmed = String(raw || '').trim();
    $('table-count').textContent = needle
      ? '找到 ' + shown + ' / ' + state.N + ' 个行业 · 关键词：' + trimmed
      : '显示全部 ' + state.N + ' 个行业';
    var search = $('industry-search');
    if (search && search.value !== String(raw || '')) search.value = String(raw || '');
    if (!opts.silent) announce(needle ? '搜索到 ' + shown + ' 个行业' : '已清空搜索，显示全部 ' + state.N + ' 个行业');
  }

  function sortRows(key, dir, opts) {
    opts = opts || {};
    if (SORT_KEYS.indexOf(key) < 0 || (dir !== 'asc' && dir !== 'desc')) return;
    state.sortKey = key;
    state.sortDir = dir;
    var tbody = $('industry-rows');
    var rows = Array.prototype.slice.call(tbody.querySelectorAll('tr.industry-row'));
    rows.sort(function (a, b) {
      var keyA = state.byCode[a.dataset.code][key], keyB = state.byCode[b.dataset.code][key];
      if (key !== 'name') {
        var aNull = !isNum(keyA), bNull = !isNum(keyB);
        if (aNull || bNull) {
          if (aNull && bNull) return collator.compare(a.dataset.code, b.dataset.code);
          return aNull ? 1 : -1;
        }
      }
      var cmp = key === 'name' ? collator.compare(keyA, keyB) : keyA - keyB;
      if (cmp !== 0) return dir === 'asc' ? cmp : -cmp;
      return collator.compare(a.dataset.code, b.dataset.code);
    });
    var frag = doc.createDocumentFragment();
    rows.forEach(function (row) { frag.appendChild(row); });
    tbody.appendChild(frag);
    var ths = $('industry-table').querySelectorAll('thead th[data-col]');
    for (var i = 0; i < ths.length; i++) {
      if (ths[i].dataset.col === key) ths[i].setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
      else ths[i].removeAttribute('aria-sort');
    }
    var sel = $('industry-sort-select');
    var val = key + ':' + dir;
    if (sel && sel.value !== val) sel.value = val;
    if (!opts.silent) announce('按' + SORT_LABEL[key] + (dir === 'asc' ? '升序' : '降序') + '排列，当前显示 ' + state.visibleCount + ' 个行业');
  }

  /* ---------- 选中行业与行业读数 ---------- */
  function industryContributionAt(ind, idx) {
    return Math.abs(ind.returns[idx] - state.centers[idx]) / state.N;
  }

  function setIndustryMode(mode, opts) {
    opts = opts || {};
    if (mode !== 'relative' && mode !== 'contribution') return;
    state.industryMode = mode;
    var btns = doc.querySelectorAll('.mode-btn');
    for (var i = 0; i < btns.length; i++) btns[i].setAttribute('aria-pressed', String(btns[i].dataset.industryMode === mode));
    var isRel = mode === 'relative';
    var dot = $('industry-legend-dot');
    dot.classList.toggle('lg-ind-rel', isRel);
    dot.classList.toggle('lg-ind-contrib', !isRel);
    $('industry-legend-text').textContent = isRel ? '累计相对强弱 RS（pp，相对行业中位数）' : '每日贡献 C（pp，|r − M| / N）';
    refresh();
    if (!opts.silent) announce(isRel ? '行业图切换为累计相对强弱' : '行业图切换为每日离散贡献');
  }

  function selectIndustry(code, opts) {
    opts = opts || {};
    var ind = state.byCode[code];
    if (!ind) return;
    state.selectedCode = code;
    var buttons = $('industry-rows').querySelectorAll('.industry-link');
    for (var i = 0; i < buttons.length; i++) {
      var on = buttons[i].dataset.code === code;
      buttons[i].classList.toggle('is-selected', on);
      buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      var tr = buttons[i].closest ? buttons[i].closest('tr') : buttons[i].parentNode.parentNode;
      if (tr) tr.classList.toggle('is-selected', on);
    }
    $('selected-name').textContent = ind.name;
    $('selected-meta').textContent = ind.code + ' · ' + state.latest.asOf + ' 最新截面 · 20 日强度为近 20 个交易日累计涨幅';
    setDelta($('sel-ret'), ind.ret, fmtPct(ind.ret, 2));
    setDelta($('sel-dev'), ind.dev, fmtPp(ind.dev, 3));
    setDelta($('sel-ret20'), ind.return20, fmtPct(ind.return20, 2));
    var rel20 = isNum(ind.rel20) ? ind.rel20 : (state.T > 20 ? ind.relative[state.T - 1] - ind.relative[state.T - 21] : null);
    setDelta($('sel-rel20'), rel20, fmtPp(rel20, 2));
    $('sel-contrib').textContent = fmtFixed(ind.contribution, 4) + ' pp';
    $('sel-share').textContent = '占当日 XSD ' + fmtFixed(ind.contributionShare, 2) + '%';
    refresh();
    if (!opts.silent) announce('已选择 ' + ind.name + '（' + ind.code + '），显示其' + (state.industryMode === 'relative' ? '累计相对强弱' : '每日离散贡献'));
  }

  /* ---------- 读数、提示、图表 ---------- */
  function updateReadouts() {
    var idx = clamp(state.activeIndex, 0, state.T - 1), ind = state.byCode[state.selectedCode];
    $('mr-date').textContent = state.dates[idx];
    $('mr-value').textContent = fmtFixed(state.D[idx], 3) + ' pp';
    $('mr-chg').textContent = isNum(state.changes1[idx]) ? fmtPp(state.changes1[idx], 3) : '—';
    $('mr-pct').textContent = fmtFixed(state.pcts[idx], 1) + '%';
    if (!ind) return;
    $('sr-date').textContent = state.dates[idx];
    var isRel = state.industryMode === 'relative';
    var labelEl = $('sr-label');
    var firstText = labelEl.firstChild;
    if (firstText && firstText.nodeType === 3) firstText.nodeValue = (isRel ? 'RS' : '贡献 C') + ' ';
    var srValue = $('sr-value');
    srValue.textContent = isRel ? fmtPp(ind.relative[idx], 2) : fmtFixed(industryContributionAt(ind, idx), 4) + ' pp';
    $('sr-ret').textContent = fmtPct(ind.returns[idx], 2);
    $('sr-dev').textContent = fmtPp(ind.returns[idx] - state.centers[idx], 2);
  }

  function tipRow(label, value) {
    var row = el('div', 'tip-row');
    row.appendChild(el('span', '', label));
    row.appendChild(el('strong', '', value));
    return row;
  }

  function positionTip(tip, which, idx) {
    var g = state.geom[which];
    if (!g || !g.xs || g.xs.length === 0) return;
    var wrap = $(which === 'main' ? 'main-chart-wrap' : 'industry-chart-wrap');
    var wr = wrap.getBoundingClientRect();
    var local = idx - g.start;
    if (local < 0 || local >= g.xs.length) return;
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = g.xs[local];
    var left = x + 12;
    if (left + tw > wr.width - 6) left = x - 12 - tw;
    left = clamp(left, 6, Math.max(6, wr.width - tw - 6));
    var top = wrap.clientHeight - th - 8;
    if (top < 6) top = 6;
    if (top + th > wrap.clientHeight - 2) top = Math.max(4, wrap.clientHeight - th - 4);
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
  }

  function syncTooltips() {
    var idx = clamp(state.activeIndex, 0, state.T - 1), s = visibleRange();
    var mainTip = $('main-tooltip'), indTip = $('industry-tooltip');
    var showMain = state.hoverChart === 'main';
    var showInd = state.hoverChart === 'industry' && !!state.byCode[state.selectedCode];
    if (!showMain) mainTip.hidden = true;
    if (!showInd) indTip.hidden = true;
    if (showMain) {
      mainTip.replaceChildren();
      mainTip.appendChild(el('b', '', state.dates[idx] + ' · 结构离散度'));
      mainTip.appendChild(tipRow('XSD', fmtFixed(state.D[idx], 3) + ' pp'));
      mainTip.appendChild(tipRow('日变化', isNum(state.changes1[idx]) ? fmtPp(state.changes1[idx], 3) : '—'));
      mainTip.appendChild(tipRow('全样本分位', fmtFixed(state.pcts[idx], 1) + '%'));
      mainTip.appendChild(tipRow('横截面中位 M', fmtPct(state.centers[idx], 2)));
      mainTip.appendChild(tipRow('上涨 / 下跌', state.snapshot.history.up[idx] + ' / ' + state.snapshot.history.down[idx]));
      mainTip.hidden = false;
      positionTip(mainTip, 'main', idx);
    }
    if (showInd) {
      var ind = state.byCode[state.selectedCode];
      var isRel = state.industryMode === 'relative';
      var cNow = industryContributionAt(ind, idx);
      var shareNow = state.D[idx] > 0 ? cNow / state.D[idx] * 100 : 0;
      indTip.replaceChildren();
      indTip.appendChild(el('b', '', ind.name + ' · ' + state.dates[idx]));
      indTip.appendChild(tipRow(isRel ? '累计相对强弱 RS' : '每日贡献 C', isRel ? fmtPp(ind.relative[idx], 2) : fmtFixed(cNow, 4) + ' pp'));
      indTip.appendChild(tipRow('当日涨跌', fmtPct(ind.returns[idx], 2)));
      indTip.appendChild(tipRow('相对中位偏离', fmtPp(ind.returns[idx] - state.centers[idx], 2)));
      indTip.appendChild(tipRow('占当日 XSD', fmtFixed(shareNow, 2) + '%'));
      indTip.hidden = false;
      positionTip(indTip, 'industry', idx);
    }
    // keep invisible tooltip state consistent with clipped window
    if (idx < s.start || idx > s.end) { mainTip.hidden = true; indTip.hidden = true; }
  }

  function refresh() {
    renderCharts();
    updateReadouts();
    syncTooltips();
  }

  function niceStep(range, target) {
    var rough = range / Math.max(1, target);
    var mag = Math.pow(10, Math.floor(Math.log10(rough || 1)));
    var norm = rough / mag;
    var step;
    if (norm <= 1) step = 1;
    else if (norm <= 2) step = 2;
    else if (norm <= 2.5) step = 2.5;
    else if (norm <= 5) step = 5;
    else step = 10;
    return step * mag;
  }

  function tickText(v, step, signed) {
    var dec;
    if (step >= 1) dec = Math.abs(step - Math.round(step)) < 1e-9 ? 0 : 1;
    else if (step >= 0.1) dec = step >= 0.5 ? 1 : 2;
    else if (step >= 0.01) dec = 2;
    else dec = 3;
    var s = Math.abs(v).toFixed(dec);
    if (Number(s) === 0) return s;
    return (v < 0 ? '-' : (signed ? '+' : '')) + s;
  }

  function getChartSeries(which) {
    if (which === 'main') {
      return { values: state.D, color: '#efb95c', rgb: '239,185,92', includeZero: false, signedTicks: false, ref: state.fullMedianD, refDashed: true, mode: 'main' };
    }
    var ind = state.byCode[state.selectedCode];
    if (!ind) return null;
    if (state.industryMode === 'relative') {
      return { values: ind.relative, color: '#63c8ac', rgb: '99,200,172', includeZero: true, signedTicks: true, ref: 0, refDashed: false, mode: 'relative', ind: ind };
    }
    var arr = new Array(state.T);
    for (var t = 0; t < state.T; t++) arr[t] = industryContributionAt(ind, t);
    return { values: arr, color: '#f27a8a', rgb: '242,122,138', includeZero: true, signedTicks: false, ref: null, refDashed: false, mode: 'contribution', ind: ind };
  }

  function drawChart(which) {
    var canvas = $(which === 'main' ? 'main-chart' : 'industry-chart');
    if (!canvas) return;
    var rect = canvas.getBoundingClientRect();
    var width = Math.max(1, Math.round(rect.width));
    var height = Math.max(1, Math.round(rect.height));
    if (rect.width < 10 || rect.height < 10) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    var cfg = getChartSeries(which);
    var range = visibleRange();
    var start = range.start, end = range.end, n = end - start + 1;
    var compact = width < 520;
    var m = { left: compact ? 40 : 50, right: compact ? 10 : 14, top: 13, bottom: compact ? 23 : 26 };
    var plotW = Math.max(10, width - m.left - m.right);
    var plotH = Math.max(10, height - m.top - m.bottom);
    var xs = new Array(n);
    for (var j = 0; j < n; j++) xs[j] = n === 1 ? m.left + plotW / 2 : m.left + (j / (n - 1)) * plotW;
    var geomBase = { left: m.left, top: m.top, width: plotW, height: plotH, start: start, end: end, n: n, xs: xs, widthPx: width, heightPx: height, color: cfg ? cfg.color : '#efb95c' };
    if (!cfg) {
      state.geom[which] = geomBase;
      ctx.fillStyle = '#7f94a7'; ctx.font = (compact ? 11 : 12) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('请选择一个行业查看曲线', width / 2, height / 2);
      return;
    }
    var visibleVals = [], min = Infinity, max = -Infinity;
    for (var k = start; k <= end; k++) {
      var v = cfg.values[k];
      if (isNum(v)) { visibleVals.push(v); if (v < min) min = v; if (v > max) max = v; }
    }
    if (!visibleVals.length) {
      state.geom[which] = geomBase;
      ctx.fillStyle = '#7f94a7'; ctx.font = (compact ? 11 : 12) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('该窗口暂无可展示数值', width / 2, height / 2);
      return;
    }
    if (isNum(cfg.ref)) { if (cfg.ref < min) min = cfg.ref; if (cfg.ref > max) max = cfg.ref; }
    if (cfg.includeZero) { min = Math.min(min, 0); max = Math.max(max, 0); }
    var lo = min, hi = max;
    if (hi - lo < 1e-9) {
      var pad0 = Math.max(Math.abs(hi) * 0.08, 0.2);
      lo -= pad0; hi += pad0;
    } else {
      var span = hi - lo;
      lo -= span * 0.12; hi += span * 0.12;
    }
    if (!cfg.includeZero && min >= 0 && lo < 0) lo = 0;
    if (cfg.includeZero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    var step = niceStep(hi - lo, compact ? 4 : 5);
    var yMin = Math.floor(lo / step) * step;
    var yMax = Math.ceil(hi / step) * step;
    if (yMax - yMin < step * 0.5) yMax = yMin + step;
    if (!cfg.includeZero && min >= 0 && yMin < 0) yMin = 0;
    function yOf(value) { return m.top + (yMax - value) / (yMax - yMin) * plotH; }
    var points = new Array(n);
    for (var p = 0; p < n; p++) {
      var gv = cfg.values[start + p];
      points[p] = { x: xs[p], y: isNum(gv) ? yOf(gv) : null, value: gv, index: start + p };
    }
    geomBase.points = points;
    state.geom[which] = geomBase;

    // horizontal grid and y labels
    ctx.font = (compact ? 9.5 : 10) + 'px ' + getComputedStyle(doc.body).getPropertyValue('--mono');
    ctx.textBaseline = 'middle';
    var tickCount = Math.round((yMax - yMin) / step);
    for (var ti = 0; ti <= tickCount; ti++) {
      var tv = yMin + ti * step;
      var ty = yOf(tv);
      ctx.beginPath(); ctx.moveTo(m.left, ty); ctx.lineTo(m.left + plotW, ty);
      ctx.strokeStyle = 'rgba(139,156,171,.115)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#70859a'; ctx.textAlign = 'right';
      ctx.fillText(tickText(tv, step, !!cfg.signedTicks), m.left - 7, ty);
    }
    // reference lines
    if (isNum(cfg.ref) && cfg.ref >= yMin - step * 1e-6 && cfg.ref <= yMax + step * 1e-6) {
      ctx.save();
      ctx.beginPath(); ctx.moveTo(m.left, yOf(cfg.ref)); ctx.lineTo(m.left + plotW, yOf(cfg.ref));
      ctx.strokeStyle = which === 'main' ? 'rgba(239,185,92,.38)' : 'rgba(139,156,171,.36)';
      ctx.lineWidth = 1; ctx.setLineDash(cfg.refDashed ? [4, 5] : [3, 4]); ctx.stroke(); ctx.restore();
    }
    // x labels
    var xTickCount = compact ? 3 : 5;
    var seen = {};
    ctx.fillStyle = '#70859a'; ctx.font = (compact ? 9.5 : 10) + 'px ' + getComputedStyle(doc.body).getPropertyValue('--mono'); ctx.textBaseline = 'alphabetic';
    for (var xi = 0; xi < xTickCount; xi++) {
      var jj = Math.round(xi * (n - 1) / (xTickCount - 1));
      if (seen[jj]) continue; seen[jj] = true;
      var dateStr = state.dates[start + jj];
      ctx.textAlign = jj === 0 ? 'left' : (jj === n - 1 ? 'right' : 'center');
      ctx.fillText(compact ? dateStr.slice(5) : dateStr, xs[jj], height - 6);
    }
    // area fill
    var baseY = cfg.includeZero ? yOf(0) : yOf(yMin);
    baseY = clamp(baseY, m.top, m.top + plotH);
    ctx.save();
    ctx.beginPath();
    var started = false;
    for (var ai = 0; ai < n; ai++) {
      var pp = points[ai];
      if (pp.y === null) { started = false; continue; }
      if (!started) { ctx.moveTo(pp.x, baseY); ctx.lineTo(pp.x, pp.y); started = true; }
      else ctx.lineTo(pp.x, pp.y);
    }
    if (started) {
      var lastP = null;
      for (var bi = n - 1; bi >= 0; bi--) { if (points[bi].y !== null) { lastP = points[bi]; break; } }
      var firstP = null;
      for (var fi = 0; fi < n; fi++) { if (points[fi].y !== null) { firstP = points[fi]; break; } }
      if (lastP && firstP) { ctx.lineTo(lastP.x, baseY); ctx.lineTo(firstP.x, baseY); ctx.closePath(); }
      var grad = ctx.createLinearGradient(0, m.top, 0, m.top + plotH);
      grad.addColorStop(0, 'rgba(' + cfg.rgb + ',.22)');
      grad.addColorStop(1, 'rgba(' + cfg.rgb + ',.015)');
      ctx.fillStyle = grad; ctx.fill();
    }
    ctx.restore();
    // main line
    ctx.save();
    ctx.beginPath();
    var lineStarted = false;
    for (var li = 0; li < n; li++) {
      var q = points[li];
      if (q.y === null) { lineStarted = false; continue; }
      if (!lineStarted) { ctx.moveTo(q.x, q.y); lineStarted = true; } else ctx.lineTo(q.x, q.y);
    }
    ctx.strokeStyle = cfg.color; ctx.lineWidth = compact ? 1.9 : 2.15; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
    // latest marker & hover crosshair
    var lastVisible = null;
    for (var vi = n - 1; vi >= 0; vi--) { if (points[vi].y !== null) { lastVisible = points[vi]; break; } }
    if (lastVisible) {
      ctx.beginPath(); ctx.arc(lastVisible.x, lastVisible.y, 6.5, 0, Math.PI * 2); ctx.fillStyle = 'rgba(' + cfg.rgb + ',.18)'; ctx.fill();
      ctx.beginPath(); ctx.arc(lastVisible.x, lastVisible.y, 3.2, 0, Math.PI * 2); ctx.fillStyle = cfg.color; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#0d1722'; ctx.stroke();
    }
    var activeLocal = state.activeIndex - start;
    if (activeLocal >= 0 && activeLocal < n) {
      var ap = points[activeLocal];
      ctx.save();
      ctx.beginPath(); ctx.moveTo(ap.x, m.top); ctx.lineTo(ap.x, m.top + plotH);
      ctx.strokeStyle = 'rgba(238,243,247,.22)'; ctx.lineWidth = 1; ctx.setLineDash([3, 4]); ctx.stroke();
      ctx.restore();
      if (ap.y !== null) {
        ctx.beginPath(); ctx.arc(ap.x, ap.y, 5.7, 0, Math.PI * 2); ctx.fillStyle = '#0d1722'; ctx.fill();
        ctx.beginPath(); ctx.arc(ap.x, ap.y, 5.7, 0, Math.PI * 2); ctx.strokeStyle = cfg.color; ctx.lineWidth = 2; ctx.stroke();
        ctx.beginPath(); ctx.arc(ap.x, ap.y, 2.1, 0, Math.PI * 2); ctx.fillStyle = '#fff7e6'; ctx.fill();
      }
    }
  }

  function renderCharts() {
    if (!state.snapshot) return;
    drawChart('main');
    drawChart('industry');
    updateChartAria();
  }

  function updateChartAria() {
    var r = visibleRange(), idx = state.T - 1;
    var mainLabel = '结构离散度 XSD 折线图，窗口为 ' + state.dates[r.start] + ' 至 ' + state.dates[r.end] + ' 共 ' + r.count + ' 个交易日；最新值 ' + fmtFixed(state.D[idx], 3) + ' 百分点，全样本分位 ' + fmtFixed(state.pcts[idx], 1) + '%。聚焦后可用左右方向键逐日读取。';
    $('main-chart').setAttribute('aria-label', mainLabel);
    var ind = state.byCode[state.selectedCode];
    var indLabel;
    if (!ind) indLabel = '未选择行业，暂无行业曲线';
    else if (state.industryMode === 'relative') indLabel = ind.name + ' 累计相对强弱曲线，单位百分点；最新值 ' + fmtFixed(ind.relative[idx], 4) + ' pp，窗口 ' + r.count + ' 个交易日。聚焦后可用左右方向键逐日读取。';
    else indLabel = ind.name + ' 每日离散贡献曲线，单位百分点；最新值 ' + fmtFixed(industryContributionAt(ind, idx), 4) + ' pp，窗口 ' + r.count + ' 个交易日。聚焦后可用左右方向键逐日读取。';
    $('industry-chart').setAttribute('aria-label', indLabel);
  }

  function setWindowSize(size, opts) {
    opts = opts || {};
    if (size !== 'all' && ['20', '60', '120'].indexOf(String(size)) < 0) return;
    state.windowSize = String(size);
    var btns = doc.querySelectorAll('.window-btn');
    for (var i = 0; i < btns.length; i++) btns[i].setAttribute('aria-pressed', String(btns[i].dataset.window === state.windowSize));
    state.activeIndex = state.T - 1;
    state.hoverChart = null;
    var r = visibleRange();
    $('chart-range').textContent = state.dates[r.start] + ' → ' + state.dates[r.end] + ' · ' + r.count + ' 个交易日';
    $('industry-range').textContent = '当前窗口：' + state.dates[r.start] + ' → ' + state.dates[r.end] + ' · ' + r.count + ' 个交易日';
    refresh();
    if (!opts.silent) announce('时间窗口切换为' + (size === 'all' ? '全部 ' + state.T + ' 个交易日' : '最近 ' + r.count + ' 个交易日'));
  }

  function nearestIndex(which, clientX) {
    var g = state.geom[which];
    if (!g || !g.xs || !g.xs.length) return null;
    var canvas = $(which === 'main' ? 'main-chart' : 'industry-chart');
    var rect = canvas.getBoundingClientRect();
    var local = clientX - rect.left;
    if (local < g.left - 12 || local > g.left + g.width + 12) return null;
    var best = 0, bestDist = Infinity;
    for (var i = 0; i < g.xs.length; i++) {
      var d = Math.abs(g.xs[i] - local);
      if (d < bestDist) { bestDist = d; best = i; }
    }
    return { index: g.start + best };
  }

  function announceHover(which, idx) {
    if (which === 'main') {
      announce(state.dates[idx] + '，XSD ' + fmtFixed(state.D[idx], 3) + ' 百分点，日变化 ' + (isNum(state.changes1[idx]) ? fmtPp(state.changes1[idx], 3) : '缺失') + '，全样本分位 ' + fmtFixed(state.pcts[idx], 1) + '%');
    } else {
      var ind = state.byCode[state.selectedCode];
      if (!ind) return;
      var isRel = state.industryMode === 'relative';
      announce(state.dates[idx] + '，' + ind.name + '，' + (isRel ? '累计相对强弱 ' + fmtPp(ind.relative[idx], 2) : '每日贡献 ' + fmtFixed(industryContributionAt(ind, idx), 4) + ' 百分点') + '，当日涨跌 ' + fmtPct(ind.returns[idx], 2));
    }
  }

  function onCanvasKey(e, which) {
    var r = visibleRange();
    var idx = clamp(state.activeIndex, r.start, r.end);
    var handled = true;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') idx = Math.max(r.start, idx - 1);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') idx = Math.min(r.end, idx + 1);
    else if (e.key === 'PageUp') idx = Math.max(r.start, idx - 5);
    else if (e.key === 'PageDown') idx = Math.min(r.end, idx + 5);
    else if (e.key === 'Home') idx = r.start;
    else if (e.key === 'End') idx = r.end;
    else if (e.key === 'Escape') { state.hoverChart = null; refresh(); return; }
    else handled = false;
    if (!handled) return;
    e.preventDefault();
    state.activeIndex = idx;
    state.hoverChart = which;
    refresh();
    announceHover(which, idx);
  }

  function attachCanvas(canvasId, tipId, which) {
    var canvas = $(canvasId);
    function fromPointer(e) {
      var hit = nearestIndex(which, e.clientX);
      if (!hit) return;
      state.activeIndex = hit.index;
      state.hoverChart = which;
      refresh();
    }
    canvas.addEventListener('pointermove', fromPointer);
    canvas.addEventListener('pointerdown', function (e) { fromPointer(e); try { canvas.focus({ preventScroll: true }); } catch (_) { canvas.focus(); } });
    canvas.addEventListener('pointerleave', function () {
      if (state.hoverChart === which) { state.hoverChart = null; refresh(); }
    });
    canvas.addEventListener('focus', function () {
      var r = visibleRange();
      if (state.activeIndex < r.start || state.activeIndex > r.end) state.activeIndex = r.end;
      state.hoverChart = which;
      refresh();
    });
    canvas.addEventListener('blur', function () {
      if (state.hoverChart === which) { state.hoverChart = null; refresh(); }
    });
    canvas.addEventListener('keydown', function (e) { onCanvasKey(e, which); });
  }

  function wireControls() {
    var winBtns = doc.querySelectorAll('.window-btn');
    for (var i = 0; i < winBtns.length; i++) {
      (function (btn) { btn.addEventListener('click', function () { setWindowSize(btn.dataset.window); }); })(winBtns[i]);
    }
    var modeBtns = doc.querySelectorAll('.mode-btn');
    for (var j = 0; j < modeBtns.length; j++) {
      (function (btn) { btn.addEventListener('click', function () { setIndustryMode(btn.dataset.industryMode); }); })(modeBtns[j]);
    }
    var sortBtns = doc.querySelectorAll('.sort-btn');
    for (var k = 0; k < sortBtns.length; k++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.dataset.sort;
          var dir = state.sortKey === key ? (state.sortDir === 'asc' ? 'desc' : 'asc') : (key === 'name' ? 'asc' : 'desc');
          sortRows(key, dir);
        });
      })(sortBtns[k]);
    }
    $('industry-sort-select').addEventListener('change', function () {
      var parts = String(this.value).split(':');
      sortRows(parts[0], parts[1]);
    });
    $('industry-search').addEventListener('input', function () { applyFilter(this.value); });
    $('industry-rows').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.industry-link') : null;
      if (btn) { selectIndustry(btn.dataset.code); return; }
      var tr = e.target.closest ? e.target.closest('tr.industry-row') : null;
      if (tr) selectIndustry(tr.dataset.code);
    });
    attachCanvas('main-chart', 'main-tooltip', 'main');
    attachCanvas('industry-chart', 'industry-tooltip', 'industry');
    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function () { if (state.snapshot) refresh(); });
      ro.observe($('main-chart-wrap'));
      ro.observe($('industry-chart-wrap'));
    }
    window.addEventListener('resize', function () { if (state.snapshot) refresh(); });
  }

  function init() {
    var snap = window.__MACRO_SNAPSHOT__;
    if (!snap) { showUnavailable('未找到本地嵌入快照，请先运行 backend/macro_snapshot.py'); return; }
    hydrate(snap);
    fillHeaderAndMetrics();
    renderMethod();
    renderTableRows();
    wireControls();
    $('table-asof').textContent = '截至 ' + state.latest.asOf + ' · 全样本 ' + state.T + ' 个交易日';
    applyFilter('', { silent: true });
    sortRows('contribution', 'desc', { silent: true });
    // 默认选中当日离散贡献最大的行业，直接展示相对强弱而非空状态。
    var defaultInd = state.industries.slice().sort(function (a, b) { return b.contribution - a.contribution || collator.compare(a.code, b.code); })[0];
    selectIndustry(defaultInd.code, { silent: true });
    setWindowSize('all', { silent: true });
    state.ready = true;
    window.__MACRO_READY__ = true;
    window.__MACRO_APP__ = {
      state: state,
      snapshot: snap,
      setWindowSize: setWindowSize,
      selectIndustry: selectIndustry,
      setIndustryMode: setIndustryMode,
      sortRows: sortRows,
      applyFilter: applyFilter,
      geometry: function (which) { return state.geom[which]; },
      fullMedianD: function () { return state.fullMedianD; }
    };
    try { doc.dispatchEvent(new CustomEvent('macro:ready')); } catch (_) { /* older engine */ }
  }

  try { init(); } catch (err) {
    showUnavailable(err && err.message ? err.message : '初始化异常');
    try { console.warn('[macro-mod]', err); } catch (_) {}
  }
})();
