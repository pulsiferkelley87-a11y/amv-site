/* 小太阳研究台 · 资金雷达（cashflow-mod.js）
   渲染 window.__SOLAR_CASHFLOW__；可先显示嵌入快照，再由 studio-live.js
   用浏览器直连结果原子替换。模块自身不发起网络请求。
   所有板块名称、代码等快照字符串一律通过 textContent / 文本节点写入 DOM。 */
(function () {
  'use strict';

  var DATA = window.__SOLAR_CASHFLOW__;
  var MARKET_LABEL = { industry: '行业板块', concept: '概念板块' };
  var SORT_LABEL = { f62: '主力净额', f3: '涨跌幅', f184: '主力净占比', f2: '最新价' };
  var SORT_KEYS = ['f62', 'f3', 'f184', 'f2'];
  var PART_KEYS = ['f66', 'f72', 'f78', 'f84'];
  var TONE_CLASS = { up: 'tone-up', down: 'tone-down', flat: 'tone-flat', neutral: 'tone-neutral' };

  function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }

  function toneOf(v) {
    if (!isNum(v)) return 'neutral';
    if (v > 0) return 'up';
    if (v < 0) return 'down';
    return 'flat';
  }

  function toneClass(v) { return TONE_CLASS[toneOf(v)]; }

  function formatMoney(v) {
    if (!isNum(v)) return '—';
    var a = Math.abs(v);
    var s;
    if (a >= 1e8) s = (a / 1e8).toFixed(2) + '亿';
    else if (a >= 1e4) s = (a / 1e4).toFixed(2) + '万';
    else s = a.toFixed(2) + '元';
    if (v > 0) return '+' + s;
    if (v < 0) return '-' + s;
    return s;
  }

  function formatPct(v) {
    if (!isNum(v)) return '—';
    var a = Math.abs(v).toFixed(2) + '%';
    if (v > 0) return '+' + a;
    if (v < 0) return '-' + a;
    return '0.00%';
  }

  function formatPrice(v) { return isNum(v) ? v.toFixed(2) : '—'; }

  function formatEpoch(ts) {
    if (!isNum(ts)) return '—';
    var d = new Date((ts + 8 * 3600) * 1000);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + ' ' +
      pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds());
  }

  function codeCmp(a, b) {
    return a.f12 < b.f12 ? -1 : a.f12 > b.f12 ? 1 : 0;
  }

  /* 数值升/降序；缺失值无论方向都排在最后；相等时按板块代码升序保证确定性。 */
  function sortRows(rows, key, dir) {
    var sign = dir === 'asc' ? 1 : -1;
    return rows.slice().sort(function (a, b) {
      var av = a[key];
      var bv = b[key];
      var an = isNum(av);
      var bn = isNum(bv);
      if (an && !bn) return -1;
      if (!an && bn) return 1;
      if (an && bn && av !== bv) return (av - bv) * sign;
      return codeCmp(a, b);
    });
  }

  function matchesQuery(row, query) {
    var q = String(query == null ? '' : query).trim().toLowerCase();
    if (!q) return true;
    return String(row.f14).toLowerCase().indexOf(q) !== -1 ||
      String(row.f12).toLowerCase().indexOf(q) !== -1;
  }

  function filterRows(rows, opts) {
    var options = opts || {};
    var filter = options.filter || 'all';
    var query = options.query || '';
    return rows.filter(function (row) {
      if (filter === 'in' && !(isNum(row.f62) && row.f62 > 0)) return false;
      if (filter === 'out' && !(isNum(row.f62) && row.f62 < 0)) return false;
      return matchesQuery(row, query);
    });
  }

  function summarize(rows) {
    var out = {
      rows: rows.length, valid: 0, total: 0, inflow: 0, outflow: 0, flat: 0, missing: 0,
      up: 0, down: 0, pctFlat: 0, pctMissing: 0, decompChecked: 0, decompOk: 0, decompFailed: 0
    };
    rows.forEach(function (r) {
      if (isNum(r.f62)) {
        out.valid += 1;
        out.total += r.f62;
        if (r.f62 > 0) out.inflow += 1;
        else if (r.f62 < 0) out.outflow += 1;
        else out.flat += 1;
        if (isNum(r.f66) && isNum(r.f72)) {
          out.decompChecked += 1;
          var tol = Math.max(2, Math.abs(r.f62) * 1e-9);
          if (Math.abs(r.f66 + r.f72 - r.f62) <= tol) out.decompOk += 1;
          else out.decompFailed += 1;
        }
      } else {
        out.missing += 1;
      }
      if (isNum(r.f3)) {
        if (r.f3 > 0) out.up += 1;
        else if (r.f3 < 0) out.down += 1;
        else out.pctFlat += 1;
      } else {
        out.pctMissing += 1;
      }
    });
    return out;
  }

  /* 全样本流入/流出榜：正数按 f62 降序，负数按 f62 升序（流出绝对值最大在前）。 */
  function getRanks(rows, limit) {
    var n = isNum(limit) ? limit : 8;
    var valid = rows.filter(function (r) { return isNum(r.f62); });
    var inflow = valid.filter(function (r) { return r.f62 > 0; })
      .sort(function (a, b) { return (b.f62 - a.f62) || codeCmp(a, b); }).slice(0, n);
    var outflow = valid.filter(function (r) { return r.f62 < 0; })
      .sort(function (a, b) { return (a.f62 - b.f62) || codeCmp(a, b); }).slice(0, n);
    return { inflow: inflow, outflow: outflow };
  }

  var api = {
    version: '1.0.0',
    isNum: isNum,
    toneOf: toneOf,
    formatMoney: formatMoney,
    formatPct: formatPct,
    formatPrice: formatPrice,
    formatEpoch: formatEpoch,
    sortRows: sortRows,
    matchesQuery: matchesQuery,
    filterRows: filterRows,
    summarize: summarize,
    getRanks: getRanks
  };
  window.SOLAR_CASHFLOW = Object.assign(window.SOLAR_CASHFLOW || {}, api);

  function $(id) { return document.getElementById(id); }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  var dom = {};
  var state = { market: 'industry', key: 'f62', dir: 'desc', filter: 'all', query: '', rows: [], rowRefs: new Map() };
  var summary = null;

  function renderFatal() {
    var tbody = $('flow-rows');
    if (tbody) {
      var tr = el('tr', 'empty-row');
      var td = el('td', null, '本地资金快照未载入，请确认 cashflow-data.js 已随页面一起发布。');
      td.colSpan = 6;
      tr.appendChild(td);
      tbody.replaceChildren(tr);
    }
    ['rank-in', 'rank-out'].forEach(function (id) {
      var ol = $(id);
      if (ol) ol.replaceChildren(el('li', 'rank-empty', '快照未载入，暂无排行。'));
    });
    var count = $('table-count');
    if (count) count.textContent = '快照未载入';
    var source = $('source-label');
    if (source) source.textContent = '本地快照未载入';
    var foot = $('table-foot-note');
    if (foot) foot.textContent = '请先在维护端运行 backend/cashflow_snapshot.py 生成并同步 cashflow-data.js。';
  }

  function cacheDom() {
    ['source-label', 'asof-label', 'coverage-label', 'rank-in', 'rank-out', 'flow-search', 'flow-sort',
      'flow-dir', 'flow-dir-icon', 'flow-dir-label', 'flow-rows', 'table-count', 'table-foot-note',
      'metric-total', 'metric-total-note', 'metric-inflow', 'metric-outflow', 'split-inflow', 'split-outflow',
      'metric-flow-note', 'metric-up', 'metric-down', 'split-up', 'split-down', 'metric-breadth-note',
      'metric-asof-time', 'metric-asof-date', 'metric-coverage-note', 'tab-count-industry', 'tab-count-concept',
      'method-captured', 'method-asof', 'method-identity', 'sector-dialog', 'dialog-title', 'dialog-kicker',
      'dialog-code', 'dialog-market', 'dialog-close', 'dialog-f62', 'dialog-f3', 'dialog-f184', 'dialog-f2',
      'dialog-empty', 'identity-tag', 'identity-text', 'dialog-ts', 'dialog-source',
      'part-f66', 'part-f72', 'part-f78', 'part-f84', 'bar-f66', 'bar-f72', 'bar-f78', 'bar-f84'
    ].forEach(function (id) { dom[id] = $(id); });
    dom.tabs = Array.prototype.slice.call(document.querySelectorAll('.market-tab'));
    dom.chips = Array.prototype.slice.call(document.querySelectorAll('.filter-chip'));
    dom.sortButtons = Array.prototype.slice.call(document.querySelectorAll('.sort-btn'));
    dom.sortThs = Array.prototype.slice.call(document.querySelectorAll('#flow-table thead th[data-key]'));
    dom.emptyRow = null;
    dom.emptyTd = null;
    dom.backdropDown = false;
    dom.lastOpener = null;
  }

  function buildRows(marketKey) {
    var rows = DATA.markets[marketKey].rows;
    state.rows = rows;
    var frag = document.createDocumentFragment();
    var refs = new Map();
    rows.forEach(function (row) {
      var tr = document.createElement('tr');
      tr.dataset.code = row.f12;
      var idx = el('td', 'cell-idx');
      idx.dataset.label = '#';
      var nameTd = el('td', 'cell-name');
      var nameBtn = el('button', 'name-btn');
      nameBtn.type = 'button';
      nameBtn.dataset.code = row.f12;
      nameBtn.appendChild(el('span', 'name-main', String(row.f14)));
      nameBtn.appendChild(el('span', 'name-code', String(row.f12)));
      var go = el('span', 'name-go', '›');
      go.setAttribute('aria-hidden', 'true');
      nameBtn.appendChild(go);
      nameTd.appendChild(nameBtn);
      var price = el('td', 'num cell-price');
      price.dataset.label = '最新价';
      var pct = el('td', 'num cell-pct');
      pct.dataset.label = '涨跌幅';
      var money = el('td', 'num cell-money');
      money.dataset.label = '主力净额';
      var ratio = el('td', 'num cell-ratio');
      ratio.dataset.label = '主力净占比';
      tr.appendChild(idx);
      tr.appendChild(nameTd);
      tr.appendChild(price);
      tr.appendChild(pct);
      tr.appendChild(money);
      tr.appendChild(ratio);
      refs.set(row.f12, { tr: tr, idx: idx, price: price, pct: pct, money: money, ratio: ratio });
      frag.appendChild(tr);
    });
    var emptyRow = el('tr', 'empty-row');
    emptyRow.hidden = true;
    var emptyTd = el('td', null, '没有匹配的板块，试试其他关键词或筛选条件。');
    emptyTd.colSpan = 6;
    emptyRow.appendChild(emptyTd);
    frag.appendChild(emptyRow);
    dom['flow-rows'].replaceChildren(frag);
    dom.emptyRow = emptyRow;
    dom.emptyTd = emptyTd;
    state.rowRefs = refs;
  }

  function renderMetrics() {
    var s = summary;
    var label = MARKET_LABEL[state.market];
    dom['metric-total'].textContent = formatMoney(s.total);
    dom['metric-total'].className = toneClass(s.total);
    dom['metric-total-note'].textContent = s.rows + ' 个' + label + '中 ' + s.valid + ' 个有效；仅样本算术合计，成分重叠不等同全市场。';
    dom['metric-inflow'].textContent = String(s.inflow);
    dom['metric-outflow'].textContent = String(s.outflow);
    var flowDen = s.inflow + s.outflow;
    dom['split-inflow'].style.width = flowDen > 0 ? (s.inflow / flowDen * 100) + '%' : '0%';
    dom['split-outflow'].style.width = flowDen > 0 ? (s.outflow / flowDen * 100) + '%' : '0%';
    dom['metric-flow-note'].textContent = 'f62 > 0 / f62 < 0；持平 ' + s.flat + ' 个' + (s.missing ? ' · 缺值 ' + s.missing + ' 个' : '');
    dom['metric-up'].textContent = String(s.up);
    dom['metric-down'].textContent = String(s.down);
    var breadthDen = s.up + s.down;
    dom['split-up'].style.width = breadthDen > 0 ? (s.up / breadthDen * 100) + '%' : '0%';
    dom['split-down'].style.width = breadthDen > 0 ? (s.down / breadthDen * 100) + '%' : '0%';
    dom['metric-breadth-note'].textContent = 'f3 > 0 / f3 < 0；平盘 ' + s.pctFlat + ' 个 · 无效 ' + s.pctMissing + ' 个';
    dom['metric-coverage-note'].textContent = s.rows + ' 个' + label + '已嵌入 · 静态快照，非逐笔实时。';
    dom['table-foot-note'].textContent = '口径：主力净额 f62（元）= 超大单 f66 + 大单 f72；' + s.decompChecked + ' 行中 ' + s.decompOk +
      ' 行核验通过（容差 2 元）' + (s.decompFailed ? '，' + s.decompFailed + ' 行存在差异' : '') +
      (s.missing ? '；' + s.missing + ' 行接口缺值显示为 —，不参与排序、排行与统计' : '') +
      '。f184 为接口原值、未独立复算；中单、小单与主力不保证四项闭合。';
  }

  function fillRankList(ol, items) {
    ol.replaceChildren();
    if (!items.length) {
      ol.appendChild(el('li', 'rank-empty', '暂无符合条件的板块。'));
      return;
    }
    var maxAbs = 0;
    items.forEach(function (r) { maxAbs = Math.max(maxAbs, Math.abs(r.f62)); });
    items.forEach(function (row, index) {
      var li = document.createElement('li');
      var btn = el('button', 'rank-row');
      btn.type = 'button';
      btn.dataset.code = row.f12;
      var no = el('span', 'rank-no', String(index + 1).padStart(2, '0'));
      var body = el('span', 'rank-body');
      var top = el('span', 'rank-top');
      top.appendChild(el('span', 'rank-name', String(row.f14)));
      top.appendChild(el('span', 'rank-code', String(row.f12)));
      body.appendChild(top);
      var bar = el('span', 'rank-bar');
      var fill = document.createElement('i');
      fill.style.width = maxAbs > 0 ? (Math.abs(row.f62) / maxAbs * 100) + '%' : '0%';
      bar.appendChild(fill);
      body.appendChild(bar);
      var val = el('span', 'rank-val ' + toneClass(row.f62), formatMoney(row.f62));
      var chev = el('span', 'rank-chev', '›');
      chev.setAttribute('aria-hidden', 'true');
      btn.appendChild(no);
      btn.appendChild(body);
      btn.appendChild(val);
      btn.appendChild(chev);
      li.appendChild(btn);
      ol.appendChild(li);
    });
  }

  function renderRanks() {
    var ranks = getRanks(state.rows, 8);
    fillRankList(dom['rank-in'], ranks.inflow);
    fillRankList(dom['rank-out'], ranks.outflow);
  }

  function applyView() {
    var filtered = filterRows(state.rows, { filter: state.filter, query: state.query });
    var sorted = sortRows(filtered, state.key, state.dir);
    var frag = document.createDocumentFragment();
    sorted.forEach(function (row, index) {
      var r = state.rowRefs.get(row.f12);
      if (!r) return;
      r.idx.textContent = String(index + 1).padStart(2, '0');
      r.price.textContent = formatPrice(row.f2);
      r.price.className = 'num cell-price ' + toneClass(row.f2);
      r.pct.textContent = formatPct(row.f3);
      r.pct.className = 'num cell-pct ' + toneClass(row.f3);
      r.money.textContent = formatMoney(row.f62);
      r.money.className = 'num cell-money ' + toneClass(row.f62);
      r.ratio.textContent = formatPct(row.f184);
      r.ratio.className = 'num cell-ratio ' + toneClass(row.f184);
      frag.appendChild(r.tr);
    });
    if (!sorted.length) {
      dom.emptyRow.hidden = false;
      dom.emptyTd.textContent = '没有匹配的板块，试试其他关键词或筛选条件。';
      frag.appendChild(dom.emptyRow);
    } else {
      dom.emptyRow.hidden = true;
    }
    dom['flow-rows'].replaceChildren(frag);
    dom['table-count'].textContent = '显示 ' + sorted.length + ' / ' + state.rows.length + ' 条';
  }

  function syncSortUI() {
    var asc = state.dir === 'asc';
    dom['flow-sort'].value = state.key;
    dom['flow-dir-label'].textContent = asc ? '升序' : '降序';
    dom['flow-dir-icon'].textContent = asc ? '↑' : '↓';
    dom['flow-dir'].setAttribute('aria-label', '当前按' + SORT_LABEL[state.key] + (asc ? '升序' : '降序') +
      '，点击切换为' + (asc ? '降序' : '升序'));
    dom.sortThs.forEach(function (th) {
      var key = th.getAttribute('data-key');
      var mark = th.querySelector('.sort-mark');
      if (key === state.key) {
        th.classList.add('is-sorted');
        th.setAttribute('aria-sort', asc ? 'ascending' : 'descending');
        if (mark) mark.textContent = asc ? '↑' : '↓';
      } else {
        th.classList.remove('is-sorted');
        th.removeAttribute('aria-sort');
        if (mark) mark.textContent = '↕';
      }
    });
  }

  function renderAll() {
    summary = summarize(state.rows);
    renderMetrics();
    renderRanks();
    applyView();
    syncSortUI();
  }

  function setTone(id, value, formatter) {
    var node = $(id);
    node.textContent = formatter(value);
    node.className = toneClass(value);
    return node;
  }

  function openSector(code) {
    var row = null;
    for (var i = 0; i < state.rows.length; i += 1) {
      if (state.rows[i].f12 === code) { row = state.rows[i]; break; }
    }
    if (!row) return false;
    dom['dialog-title'].textContent = String(row.f14);
    dom['dialog-kicker'].textContent = 'SECTOR DETAIL · ' + MARKET_LABEL[state.market] + ' · 资金分项';
    dom['dialog-code'].textContent = String(row.f12);
    dom['dialog-market'].textContent = MARKET_LABEL[state.market];
    setTone('dialog-f62', row.f62, formatMoney);
    setTone('dialog-f3', row.f3, formatPct);
    setTone('dialog-f184', row.f184, formatPct);
    setTone('dialog-f2', row.f2, formatPrice);
    dom['dialog-empty'].hidden = isNum(row.f62);
    var numeric = [];
    PART_KEYS.forEach(function (k) { if (isNum(row[k])) numeric.push(Math.abs(row[k])); });
    var maxAbs = numeric.length ? Math.max.apply(null, numeric) : 0;
    PART_KEYS.forEach(function (k) {
      var v = row[k];
      var valueEl = $('part-' + k);
      valueEl.textContent = formatMoney(v);
      valueEl.className = 'part-value ' + toneClass(v);
      var bar = $('bar-' + k);
      var t = toneOf(v);
      bar.className = 'part-fill' + (t === 'up' || t === 'down' ? ' ' + t : '');
      if (isNum(v) && v !== 0 && maxAbs > 0) {
        var half = Math.abs(v) / maxAbs * 50;
        bar.style.width = half + '%';
        bar.style.left = (v > 0 ? 50 : 50 - half) + '%';
      } else {
        bar.style.width = '0%';
        bar.style.left = '50%';
      }
    });
    var tag = dom['identity-tag'];
    tag.className = 'identity-tag';
    var f62 = row.f62, f66 = row.f66, f72 = row.f72;
    if (isNum(f62) && isNum(f66) && isNum(f72)) {
      var gap = f66 + f72 - f62;
      var ok = Math.abs(gap) <= Math.max(2, Math.abs(f62) * 1e-9);
      tag.classList.add(ok ? 'ok' : 'bad');
      tag.textContent = ok ? '核验通过' : '存在差异';
      var gapText = Math.abs(gap) < 0.005 ? '0.00' : (gap > 0 ? '+' : '-') + Math.abs(gap).toFixed(2);
      dom['identity-text'].textContent = '超大单 + 大单 − 主力净额 = ' + gapText + ' 元';
    } else {
      tag.textContent = '缺值';
      dom['identity-text'].textContent = isNum(f62)
        ? '超大单或大单字段缺失，该行不做等式核验。'
        : '该行接口未返回有效数值（显示为 —），不参与等式核验与统计。';
    }
    dom['dialog-ts'].textContent = 'f124 · ' + formatEpoch(row.f124) + '（UTC+8）';
    dom['dialog-source'].textContent = String(DATA.source || '公开行情快照') + (DATA.live ? ' · 浏览器直连截面 ' : ' · 静态兜底截面 ') + String(DATA.asOf || '—');
    var dialog = dom['sector-dialog'];
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    return true;
  }

  function bindEvents() {
    dom.tabs.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var market = btn.getAttribute('data-market');
        if (!DATA.markets[market] || market === state.market) return;
        state.market = market;
        dom.tabs.forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
        buildRows(market);
        renderAll();
      });
    });
    dom['flow-search'].addEventListener('input', function () {
      state.query = dom['flow-search'].value;
      applyView();
    });
    dom['flow-sort'].addEventListener('change', function () {
      var key = dom['flow-sort'].value;
      if (SORT_KEYS.indexOf(key) === -1) return;
      state.key = key;
      applyView();
      syncSortUI();
    });
    dom.sortButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-key');
        if (SORT_KEYS.indexOf(key) === -1) return;
        if (key === state.key) state.dir = state.dir === 'desc' ? 'asc' : 'desc';
        else { state.key = key; state.dir = 'desc'; }
        applyView();
        syncSortUI();
      });
    });
    dom['flow-dir'].addEventListener('click', function () {
      state.dir = state.dir === 'desc' ? 'asc' : 'desc';
      applyView();
      syncSortUI();
    });
    dom.chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        state.filter = chip.getAttribute('data-filter') || 'all';
        dom.chips.forEach(function (c) { c.setAttribute('aria-pressed', c === chip ? 'true' : 'false'); });
        applyView();
      });
    });
    dom['flow-rows'].addEventListener('click', function (event) {
      var target = event.target;
      var btn = target && target.closest ? target.closest('.name-btn') : null;
      if (btn) openSector(btn.getAttribute('data-code'));
    });
    function rankClick(event) {
      var target = event.target;
      var btn = target && target.closest ? target.closest('.rank-row') : null;
      if (btn) openSector(btn.getAttribute('data-code'));
    }
    dom['rank-in'].addEventListener('click', rankClick);
    dom['rank-out'].addEventListener('click', rankClick);
    dom['dialog-close'].addEventListener('click', function () {
      if (dom['sector-dialog'].open) dom['sector-dialog'].close();
    });
    /* 渐进增强：浏览器支持 closedby="any" 时由原生 light dismiss 处理；旧实现用外点关闭兜底。 */
    dom['sector-dialog'].addEventListener('pointerdown', function (event) {
      dom.backdropDown = event.target === dom['sector-dialog'];
    });
    dom['sector-dialog'].addEventListener('click', function (event) {
      if (dom.backdropDown && event.target === dom['sector-dialog'] && dom['sector-dialog'].open) {
        dom['sector-dialog'].close();
      }
      dom.backdropDown = false;
    });
    dom['sector-dialog'].addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && typeof dom['sector-dialog'].showModal !== 'function' && dom['sector-dialog'].open) {
        dom['sector-dialog'].close();
      }
    });
  }

  function validSnapshot(data) {
    return !!(data && data.markets && data.markets.industry && data.markets.concept &&
      Array.isArray(data.markets.industry.rows) && Array.isArray(data.markets.concept.rows) &&
      data.markets.industry.rows.length > 0 && data.markets.concept.rows.length > 0);
  }

  function paintMetadata(data) {
    var ind = data.markets.industry.rows;
    var con = data.markets.concept.rows;
    dom['source-label'].textContent = String(data.source || '公开行情快照') + (data.live ? '' : ' · 本地兜底');
    dom['asof-label'].textContent = '截面 ' + String(data.asOf || '—');
    dom['coverage-label'].textContent = '行业 ' + ind.length + ' · 概念 ' + con.length + ' 个板块';
    var asOfParts = String(data.asOf || '').split(' ');
    dom['metric-asof-time'].textContent = asOfParts[1] || '—';
    dom['metric-asof-date'].textContent = (asOfParts[0] || '—') + ' · UTC+8';
    dom['tab-count-industry'].textContent = String(ind.length);
    dom['tab-count-concept'].textContent = String(con.length);
    dom['method-captured'].textContent = String(data.capturedAtBeijing || data.capturedAt || '—');
    dom['method-asof'].textContent = String(data.asOf || '—');
    var si = summarize(ind);
    var sc = summarize(con);
    var identity = '行业 ' + si.decompOk + '/' + si.decompChecked + ' 行、概念 ' + sc.decompOk + '/' + sc.decompChecked + ' 行逐行通过';
    var missingTotal = si.missing + sc.missing;
    if (missingTotal) identity += '；' + missingTotal + ' 条记录接口缺值（显示为 —）';
    if (si.decompFailed + sc.decompFailed) identity += '；差异 ' + (si.decompFailed + sc.decompFailed) + ' 行';
    dom['method-identity'].textContent = identity;
    dom['metric-asof-time'].classList.add('tone-gold');
  }

  function applySnapshot(next) {
    if (!validSnapshot(next)) throw new Error('联网资金快照结构无效');
    DATA = next;
    if (!DATA.markets[state.market]) state.market = 'industry';
    paintMetadata(DATA);
    buildRows(state.market);
    renderAll();
    return true;
  }

  function init() {
    cacheDom();
    if (!validSnapshot(DATA)) { renderFatal(); return; }
    paintMetadata(DATA);
    dom['sector-dialog'].addEventListener('close', function () {
      dom.backdropDown = false;
      var opener = dom.lastOpener;
      dom.lastOpener = null;
      if (opener && document.contains(opener) && typeof opener.focus === 'function') {
        opener.focus({ preventScroll: true });
      }
    });
    /* 记录打开详情的触发元素：原生 dialog 会自动回焦，这里用于确保排序重排后仍回到原按钮。 */
    dom['flow-rows'].addEventListener('click', function (event) {
      var t = event.target;
      if (t && t.closest && t.closest('.name-btn')) dom.lastOpener = t.closest('.name-btn');
    }, true);
    dom['rank-in'].addEventListener('click', function (event) {
      var t = event.target;
      if (t && t.closest && t.closest('.rank-row')) dom.lastOpener = t.closest('.rank-row');
    }, true);
    dom['rank-out'].addEventListener('click', function (event) {
      var t = event.target;
      if (t && t.closest && t.closest('.rank-row')) dom.lastOpener = t.closest('.rank-row');
    }, true);

    bindEvents();
    buildRows(state.market);
    renderAll();
  }

  window.SOLAR_CASHFLOW.openSector = openSector;
  window.SOLAR_CASHFLOW.applySnapshot = applySnapshot;
  window.SOLAR_CASHFLOW.getSnapshot = function () { return DATA; };
  window.SOLAR_CASHFLOW.getState = function () {
    return { market: state.market, key: state.key, dir: state.dir, filter: state.filter, query: state.query, rows: state.rows.length };
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
