(function () {
  'use strict';

  var D = window.__SOLAR_SELFCALC__;
  var STORAGE_KEY = 'solar.research.workspace.v1';
  var STORAGE_PREFIX = 'solar.research.workspace.v1';
  var SCHEMA = 'solar.research.workspace.v1';
  var SOURCE_LABEL = '独立归档 Tushare 日线';
  var STATUSES = ['观察中', '待验证', '已复盘', '已归档'];
  var CHECK_KEYS = ['market', 'concentration', 'volume', 'risk', 'plan'];
  var FILTER_LABEL = { buff: '量能奖励', risk: '风险触发', covered: '四项可算', all: '全部截面' };
  var FILTER_CONTEXT = {
    buff: '量能奖励：BUFF > 0，昨日量能的 5 倍以上部分按 3 分/倍计，单项最高 10 分。',
    risk: '风险触发：ZPEN、JPEN、RPEN 至少一项为负；请把风险分项与量能奖励一起读。',
    covered: '四项可算：BUFF、ZPEN、JPEN、RPEN 均有效，KNOWN 为四项原始和。',
    all: '全截面：最新独立归档快照中的全部证券；缺失分项显示为 —。'
  };
  var SORTS = {
    buffDesc: { field: 'buff', dir: -1, label: 'BUFF 高 → 低' },
    knownAsc: { field: 'known', dir: 1, label: '已知四项和 低 → 高' },
    knownDesc: { field: 'known', dir: -1, label: '已知四项和 高 → 低' },
    pctDesc: { field: 'pct', dir: -1, label: '涨跌幅 高 → 低' },
    pctAsc: { field: 'pct', dir: 1, label: '涨跌幅 低 → 高' },
    zpenAsc: { field: 'zpen', dir: 1, label: 'ZPEN 低 → 高' },
    jpenAsc: { field: 'jpen', dir: 1, label: 'JPEN 低 → 高' },
    rpenAsc: { field: 'rpen', dir: 1, label: 'RPEN 低 → 高' },
    closeDesc: { field: 'close', dir: -1, label: '最新价 高 → 低' },
    code: { field: 'code', dir: 1, label: '证券代码 升序' }
  };
  var SORT_COLUMN = {
    buffDesc: { column: 'buff', dir: 'descending' },
    knownAsc: { column: 'known', dir: 'ascending' },
    knownDesc: { column: 'known', dir: 'descending' },
    pctDesc: { column: 'pct', dir: 'descending' },
    pctAsc: { column: 'pct', dir: 'ascending' },
    zpenAsc: { column: 'zpen', dir: 'ascending' },
    jpenAsc: { column: 'jpen', dir: 'ascending' },
    rpenAsc: { column: 'rpen', dir: 'ascending' },
    closeDesc: { column: 'close', dir: 'descending' },
    code: { column: 'code', dir: 'ascending' }
  };
  var HEADER_SORT = { code: 'code', close: 'closeDesc', buff: 'buffDesc', zpen: 'zpenAsc', jpen: 'jpenAsc', rpen: 'rpenAsc' };
  var collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

  var stocks = (D && Array.isArray(D.stocks)) ? D.stocks.slice() : [];
  var dataReady = stocks.length > 0;
  var stockMap = Object.create(null);
  var history = (D && D.history && Array.isArray(D.history.avgKnown)) ? D.history.avgKnown : [];
  var stats = { all: 0, covered: 0, buff: 0, risk: 0, knownMean: null };
  var state = { pool: [], notes: [], checks: {} };
  var noticeText = '';
  var storageAvailable = true;
  var currentSort = 'buffDesc';
  var lastMatched = 0;
  var lastShown = 0;

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function $(id) { return document.getElementById(id); }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function localISO(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayISO() { return localISO(new Date()); }
  function addDaysISO(iso, days) {
    var p = iso.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    d.setDate(d.getDate() + days);
    return localISO(d);
  }
  function validDateString(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    var p = v.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return d.getFullYear() === Number(p[0]) && d.getMonth() === Number(p[1]) - 1 && d.getDate() === Number(p[2]);
  }
  function fmtInt(n) {
    if (!isNum(n)) return '—';
    return Math.round(n).toLocaleString('en-US');
  }
  function fmtRate(n, d) {
    if (!isNum(n) || !isNum(d) || d <= 0) return '—';
    return (n / d * 100).toFixed(1) + '%';
  }
  function fmtSigned(v, digits) {
    if (!isNum(v)) return '—';
    return (v > 0 ? '+' : '') + v.toFixed(digits);
  }
  function fmtPrice(v) { return isNum(v) ? v.toFixed(2) : '—'; }
  function fmtPct(v) { return isNum(v) ? fmtSigned(v, 2) + '%' : '—'; }
  function fmtUpdated(ts) {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '—';
    return localISO(d).slice(5) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function makeId() {
    var id;
    do { id = 'n_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8); }
    while (state && Array.isArray(state.notes) && state.notes.some(function (n) { return n && n.id === id; }));
    return id;
  }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }
  function hasAllFour(s) { return !!s && isNum(s.buff) && isNum(s.zpen) && isNum(s.jpen) && isNum(s.rpen); }
  function hasRisk(s) { return !!s && ((isNum(s.zpen) && s.zpen < 0) || (isNum(s.jpen) && s.jpen < 0) || (isNum(s.rpen) && s.rpen < 0)); }
  function cleanText(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
  function countChecks() { return CHECK_KEYS.reduce(function (n, key) { return n + (state.checks[key] === true ? 1 : 0); }, 0); }

  /* ---------- data overview ---------- */
  function initData() {
    if (!dataReady) return;
    stocks.forEach(function (s) { if (s && typeof s.code === 'string') stockMap[s.code] = s; });
    stats.all = stocks.length;
    stocks.forEach(function (s) {
      if (hasAllFour(s)) stats.covered++;
      if (s && isNum(s.buff) && s.buff > 0) stats.buff++;
      if (hasRisk(s)) stats.risk++;
    });
    var vals = stocks.map(function (s) { return s ? s.known : null; }).filter(isNum);
    stats.knownMean = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
  }

  /* ---------- storage ---------- */
  function freshState() { return { pool: [], notes: [], checks: {} }; }
  function snapshotObject(snap) {
    return { version: 1, pool: snap.pool, notes: snap.notes, checks: snap.checks };
  }
  function writeStateObject(snap) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshotObject(snap)));
      return true;
    } catch (err) {
      storageAvailable = false;
      return false;
    }
  }
  function archiveCorrupt(raw) {
    try { window.localStorage.setItem(STORAGE_PREFIX + '.corrupt.' + Date.now(), raw.slice(0, 250000)); } catch (err) { /* backup is best-effort */ }
  }
  function sanitizeState(parsed) {
    var out = freshState();
    var seenCodes = Object.create(null);
    var seenIds = Object.create(null);
    (parsed.pool || []).forEach(function (raw) {
      if (out.pool.length >= 200) return;
      if (typeof raw !== 'string') return;
      var code = raw.trim();
      if (!/^[A-Za-z0-9._-]{1,24}$/.test(code) || seenCodes[code]) return;
      seenCodes[code] = true;
      out.pool.push(code);
    });
    (parsed.notes || []).forEach(function (n) {
      if (out.notes.length >= 200 || !n || typeof n !== 'object') return;
      var subject = cleanText(n.subject, 80);
      var thesis = cleanText(n.thesis, 1200);
      if (!subject || !thesis) return;
      var id = (typeof n.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(n.id)) ? n.id : '';
      if (!id || seenIds[id]) {
        do { id = 'n_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8); } while (seenIds[id]);
      }
      seenIds[id] = true;
      var created = isNum(n.createdAt) ? n.createdAt : Date.now();
      out.notes.push({
        id: id,
        subject: subject,
        thesis: thesis,
        counter: cleanText(n.counter, 1200),
        reviewDate: validDateString(n.reviewDate) ? n.reviewDate : '',
        status: STATUSES.indexOf(n.status) >= 0 ? n.status : '观察中',
        createdAt: created,
        updatedAt: isNum(n.updatedAt) ? n.updatedAt : created
      });
    });
    if (parsed.checks && typeof parsed.checks === 'object' && !Array.isArray(parsed.checks)) {
      CHECK_KEYS.forEach(function (key) { if (parsed.checks[key] === true) out.checks[key] = true; });
    }
    return out;
  }
  function loadState() {
    var raw;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      storageAvailable = false;
      noticeText = '当前浏览器禁止读取本地存储，本次更改只在当前页面有效。';
      return freshState();
    }
    if (raw === null) return freshState();
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.version !== 1 ||
          !Array.isArray(parsed.pool) || !Array.isArray(parsed.notes) ||
          (parsed.checks !== undefined && (parsed.checks === null || typeof parsed.checks !== 'object' || Array.isArray(parsed.checks)))) {
        throw new Error('invalid workspace shape');
      }
      return sanitizeState(parsed);
    } catch (err) {
      archiveCorrupt(raw);
      var reset = freshState();
      var saved = writeStateObject(reset);
      noticeText = saved
        ? '检测到本地研究数据损坏，已恢复为空工作区，并为损坏内容保留了本地备份。'
        : '检测到本地研究数据损坏，已恢复为空工作区；当前浏览器未能写入本地存储，更改只在本次页面保留。';
      return reset;
    }
  }
  function persist() {
    if (writeStateObject(state)) return true;
    noticeText = '本地存储写入失败，最新更改只在当前页面保留。';
    renderNotice();
    return false;
  }
  function removeAllResearchStorage() {
    try {
      var keys = [];
      for (var i = 0; i < window.localStorage.length; i++) {
        var key = window.localStorage.key(i);
        if (key && key.indexOf(STORAGE_PREFIX) === 0) keys.push(key);
      }
      keys.forEach(function (k) { window.localStorage.removeItem(k); });
    } catch (err) { storageAvailable = false; }
  }
  function renderNotice() {
    var box = $('storage-notice');
    if (!box) return;
    if (noticeText) {
      $('storage-notice-text').textContent = noticeText;
      box.hidden = false;
    } else {
      box.hidden = true;
    }
  }
  var toastTimer = null;
  function showToast(message) {
    var toast = $('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.hidden = true; }, 3200);
  }

  /* ---------- daily brief ---------- */
  function renderBrief() {
    if (!dataReady) {
      $('hero-source').textContent = '独立行情数据尚未载入';
      $('hero-asof').textContent = '数据未就绪';
      $('brief-source').textContent = '独立归档数据未就绪';
      $('brief-asof').textContent = '未就绪';
      $('factor-asof').textContent = '—';
      $('brief-window-range').textContent = '独立归档窗口暂不可用';
      ['brief-covered', 'brief-covered-total', 'brief-covered-rate', 'brief-total', 'brief-buff', 'brief-buff-rate', 'brief-risk', 'brief-risk-rate', 'brief-known'].forEach(function (id) { $(id).textContent = '—'; });
      clearSpark();
      return;
    }
    var c = D.coverage || {};
    $('hero-source').textContent = SOURCE_LABEL;
    $('hero-asof').textContent = '截面 ' + (D.asOf || '—');
    $('brief-source').textContent = SOURCE_LABEL;
    $('brief-asof').textContent = D.asOf || '—';
    $('factor-asof').textContent = D.asOf || '—';
    $('brief-total').textContent = fmtInt(stats.all);
    $('brief-covered').textContent = fmtInt(stats.covered);
    $('brief-covered-total').textContent = '/ ' + fmtInt(stats.all) + ' 只';
    $('brief-covered-rate').textContent = fmtRate(stats.covered, stats.all);
    $('brief-buff').textContent = fmtInt(stats.buff);
    $('brief-buff-rate').textContent = fmtRate(stats.buff, stats.all);
    $('brief-risk').textContent = fmtInt(stats.risk);
    $('brief-risk-rate').textContent = fmtRate(stats.risk, stats.all);
    $('brief-known').textContent = stats.knownMean === null ? '—' : fmtSigned(stats.knownMean, 2);
    var days = c.tradingDays !== undefined ? c.tradingDays : history.length;
    $('brief-window-range').textContent = '独立归档窗口：' + (c.from || '—') + ' → ' + (c.to || '—') + ' · ' + days + ' 个交易日';
    renderSpark();
  }
  function clearSpark() {
    $('spark-points').setAttribute('points', '');
    $('spark-area').setAttribute('d', '');
    ['spark-min', 'spark-max', 'spark-latest'].forEach(function (id) { $(id).textContent = '—'; });
  }
  function renderSpark() {
    var vals = history.filter(isNum);
    if (vals.length < 2) { clearSpark(); return; }
    var lo = Math.min.apply(null, vals);
    var hi = Math.max.apply(null, vals);
    if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    var W = 420, H = 78, padX = 3, padTop = 7, padBottom = 7;
    var pts = [], firstX = 0, lastX = 0;
    for (var i = 0; i < history.length; i++) {
      if (!isNum(history[i])) continue;
      var x = padX + (i / (history.length - 1)) * (W - 2 * padX);
      var y = padTop + ((hi - history[i]) / (hi - lo)) * (H - padTop - padBottom);
      if (!pts.length) firstX = x;
      lastX = x;
      pts.push(x.toFixed(1) + ',' + y.toFixed(1));
    }
    $('spark-points').setAttribute('points', pts.join(' '));
    $('spark-area').setAttribute('d', 'M ' + firstX.toFixed(1) + ' ' + H + ' L ' + pts.join(' L ') + ' L ' + lastX.toFixed(1) + ' ' + H + ' Z');
    $('spark-min').textContent = fmtSigned(lo, 2);
    $('spark-max').textContent = fmtSigned(hi, 2);
    $('spark-latest').textContent = fmtSigned(vals[vals.length - 1], 2);
    $('brief-spark').setAttribute('aria-label', '近' + history.length + '个交易日已知四项等权均值历史走势，窗口低点' + fmtSigned(lo, 2) + '，窗口高点' + fmtSigned(hi, 2) + '，最新' + fmtSigned(vals[vals.length - 1], 2));
  }

  /* ---------- factor scan ---------- */
  function compareNullable(field, dir) {
    return function (a, b) {
      var av = a && isNum(a[field]) ? a[field] : null;
      var bv = b && isNum(b[field]) ? b[field] : null;
      if (av === null && bv === null) return collator.compare(a.code, b.code);
      if (av === null) return 1;
      if (bv === null) return -1;
      if (av !== bv) return (av - bv) * dir;
      return collator.compare(a.code, b.code);
    };
  }
  function getVisibleStocks() {
    var q = currentQuery().toLowerCase();
    var list = stocks.filter(function (s) {
      if (!s) return false;
      if (q && s.code.toLowerCase().indexOf(q) < 0 && String(s.name || '').toLowerCase().indexOf(q) < 0) return false;
      if (currentFilter() === 'buff') return isNum(s.buff) && s.buff > 0;
      if (currentFilter() === 'risk') return hasRisk(s);
      if (currentFilter() === 'covered') return hasAllFour(s);
      return true;
    });
    if (currentSort === 'code') {
      list.sort(function (a, b) { return collator.compare(a.code, b.code); });
    } else {
      var cfg = SORTS[currentSort] || SORTS.buffDesc;
      list.sort(compareNullable(cfg.field, cfg.dir));
    }
    return list;
  }
  function currentQuery() { var input = $('factor-search'); return input ? input.value.trim() : ''; }
  function currentFilter() {
    var active = document.querySelector('.filter-chip[aria-pressed="true"]');
    return active && FILTER_LABEL[active.getAttribute('data-filter')] ? active.getAttribute('data-filter') : 'buff';
  }
  function signClass(v) {
    if (!isNum(v)) return 'val-muted';
    if (v > 0) return 'val-pos';
    if (v < 0) return 'val-neg';
    return 'val-zero';
  }
  function riskClass(v) {
    if (!isNum(v)) return 'val-muted';
    if (v < 0) return 'val-risk';
    if (v > 0) return 'val-pos';
    return 'val-zero';
  }
  function setPoolButton(btn, s) {
    var code = s.code;
    var name = s.name || code;
    var inPool = state.pool.indexOf(code) >= 0;
    btn.textContent = inPool ? '★ 已入池' : '☆ 加入池';
    btn.classList.toggle('is-pooled', inPool);
    btn.setAttribute('aria-pressed', inPool ? 'true' : 'false');
    btn.setAttribute('aria-label', (inPool ? '将' : '将') + name + (inPool ? '移出研究池' : '加入研究池'));
  }
  function buildRow(s) {
    var tr = document.createElement('tr');
    tr.dataset.code = s.code;
    var th = document.createElement('th');
    th.scope = 'row';
    th.className = 'stock-cell';
    th.appendChild(el('span', 'stock-name', s.name || '—'));
    th.appendChild(el('span', 'stock-code', s.code));
    tr.appendChild(th);
    function cell(label, text, cls, extra) {
      var td = document.createElement('td');
      td.className = 'num' + (extra ? ' ' + extra : '');
      td.setAttribute('data-label', label);
      td.textContent = text;
      if (cls) td.classList.add(cls);
      tr.appendChild(td);
    }
    cell('最新价', fmtPrice(s.close), '');
    cell('涨跌幅', fmtPct(s.pct), signClass(s.pct));
    cell('已知四项和', fmtSigned(s.known, 2), signClass(s.known));
    cell('BUFF', isNum(s.buff) ? fmtSigned(s.buff, 2) : '—', isNum(s.buff) && s.buff > 0 ? 'val-buff' : (isNum(s.buff) ? 'val-zero' : 'val-muted'));
    cell('ZPEN', fmtSigned(s.zpen, 2), riskClass(s.zpen));
    cell('JPEN', fmtSigned(s.jpen, 2), riskClass(s.jpen));
    cell('RPEN', fmtSigned(s.rpen, 2), riskClass(s.rpen));
    var action = document.createElement('td');
    action.className = 'action-col';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pool-toggle';
    btn.dataset.code = s.code;
    setPoolButton(btn, s);
    action.appendChild(btn);
    tr.appendChild(action);
    return tr;
  }
  function renderFactorCounts() {
    if (!dataReady) {
      ['count-all', 'count-buff', 'count-risk', 'count-covered'].forEach(function (id) { $(id).textContent = '—'; });
      return;
    }
    $('count-all').textContent = fmtInt(stats.all);
    $('count-buff').textContent = fmtInt(stats.buff);
    $('count-risk').textContent = fmtInt(stats.risk);
    $('count-covered').textContent = fmtInt(stats.covered);
  }
  function updateSortHeaders() {
    var active = SORT_COLUMN[currentSort] || SORT_COLUMN.buffDesc;
    var ths = document.querySelectorAll('#factor-table thead th[data-column]');
    for (var i = 0; i < ths.length; i++) {
      if (ths[i].getAttribute('data-column') === active.column) ths[i].setAttribute('aria-sort', active.dir);
      else ths[i].removeAttribute('aria-sort');
    }
    var select = $('factor-sort');
    if (select) select.value = currentSort;
  }
  function emptyTableRow(message) {
    var tr = el('tr', 'empty-row');
    var td = el('td', 'empty', message);
    td.colSpan = 9;
    tr.appendChild(td);
    return tr;
  }
  function renderFactorBody() {
    var body = $('factor-body');
    clear(body);
    var q = currentQuery();
    if (!dataReady) {
      body.appendChild(emptyTableRow('独立行情快照未载入，因子扫描暂不可用。研究池与复盘笔记仍可使用。'));
      $('factor-summary').textContent = '数据未就绪';
      $('factor-context').textContent = '未加载 window.__SOLAR_SELFCALC__；请确认同源数据文件随页面提供。';
      $('factor-foot').textContent = '数据文件未就绪';
      $('factor-more').hidden = true;
      lastMatched = 0; lastShown = 0;
      updateSortHeaders();
      updateView();
      return;
    }
    var list = getVisibleStocks();
    var limit = parseInt(body.getAttribute('data-limit') || '60', 10);
    var shown = list.slice(0, limit);
    lastMatched = list.length;
    lastShown = shown.length;
    if (!list.length) {
      body.appendChild(emptyTableRow(q ? '没有匹配“' + q + '”的证券。试试名称、六位代码或切换筛选。' : '当前筛选下没有证券。'));
    } else {
      var frag = document.createDocumentFragment();
      shown.forEach(function (s) { frag.appendChild(buildRow(s)); });
      body.appendChild(frag);
    }
    var filter = currentFilter();
    if (q) {
      $('factor-summary').textContent = FILTER_LABEL[filter] + ' · 搜索“' + q + '” · 匹配 ' + fmtInt(list.length) + ' 只 · 显示 ' + fmtInt(shown.length) + ' 只';
    } else if (filter === 'buff') {
      $('factor-summary').textContent = '精选观察 · 量能奖励 BUFF > 0 · ' + fmtInt(list.length) + ' 只';
    } else {
      $('factor-summary').textContent = '筛选：' + FILTER_LABEL[filter] + ' · 匹配 ' + fmtInt(list.length) + ' 只 · 显示 ' + fmtInt(shown.length) + ' 只';
    }
    $('factor-context').textContent = FILTER_CONTEXT[filter];
    var sortCfg = SORTS[currentSort] || SORTS.buffDesc;
    $('factor-foot').textContent = '当前排序：' + sortCfg.label + ' · 数据日 ' + (D.asOf || '—') + ' · 独立试算，仅作研究记录。';
    var more = $('factor-more');
    more.hidden = list.length <= limit;
    if (!more.hidden) more.textContent = '再显示 60 只（剩余 ' + fmtInt(list.length - shown.length) + '）';
    updateSortHeaders();
    updateView();
  }
  function renderFactor() {
    renderFactorCounts();
    renderFactorBody();
  }
  function resetLimit() { $('factor-body').setAttribute('data-limit', '60'); }
  function setSort(sortKey) {
    if (!SORTS[sortKey]) return;
    currentSort = sortKey;
    resetLimit();
    $('factor-sort').value = sortKey;
    renderFactorBody();
  }
  function syncPoolButtons(code) {
    var buttons = document.querySelectorAll('#factor-body .pool-toggle');
    for (var i = 0; i < buttons.length; i++) {
      if (buttons[i].dataset.code === code) {
        var s = stockMap[code] || { code: code, name: code };
        setPoolButton(buttons[i], s);
      }
    }
  }

  /* ---------- research pool ---------- */
  function renderPool() {
    var list = $('pool-list');
    clear(list);
    $('pool-count').textContent = state.pool.length + ' 只';
    if (!state.pool.length) {
      var empty = el('div', 'empty-state pool-empty');
      empty.appendChild(el('span', 'empty-glyph', '☆'));
      empty.appendChild(el('strong', '', '研究池还是空的'));
      empty.appendChild(el('p', '', '在上方因子扫描里点「加入池」，把第一只值得复查的证券放进来。'));
      var link = el('a', 'btn btn-ghost btn-small', '去因子观察');
      link.href = '#factor-lab';
      empty.appendChild(link);
      list.appendChild(empty);
      return;
    }
    var frag = document.createDocumentFragment();
    state.pool.forEach(function (code) {
      var s = stockMap[code];
      var name = s && s.name ? s.name : code;
      var item = el('div', 'pool-item');
      var info = el('div', 'pool-info');
      var line = el('div', 'pool-name-line');
      line.appendChild(el('b', 'pool-name', name));
      line.appendChild(el('span', 'code-tag', code));
      info.appendChild(line);
      if (s) {
        var meta = el('div', 'pool-meta');
        meta.appendChild(el('span', 'pool-price', '最新 ' + fmtPrice(s.close)));
        meta.appendChild(el('span', signClass(s.pct), fmtPct(s.pct)));
        meta.appendChild(el('span', 'pool-known', '已知和 ' + fmtSigned(s.known, 2)));
        info.appendChild(meta);
      } else {
        info.appendChild(el('p', 'pool-missing', '当前快照中没有这只证券，仍可记笔记或移除。'));
      }
      item.appendChild(info);
      var actions = el('div', 'pool-actions');
      var noteBtn = el('button', 'btn-text pool-note', '记笔记');
      noteBtn.type = 'button';
      noteBtn.dataset.poolAction = 'note';
      noteBtn.dataset.code = code;
      noteBtn.setAttribute('aria-label', '为' + name + '新建复盘笔记');
      var removeBtn = el('button', 'btn-text danger pool-remove', '移除');
      removeBtn.type = 'button';
      removeBtn.dataset.poolAction = 'remove';
      removeBtn.dataset.code = code;
      removeBtn.setAttribute('aria-label', '将' + name + '移出研究池');
      actions.appendChild(noteBtn);
      actions.appendChild(removeBtn);
      item.appendChild(actions);
      frag.appendChild(item);
    });
    list.appendChild(frag);
  }
  function togglePool(code) {
    var idx = state.pool.indexOf(code);
    var added = false, removed = false;
    var s = stockMap[code];
    var name = s && s.name ? s.name : code;
    if (idx >= 0) {
      state.pool.splice(idx, 1);
      removed = true;
    } else {
      if (state.pool.length >= 200) { showToast('研究池最多保留 200 只证券。'); return { added: false, removed: false }; }
      state.pool.push(code);
      added = true;
    }
    persist();
    renderPool();
    renderSubjectSuggestions();
    updateHero();
    syncPoolButtons(code);
    updateView();
    showToast((added ? '已加入研究池：' : '已移出研究池：') + name);
    return { added: added, removed: removed };
  }
  function renderSubjectSuggestions() {
    var dl = $('subject-suggestions');
    if (!dl) return;
    clear(dl);
    state.pool.forEach(function (code) {
      var s = stockMap[code];
      var opt = document.createElement('option');
      opt.value = s && s.name ? s.name + ' · ' + code : code;
      dl.appendChild(opt);
    });
  }

  /* ---------- notes ---------- */
  function findNote(id) {
    for (var i = 0; i < state.notes.length; i++) if (state.notes[i].id === id) return state.notes[i];
    return null;
  }
  function reviewBadgeInfo(note, today) {
    if (!note.reviewDate) return { text: '未设复查日', cls: 'review-none' };
    if (note.reviewDate === today) return { text: '今日复查', cls: 'review-due' };
    if (note.reviewDate < today && note.status !== '已归档') return { text: '待复查 · ' + note.reviewDate, cls: 'review-overdue' };
    return { text: '复查 ' + note.reviewDate, cls: note.status === '已归档' ? 'review-none' : 'review-upcoming' };
  }
  function renderNotes() {
    var list = $('notes-list');
    clear(list);
    $('note-count').textContent = state.notes.length + ' 条';
    if (!state.notes.length) {
      var empty = el('div', 'empty-state notes-empty');
      empty.appendChild(el('span', 'empty-glyph', '✎'));
      empty.appendChild(el('strong', '', '还没有复盘笔记'));
      empty.appendChild(el('p', '', '可以从一条真实模板开始，把“待补充”换成自己的观察、反证和复查日期。模板不是荐股，也不虚构收益。'));
      var grid = el('div', 'template-grid');
      var templates = [
        { kind: 'volume', tag: '示例模板 · 量能', title: '量能异动复盘', desc: '从“量能奖励是否持续、是否被风险抵消”开始。' },
        { kind: 'risk', tag: '示例模板 · 风险', title: '风险分项核查', desc: '分清涨幅过热、J 值与 RSI3 的机械惩罚。' }
      ];
      templates.forEach(function (t) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'template-card';
        b.dataset.template = t.kind;
        b.appendChild(el('span', 'template-tag', t.tag));
        b.appendChild(el('b', '', t.title));
        b.appendChild(el('small', '', t.desc));
        grid.appendChild(b);
      });
      empty.appendChild(grid);
      list.appendChild(empty);
      return;
    }
    var today = todayISO();
    var sorted = state.notes.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    var frag = document.createDocumentFragment();
    sorted.forEach(function (note) {
      var card = el('article', 'note-card');
      card.dataset.noteId = note.id;
      var top = el('div', 'note-top');
      var pill = el('span', 'status-pill', note.status);
      pill.dataset.status = note.status;
      top.appendChild(pill);
      var review = reviewBadgeInfo(note, today);
      top.appendChild(el('span', 'review-badge ' + review.cls, review.text));
      card.appendChild(top);
      var title = el('h4', 'note-title', note.subject);
      title.tabIndex = -1;
      card.appendChild(title);
      var thesisBlock = el('div', 'note-block thesis');
      thesisBlock.appendChild(el('span', 'note-block-label', '核心论点'));
      thesisBlock.appendChild(el('p', 'note-text', note.thesis));
      card.appendChild(thesisBlock);
      var counterBlock = el('div', 'note-block counter');
      counterBlock.appendChild(el('span', 'note-block-label', '风险 / 反证'));
      counterBlock.appendChild(el('p', 'note-text' + (note.counter ? '' : ' is-empty'), note.counter || '尚未填写风险 / 反证。'));
      card.appendChild(counterBlock);
      var foot = el('div', 'note-foot');
      foot.appendChild(el('span', 'note-updated', '更新 ' + fmtUpdated(note.updatedAt)));
      var actions = el('div', 'note-actions');
      var editBtn = el('button', 'btn-text', '编辑');
      editBtn.type = 'button';
      editBtn.dataset.noteAction = 'edit';
      editBtn.setAttribute('aria-label', '编辑笔记：' + note.subject);
      var delBtn = el('button', 'btn-text danger', '删除');
      delBtn.type = 'button';
      delBtn.dataset.noteAction = 'delete';
      delBtn.setAttribute('aria-label', '删除笔记：' + note.subject);
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      foot.appendChild(actions);
      card.appendChild(foot);
      frag.appendChild(card);
    });
    list.appendChild(frag);
  }
  function showNoteError(message, focusEl) {
    var box = $('note-error');
    box.textContent = message;
    box.hidden = false;
    if (focusEl && typeof focusEl.focus === 'function') focusEl.focus();
  }
  function hideNoteError() {
    var box = $('note-error');
    box.hidden = true;
    box.textContent = '';
  }
  function makeTemplate(kind) {
    var due = addDaysISO(todayISO(), 3);
    if (kind === 'risk') {
      return {
        subject: '风险分项核查（示例模板）',
        status: '观察中',
        reviewDate: due,
        thesis: '待补充：风险主要来自涨幅过热（ZPEN）、J 值（JPEN）还是 RSI3（RPEN）？这些惩罚与价格行为是否一致？',
        counter: '待补充：分项是否只是指标预热或机械阈值触发？有哪些价格或量能证据会削弱这个风险判断？'
      };
    }
    return {
      subject: '量能异动观察（示例模板）',
      status: '待验证',
      reviewDate: due,
      thesis: '待补充：量能奖励具体来自什么事件或信号？放量是否具备持续性，哪些风险分项同时在发出警告？',
      counter: '待补充：是否有公告、复牌、指数调整或一次性成交因素？若量能快速回落，什么条件会让我降低关注等级？'
    };
  }
  function openNoteDialog(note) {
    var dlg = $('note-dialog');
    hideNoteError();
    var editing = !!(note && note.id);
    $('note-dialog-title').textContent = editing ? '编辑复盘笔记' : '新建复盘笔记';
    $('note-id').value = editing ? note.id : '';
    $('note-subject').value = note && note.subject ? note.subject : '';
    $('note-status').value = note && STATUSES.indexOf(note.status) >= 0 ? note.status : '观察中';
    $('note-review').value = note && note.reviewDate ? note.reviewDate : '';
    $('note-thesis').value = note && note.thesis ? note.thesis : '';
    $('note-counter').value = note && note.counter ? note.counter : '';
    if (!dlg.open) dlg.showModal();
    window.requestAnimationFrame(function () { var subject = $('note-subject'); if (subject) subject.focus(); });
  }
  function closeNoteDialog() {
    var dlg = $('note-dialog');
    if (dlg.open) dlg.close('cancel');
  }
  function saveNote(ev) {
    if (ev) ev.preventDefault();
    var id = $('note-id').value;
    var subject = $('note-subject').value.trim();
    var thesis = $('note-thesis').value.trim();
    var counter = $('note-counter').value.trim();
    var review = $('note-review').value;
    var status = STATUSES.indexOf($('note-status').value) >= 0 ? $('note-status').value : '观察中';
    if (!subject) { showNoteError('请填写研究对象。', $('note-subject')); return; }
    if (!thesis) { showNoteError('请填写核心论点；可以先写下一句待验证的假设。', $('note-thesis')); return; }
    if (review && !validDateString(review)) { showNoteError('复查日期格式无效，请重新选择。', $('note-review')); return; }
    var wasEdit = !!id;
    var now = Date.now();
    var savedId = id;
    if (wasEdit) {
      var existing = findNote(id);
      if (!existing) { showNoteError('这条笔记已不存在，可能已在其他标签页移除。', $('note-subject')); return; }
      existing.subject = subject;
      existing.thesis = thesis;
      existing.counter = counter;
      existing.reviewDate = review || '';
      existing.status = status;
      existing.updatedAt = now;
    } else {
      if (state.notes.length >= 200) { showNoteError('最多保留 200 条本地笔记；可先导出并清理旧记录。', $('note-subject')); return; }
      do { savedId = makeId(); } while (findNote(savedId));
      state.notes.push({ id: savedId, subject: subject, thesis: thesis, counter: counter, reviewDate: review || '', status: status, createdAt: now, updatedAt: now });
    }
    persist();
    $('note-dialog').close('saved');
    renderNotes();
    renderSubjectSuggestions();
    updateHero();
    updateView();
    showToast(wasEdit ? '复盘笔记已更新。' : '复盘笔记已保存。');
    window.setTimeout(function () {
      var titleEl = document.querySelector('.note-card[data-note-id="' + savedId + '"] .note-title');
      if (titleEl) titleEl.focus();
    }, 30);
  }
  function openDeleteDialog(note) {
    $('delete-dialog').dataset.noteId = note.id;
    $('delete-target').textContent = note.subject;
    var dlg = $('delete-dialog');
    if (!dlg.open) dlg.showModal();
    $('delete-cancel').focus();
  }

  /* ---------- checklist / hero / view ---------- */
  function updateHero() {
    $('hero-pool-count').textContent = String(state.pool.length);
    $('hero-note-count').textContent = String(state.notes.length);
    $('hero-check-count').textContent = countChecks() + '/' + CHECK_KEYS.length;
  }
  function updateChecklist() {
    var done = 0;
    var inputs = document.querySelectorAll('.check-input');
    for (var i = 0; i < inputs.length; i++) {
      var key = inputs[i].getAttribute('data-check');
      var on = state.checks[key] === true;
      inputs[i].checked = on;
      if (on) done++;
    }
    $('checklist-progress').textContent = done + ' / ' + CHECK_KEYS.length + ' 已完成';
    $('checklist-bar').value = done;
    $('checklist-bar').textContent = done + ' / ' + CHECK_KEYS.length;
  }
  function updateView() {
    window.__SOLAR_RESEARCH_VIEW__ = {
      asOf: dataReady ? (D.asOf || null) : null,
      source: dataReady ? SOURCE_LABEL : null,
      storageKey: STORAGE_KEY,
      counts: { all: stats.all, covered: stats.covered, buff: stats.buff, risk: stats.risk, knownMean: stats.knownMean },
      filter: currentFilter(),
      sort: currentSort,
      query: currentQuery(),
      matched: lastMatched,
      shown: lastShown,
      pool: state.pool.slice(),
      notes: state.notes.length,
      checksDone: countChecks()
    };
  }
  function renderAll() {
    renderBrief();
    renderFactor();
    renderPool();
    renderNotes();
    renderSubjectSuggestions();
    updateHero();
    updateChecklist();
    renderNotice();
    updateView();
  }

  /* ---------- export / clear ---------- */
  function exportData() {
    var payload = {
      schema: SCHEMA,
      exportedAt: new Date().toISOString(),
      snapshotAsOf: dataReady ? (D.asOf || null) : null,
      pool: state.pool.map(function (code) {
        var s = stockMap[code];
        return { code: code, name: s && s.name ? s.name : null };
      }),
      notes: state.notes.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; }),
      checklist: CHECK_KEYS.map(function (key) { return { key: key, done: state.checks[key] === true }; })
    };
    var text = JSON.stringify(payload, null, 2);
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'solar-research-' + todayISO() + '.json';
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
    showToast('已导出研究数据 JSON。');
  }
  function clearResearchData() {
    state = freshState();
    removeAllResearchStorage();
    var dlg = $('clear-dialog');
    if (dlg.open) dlg.close('cleared');
    renderAll();
    showToast('已清空本地研究数据，登录状态不受影响。');
    var heading = $('pool-title');
    if (heading) heading.focus();
  }

  /* ---------- events ---------- */
  function setupListeners() {
    $('hero-new-note').addEventListener('click', function () { openNoteDialog(null); });
    $('new-note').addEventListener('click', function () { openNoteDialog(null); });

    $('factor-search').addEventListener('input', function () { resetLimit(); renderFactorBody(); });
    $('factor-sort').addEventListener('change', function () { setSort($('factor-sort').value); });
    var chips = document.querySelectorAll('.filter-chip');
    for (var i = 0; i < chips.length; i++) {
      chips[i].addEventListener('click', function () {
        var filter = this.getAttribute('data-filter');
        if (!FILTER_LABEL[filter]) return;
        for (var j = 0; j < chips.length; j++) chips[j].setAttribute('aria-pressed', chips[j] === this ? 'true' : 'false');
        resetLimit();
        renderFactorBody();
      });
    }
    $('factor-more').addEventListener('click', function () {
      var body = $('factor-body');
      var limit = parseInt(body.getAttribute('data-limit') || '60', 10);
      limit += 60;
      if (limit > lastMatched) limit = Math.ceil(lastMatched / 60) * 60 || 60;
      body.setAttribute('data-limit', String(limit));
      renderFactorBody();
    });
    $('factor-table').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-sort-col]') : null;
      if (!btn) return;
      var col = btn.getAttribute('data-sort-col');
      var next;
      if (col === 'pct') next = currentSort === 'pctDesc' ? 'pctAsc' : 'pctDesc';
      else if (col === 'known') next = currentSort === 'knownAsc' ? 'knownDesc' : 'knownAsc';
      else next = HEADER_SORT[col] || 'code';
      setSort(next);
    });
    $('factor-body').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('.pool-toggle') : null;
      if (!btn) return;
      togglePool(btn.dataset.code);
    });
    $('pool-list').addEventListener('click', function (ev) {
      var noteBtn = ev.target.closest ? ev.target.closest('[data-pool-action="note"]') : null;
      if (noteBtn) {
        var code = noteBtn.dataset.code;
        var s = stockMap[code];
        openNoteDialog({ subject: s && s.name ? s.name + ' · ' + code : code, status: '观察中', thesis: '', counter: '', reviewDate: '' });
        return;
      }
      var removeBtn = ev.target.closest ? ev.target.closest('[data-pool-action="remove"]') : null;
      if (removeBtn) {
        var res = togglePool(removeBtn.dataset.code);
        if (res.removed) {
          var heading = $('pool-title');
          if (heading) heading.focus();
        }
      }
    });
    $('notes-list').addEventListener('click', function (ev) {
      var tpl = ev.target.closest ? ev.target.closest('[data-template]') : null;
      if (tpl) { openNoteDialog(makeTemplate(tpl.dataset.template)); return; }
      var btn = ev.target.closest ? ev.target.closest('[data-note-action]') : null;
      if (!btn) return;
      var card = btn.closest('.note-card');
      if (!card) return;
      var note = findNote(card.dataset.noteId);
      if (!note) return;
      if (btn.dataset.noteAction === 'edit') openNoteDialog(note);
      else if (btn.dataset.noteAction === 'delete') openDeleteDialog(note);
    });

    $('note-form').addEventListener('submit', saveNote);
    $('note-form').addEventListener('input', function () { if (!$('note-error').hidden) hideNoteError(); });
    $('note-close').addEventListener('click', closeNoteDialog);
    $('note-cancel').addEventListener('click', closeNoteDialog);
    $('note-dialog').addEventListener('close', hideNoteError);
    $('note-dialog').addEventListener('cancel', hideNoteError);

    $('delete-cancel').addEventListener('click', function () { $('delete-dialog').close('cancel'); });
    $('delete-confirm').addEventListener('click', function () {
      var dlg = $('delete-dialog');
      var id = dlg.dataset.noteId;
      for (var i = 0; i < state.notes.length; i++) {
        if (state.notes[i].id === id) { state.notes.splice(i, 1); break; }
      }
      persist();
      dlg.close('deleted');
      delete dlg.dataset.noteId;
      renderNotes();
      renderSubjectSuggestions();
      updateHero();
      updateView();
      showToast('复盘笔记已删除。');
      var heading = $('notes-title');
      if (heading) heading.focus();
    });

    $('export-data').addEventListener('click', exportData);
    $('clear-data').addEventListener('click', function () {
      var dlg = $('clear-dialog');
      dlg.returnValue = '';
      if (!dlg.open) dlg.showModal();
      $('clear-cancel').focus();
    });
    $('clear-cancel').addEventListener('click', function () { $('clear-dialog').close('cancel'); });
    $('clear-dialog').addEventListener('close', function () { this.returnValue = ''; });
    $('clear-confirm').addEventListener('click', clearResearchData);

    var checks = document.querySelectorAll('.check-input');
    for (var k = 0; k < checks.length; k++) {
      checks[k].addEventListener('change', function () {
        var key = this.getAttribute('data-check');
        if (CHECK_KEYS.indexOf(key) < 0) return;
        if (this.checked) state.checks[key] = true;
        else delete state.checks[key];
        persist();
        updateChecklist();
        updateHero();
        updateView();
      });
    }
    $('storage-notice-close').addEventListener('click', function () { noticeText = ''; renderNotice(); });

    if (!dataReady) {
      $('factor-search').disabled = true;
      $('factor-sort').disabled = true;
      $('factor-more').disabled = true;
      for (var c = 0; c < chips.length; c++) chips[c].disabled = true;
    }
  }

  /* ---------- boot ---------- */
  initData();
  $('factor-body').setAttribute('data-limit', '60');
  state = loadState();
  setupListeners();
  renderAll();
  if (noticeText) renderNotice();
  try {
    document.dispatchEvent(new CustomEvent('solar:research-ready', { detail: { asOf: dataReady ? D.asOf : null, storageKey: STORAGE_KEY } }));
  } catch (err) { /* CustomEvent is optional */ }
})();
