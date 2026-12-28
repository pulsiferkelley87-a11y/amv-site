(function () {
  'use strict';

  const DATA = window.__SOLAR_MARKET__;
  const WATCH_KEY = 'solar.market.watchlist.v1';
  const DEFAULT_WATCH = ['sh000001', 'sz399006', 'sh000985'];
  const SERIES_COLORS = ['#efb95c', '#f27a8a', '#63c8ac', '#78b6ff', '#c4a5ff', '#f09a58'];
  const ROSE = '#f27a8a';
  const TEAL = '#63c8ac';
  const GOLD = '#efb95c';
  const SKY = '#78b6ff';
  const NEUTRAL = '#aebdca';
  const MONO = '"Cascadia Mono", Consolas, monospace';
  const SANS = '"Microsoft YaHei UI", "PingFang SC", sans-serif';
  const SORT_LABELS = { name: '指数名称', price: '最新点位', change: '涨跌额', pct: '涨跌幅', amount: '成交额', range30: '近30日表现' };
  const ORDER_TEXT = {
    name: { asc: '名称升序', desc: '名称降序' },
    price: { asc: '点位从低到高', desc: '点位从高到低' },
    change: { asc: '涨跌额从低到高', desc: '涨跌额从高到低' },
    pct: { asc: '涨幅从低到高', desc: '涨幅从高到低' },
    amount: { asc: '成交额从低到高', desc: '成交额从高到低' },
    range30: { asc: '近30日表现从低到高', desc: '近30日表现从高到低' }
  };
  const POOL_META = {
    limitUp: { label: '涨停观察', order: '按涨幅由高到低 · 规则估算' },
    limitDown: { label: '跌停观察', order: '按跌幅由大到小 · 规则估算' },
    active: { label: '成交活跃', order: '按成交额由高到低 · 前20只' }
  };

  const state = {
    data: DATA || null,
    selected: DATA && Array.isArray(DATA.indexes) && DATA.indexes[0] ? DATA.indexes[0].symbol : null,
    range: 120,
    watch: [],
    storageOk: true,
    sortKey: null,
    sortDir: 'asc',
    query: '',
    pool: 'limitUp',
    poolQuery: ''
  };
  const charts = { kline: null, breadth: null, compare: null };
  let hoverK = null;
  let hoverB = null;
  let hoverC = null;
  let resizeRaf = 0;

  function $(id) { return document.getElementById(id); }
  function isNum(value) { return typeof value === 'number' && Number.isFinite(value); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function hexToRgba(hex, alpha) {
    const raw = hex.replace('#', '');
    const r = parseInt(raw.slice(0, 2), 16);
    const g = parseInt(raw.slice(2, 4), 16);
    const b = parseInt(raw.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }
  function reduceMotion() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }

  // Pure formatters and view helpers, also exported for offline checks.
  function signed(value, digits) {
    const d = digits == null ? 2 : digits;
    if (!isNum(value)) return '--';
    const clean = Math.abs(value) < 0.5 * Math.pow(10, -d) ? 0 : value;
    return (clean > 0 ? '+' : '') + clean.toFixed(d);
  }
  function toneOf(value) {
    if (!isNum(value) || Math.abs(value) < 0.00005) return 'is-flat';
    return value > 0 ? 'is-up' : 'is-down';
  }
  function arrowOf(value) {
    if (!isNum(value) || Math.abs(value) < 0.00005) return '—';
    return value > 0 ? '▲' : '▼';
  }
  function formatPoint(value) {
    if (!isNum(value)) return '--';
    return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function formatStockPrice(value) {
    if (!isNum(value)) return '--';
    return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  }
  function formatYiValue(amount) {
    if (!isNum(amount)) return '--';
    const yi = amount / 100000000;
    return yi >= 1000
      ? yi.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
      : yi.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function formatAmountYi(amount) {
    return formatYiValue(amount) === '--' ? '--' : formatYiValue(amount) + ' 亿';
  }
  function formatPoolAmount(amount) {
    if (!isNum(amount)) return '--';
    if (amount >= 100000000) return (amount / 100000000).toFixed(2) + ' 亿';
    if (amount >= 10000) return (amount / 10000).toFixed(0) + ' 万';
    return Math.round(amount) + ' 元';
  }
  function formatVolume(value) {
    if (!isNum(value)) return '--';
    if (value >= 100000000) return (value / 100000000).toFixed(2) + '亿';
    if (value >= 10000) return (value / 10000).toFixed(1) + '万';
    return Math.round(value).toLocaleString('en-US');
  }
  function formatCaptured(iso) {
    if (typeof iso !== 'string') return '--';
    const match = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
    return match ? match[1] + ' ' + match[2] + ' UTC+8' : iso;
  }
  function formatAsOfLabel(data) {
    const intraday = data.session && data.session.phase === 'intraday';
    return data.asOf + ' · ' + (intraday ? '当日快照' : '收盘');
  }
  function rangeReturn(rows, period) {
    if (!Array.isArray(rows) || rows.length <= period || period < 1) return null;
    const end = rows[rows.length - 1][2];
    const start = rows[rows.length - 1 - period][2];
    if (!isNum(end) || !isNum(start) || start === 0) return null;
    return (end / start - 1) * 100;
  }
  function movingAverage(values, period) {
    const out = new Array(values.length).fill(null);
    let sum = 0;
    for (let i = 0; i < values.length; i += 1) {
      sum += values[i];
      if (i >= period) sum -= values[i - period];
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }
  function normalizeSeries(rows, days) {
    const count = days == null ? 30 : days;
    const last = rows.slice(-count);
    if (!last.length) return [];
    const base = last[0][2];
    if (!isNum(base) || base === 0) return [];
    return last.map(function (row) {
      return { date: row[0], value: (row[2] / base - 1) * 100, close: row[2] };
    });
  }
  function filterIndexes(indexes, query) {
    const list = Array.isArray(indexes) ? indexes : [];
    const q = String(query == null ? '' : query).trim().toLowerCase();
    if (!q) return list.slice();
    return list.filter(function (item) {
      return (String(item.name) + ' ' + String(item.code) + ' ' + String(item.symbol)).toLowerCase().indexOf(q) !== -1;
    });
  }
  function sortIndexes(indexes, key, dir, klines) {
    const list = Array.isArray(indexes) ? indexes.slice() : [];
    if (!key || !SORT_LABELS[key]) return list;
    const origin = new Map(list.map(function (item, index) { return [item.symbol, index]; }));
    const sign = dir === 'desc' ? -1 : 1;
    function accessor(item) {
      if (key === 'range30') return rangeReturn(klines && klines[item.symbol], 30);
      return item[key];
    }
    return list.sort(function (a, b) {
      const av = accessor(a);
      const bv = accessor(b);
      const aMissing = av == null || (typeof av === 'number' && !Number.isFinite(av));
      const bMissing = bv == null || (typeof bv === 'number' && !Number.isFinite(bv));
      if (aMissing || bMissing) {
        if (aMissing && bMissing) return origin.get(a.symbol) - origin.get(b.symbol);
        return aMissing ? 1 : -1;
      }
      if (typeof av === 'string' || typeof bv === 'string') {
        const compared = String(av).localeCompare(String(bv), 'zh-CN');
        return compared ? compared * sign : origin.get(a.symbol) - origin.get(b.symbol);
      }
      if (av === bv) return origin.get(a.symbol) - origin.get(b.symbol);
      return (av - bv) * sign;
    });
  }

  window.__MARKET_VIEW__ = Object.freeze({
    formatPoint: formatPoint,
    signed: signed,
    toneOf: toneOf,
    arrowOf: arrowOf,
    rangeReturn: rangeReturn,
    movingAverage: movingAverage,
    normalizeSeries: normalizeSeries,
    filterIndexes: filterIndexes,
    sortIndexes: sortIndexes
  });

  function indexBySymbol(symbol) {
    return state.data && state.data.indexes.find(function (item) { return item.symbol === symbol; });
  }
  function seriesColor(symbol) {
    if (!state.data) return SERIES_COLORS[0];
    const position = state.data.indexes.findIndex(function (item) { return item.symbol === symbol; });
    return SERIES_COLORS[(position < 0 ? 0 : position) % SERIES_COLORS.length];
  }
  function announce(message) {
    const live = $('market-live');
    if (live) live.textContent = message;
  }

  // Snapshot metadata
  function renderSnapshotMeta() {
    const data = state.data;
    const session = data.session || { label: '快照', note: '静态公开行情快照，并非实时终端。' };
    $('session-label').textContent = session.label;
    $('session-note').textContent = session.note;
    const local = document.querySelector('.snapshot-local');
    if (local) local.textContent = data.live ? 'BROWSER LIVE · PUBLIC DATA' : 'LOCAL SNAPSHOT';
    const badge = $('snapshot-badge');
    if (badge) badge.querySelector('span').textContent = session.label;
    $('as-of').textContent = formatAsOfLabel(data);
    $('captured-at').textContent = formatCaptured(data.capturedAt);
    $('source-label').textContent = data.source || '公开行情';
  }

  // Index cards
  function sparkSvg(index) {
    const rows = (state.data.klines && state.data.klines[index.symbol]) || [];
    const closes = rows.slice(-30).map(function (row) { return row[2]; });
    if (closes.length < 2) return '';
    const min = Math.min.apply(null, closes);
    const max = Math.max.apply(null, closes);
    const span = max - min || 1;
    const points = closes.map(function (value, i) {
      return [(i / (closes.length - 1)) * 100, 31 - ((value - min) / span) * 27];
    });
    const pointText = points.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
    const tone = toneOf(index.pct);
    const color = tone === 'is-up' ? ROSE : tone === 'is-down' ? TEAL : '#9fb2c4';
    const gradientId = 'spark-grad-' + index.symbol;
    return '<svg viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
      '<defs><linearGradient id="' + gradientId + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + color + '" stop-opacity="0.22"></stop>' +
      '<stop offset="1" stop-color="' + color + '" stop-opacity="0"></stop></linearGradient></defs>' +
      '<polygon points="0,34 ' + pointText + ' 100,34" fill="url(#' + gradientId + ')"></polygon>' +
      '<polyline points="' + pointText + '" fill="none" stroke="' + color + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"></polyline>' +
      '</svg>';
  }
  function watchControlLabel(index, watched, short) {
    if (short) return (watched ? '将' : '把') + index.name + (watched ? '移出' : '加入') + '观察池';
    return (watched ? '将' : '把') + index.name + (watched ? '移出' : '加入') + '同屏观察';
  }
  function renderCards() {
    const host = $('index-cards');
    if (!host) return;
    host.innerHTML = state.data.indexes.map(function (index) {
      const watched = state.watch.indexOf(index.symbol) !== -1;
      const selected = index.symbol === state.selected;
      const tone = toneOf(index.pct);
      const aria = '选择' + index.name + '查看日K，最新点位' + formatPoint(index.price) + '，涨跌幅' + signed(index.pct, 2) + '%';
      return '<article class="index-card' + (selected ? ' is-selected' : '') + '" data-card="' + esc(index.symbol) + '">' +
        '<button type="button" class="index-select" data-select="' + esc(index.symbol) + '" aria-pressed="' + selected + '" aria-label="' + esc(aria) + '">' +
        '<span class="index-name">' + esc(index.name) + '</span>' +
        '<span class="index-code">' + esc(index.code) + ' · ' + esc(index.market) + '</span>' +
        '<span class="index-point">' + formatPoint(index.price) + '</span>' +
        '<span class="index-change-row"><span class="' + tone + '">' + arrowOf(index.change) + ' ' + signed(index.change, 2) + '</span>' +
        '<span class="index-pct ' + tone + '">' + signed(index.pct, 2) + '%</span></span>' +
        '<span class="index-spark" aria-hidden="true">' + sparkSvg(index) + '</span>' +
        '<span class="index-foot"><span>成交额</span><b>' + esc(formatAmountYi(index.amount)) + '</b></span>' +
        '</button>' +
        '<button type="button" class="watch-toggle' + (watched ? ' is-watched' : '') + '" data-watch="' + esc(index.symbol) + '" aria-pressed="' + watched + '" aria-label="' + esc(watchControlLabel(index, watched, false)) + '" title="' + (watched ? '移出同屏观察' : '加入同屏观察') + '">' + (watched ? '★' : '☆') + '</button>' +
        '</article>';
    }).join('');
  }
  function syncSelection() {
    document.querySelectorAll('.index-card').forEach(function (card) {
      card.classList.toggle('is-selected', card.dataset.card === state.selected);
    });
    document.querySelectorAll('.index-select').forEach(function (button) {
      button.setAttribute('aria-pressed', button.dataset.select === state.selected ? 'true' : 'false');
    });
    document.querySelectorAll('#index-tbody .index-row').forEach(function (row) {
      row.classList.toggle('is-selected', row.dataset.symbol === state.selected);
    });
  }
  function syncWatchControls() {
    document.querySelectorAll('[data-watch]').forEach(function (button) {
      const symbol = button.getAttribute('data-watch');
      const index = indexBySymbol(symbol);
      if (!index) return;
      const watched = state.watch.indexOf(symbol) !== -1;
      button.setAttribute('aria-pressed', watched ? 'true' : 'false');
      button.textContent = watched ? '★' : '☆';
      if (button.classList.contains('watch-toggle')) button.classList.toggle('is-watched', watched);
      const shortLabel = button.classList.contains('row-star');
      button.setAttribute('aria-label', watchControlLabel(index, watched, shortLabel));
      button.title = shortLabel ? (watched ? '移出观察池' : '加入观察池') : (watched ? '移出同屏观察' : '加入同屏观察');
    });
  }

  // Local watchlist
  function loadWatchlist() {
    const known = new Set(state.data.indexes.map(function (item) { return item.symbol; }));
    let list = DEFAULT_WATCH.filter(function (symbol) { return known.has(symbol); });
    let ok = true;
    let raw = null;
    try {
      raw = window.localStorage.getItem(WATCH_KEY);
    } catch (error) {
      ok = false;
    }
    if (ok && raw !== null) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          list = parsed.filter(function (symbol, i, all) {
            return typeof symbol === 'string' && known.has(symbol) && all.indexOf(symbol) === i;
          });
        }
      } catch (error) {
        try { window.localStorage.setItem(WATCH_KEY, JSON.stringify(list)); } catch (writeError) { ok = false; }
      }
    }
    state.watch = list;
    state.storageOk = ok;
  }
  function saveWatchlist() {
    try {
      window.localStorage.setItem(WATCH_KEY, JSON.stringify(state.watch));
      state.storageOk = true;
    } catch (error) {
      state.storageOk = false;
    }
  }
  function renderWatchlist() {
    const list = $('watch-list');
    const empty = $('watch-empty');
    const wrap = $('compare-wrap');
    const isEmpty = state.watch.length === 0;
    $('watch-count').textContent = state.watch.length + ' / ' + state.data.indexes.length;
    list.innerHTML = state.watch.map(function (symbol) {
      const index = indexBySymbol(symbol);
      if (!index) return '';
      const tone = toneOf(index.pct);
      return '<div class="watch-item" data-watch-row="' + esc(symbol) + '">' +
        '<button type="button" class="watch-item-main" data-select="' + esc(symbol) + '" data-origin="watch" aria-label="' + esc('查看' + index.name + '日K') + '">' +
        '<span class="watch-color-dot" style="background:' + seriesColor(symbol) + '" aria-hidden="true"></span>' +
        '<span class="watch-item-name">' + esc(index.name) + '</span><span class="watch-item-code">' + esc(index.code) + '</span></button>' +
        '<span class="watch-item-pct ' + tone + '">' + signed(index.pct, 2) + '%</span>' +
        '<button type="button" class="watch-remove" data-watch-remove="' + esc(symbol) + '" aria-label="' + esc('将' + index.name + '移出同屏观察') + '" title="移出观察">×</button>' +
        '</div>';
    }).join('');
    list.hidden = isEmpty;
    empty.hidden = !isEmpty;
    wrap.hidden = isEmpty;
    $('watch-note').textContent = state.storageOk
      ? '观察池仅保存在当前浏览器，不会上传。'
      : '当前浏览器限制了本地存储，本次选择只保留到页面关闭。';
  }
  function toggleWatch(symbol, removeFromList) {
    const index = indexBySymbol(symbol);
    if (!index) return;
    const wasWatched = state.watch.indexOf(symbol) !== -1;
    state.watch = wasWatched
      ? state.watch.filter(function (item) { return item !== symbol; })
      : state.watch.concat([symbol]);
    saveWatchlist();
    syncWatchControls();
    renderWatchlist();
    hoverC = null;
    const compareTip = $('compare-tip');
    if (compareTip) compareTip.hidden = true;
    drawCompare();
    if (removeFromList) {
      const next = $('watch-list').querySelector('.watch-remove');
      (next || $('watch-reset')).focus({ preventScroll: true });
    }
    announce(index.name + (wasWatched ? '已移出' : '已加入') + '同屏观察，当前共' + state.watch.length + '只。');
  }
  function resetWatchlist() {
    const known = new Set(state.data.indexes.map(function (item) { return item.symbol; }));
    state.watch = DEFAULT_WATCH.filter(function (symbol) { return known.has(symbol); });
    saveWatchlist();
    syncWatchControls();
    renderWatchlist();
    hoverC = null;
    const compareTip = $('compare-tip');
    if (compareTip) compareTip.hidden = true;
    drawCompare();
    announce('同屏观察已恢复为默认的3只指数。');
  }

  // Breadth panel
  function updateBreadthUI() {
    const breadth = state.data.breadth;
    $('count-up').textContent = breadth.up.toLocaleString('en-US');
    $('count-down').textContent = breadth.down.toLocaleString('en-US');
    $('count-flat').textContent = breadth.flat.toLocaleString('en-US');
    $('breadth-ratio').textContent = breadth.down > 0 ? (breadth.up / breadth.down).toFixed(2) : '—';
    $('breadth-universe').textContent = '有效报价 ' + breadth.active.toLocaleString('en-US') + ' 只 · 全A ' + breadth.total.toLocaleString('en-US');
    const toneBadge = $('breadth-tone');
    if (breadth.up > breadth.down) {
      toneBadge.textContent = '涨多跌少';
      toneBadge.className = 'mini-badge tone-up';
    } else if (breadth.down > breadth.up) {
      toneBadge.textContent = '跌多涨少';
      toneBadge.className = 'mini-badge tone-down';
    } else {
      toneBadge.textContent = '涨跌均衡';
      toneBadge.className = 'mini-badge';
    }
    $('bar-up').style.width = (breadth.up / breadth.active * 100).toFixed(3) + '%';
    $('bar-flat').style.width = (breadth.flat / breadth.active * 100).toFixed(3) + '%';
    $('bar-down').style.width = (breadth.down / breadth.active * 100).toFixed(3) + '%';
    const largest = breadth.distribution.reduce(function (best, bucket) { return bucket.count > best.count ? bucket : best; }, breadth.distribution[0]);
    let note = '覆盖全A ' + breadth.total + ' 只；剔除停牌或无有效报价 ' + breadth.suspended + ' 只';
    if (breadth.invalid) note += '、异常 ' + breadth.invalid + ' 只';
    note += '。最大区间 ' + largest.label + '（' + largest.count.toLocaleString('en-US') + ' 只）。';
    $('breadth-note').textContent = note;
    $('breadth-canvas').setAttribute('aria-label', '全A涨跌幅分布直方图：上涨' + breadth.up + '只，平盘' + breadth.flat + '只，下跌' + breadth.down + '只，共' + breadth.active + '只有效报价。聚焦后可用左右方向键逐桶查看。');
  }

  // Index ledger table
  function renderTableRows() {
    const tbody = $('index-tbody');
    tbody.innerHTML = state.data.indexes.map(function (index) {
      const tone = toneOf(index.pct);
      const r30 = rangeReturn(state.data.klines[index.symbol], 30);
      const r30Tone = toneOf(r30);
      const watched = state.watch.indexOf(index.symbol) !== -1;
      return '<tr class="index-row' + (index.symbol === state.selected ? ' is-selected' : '') + '" data-symbol="' + esc(index.symbol) + '">' +
        '<td><button type="button" class="index-link" data-select="' + esc(index.symbol) + '" data-origin="table" aria-label="' + esc('选择' + index.name + '查看日K') + '"><strong>' + esc(index.name) + '</strong><small>' + esc(index.symbol.toUpperCase()) + ' · ' + esc(index.market) + '</small></button></td>' +
        '<td class="cell-strong">' + formatPoint(index.price) + '</td>' +
        '<td class="cell-strong ' + tone + '">' + arrowOf(index.change) + ' ' + signed(index.change, 2) + '</td>' +
        '<td class="cell-strong ' + tone + '">' + signed(index.pct, 2) + '%</td>' +
        '<td class="cell-muted">' + formatYiValue(index.amount) + '</td>' +
        '<td class="cell-strong ' + r30Tone + '">' + (r30 == null ? '—' : signed(r30, 2) + '%') + '</td>' +
        '<td><button type="button" class="row-star" data-watch="' + esc(index.symbol) + '" aria-pressed="' + watched + '" aria-label="' + esc(watchControlLabel(index, watched, true)) + '" title="' + (watched ? '移出观察池' : '加入观察池') + '">' + (watched ? '★' : '☆') + '</button></td>' +
        '</tr>';
    }).join('');
  }
  function applyTableState() {
    const tbody = $('index-tbody');
    const indexScroll = $('index-table').closest('.table-scroll');
    const ordered = sortIndexes(state.data.indexes, state.sortKey, state.sortDir, state.data.klines);
    const rows = new Map();
    tbody.querySelectorAll('.index-row').forEach(function (row) { rows.set(row.dataset.symbol, row); });
    ordered.forEach(function (item) {
      const row = rows.get(item.symbol);
      if (row) tbody.appendChild(row);
    });
    const q = state.query.trim().toLowerCase();
    let visible = 0;
    const orderedSymbols = new Set(ordered.map(function (item) { return item.symbol; }));
    rows.forEach(function (row, symbol) {
      const item = indexBySymbol(symbol);
      const matches = !q || (String(item.name) + ' ' + String(item.code) + ' ' + String(item.symbol)).toLowerCase().indexOf(q) !== -1;
      const show = orderedSymbols.has(symbol) && matches;
      row.hidden = !show;
      if (show) visible += 1;
    });
    indexScroll.hidden = visible === 0;
    $('table-empty').hidden = visible !== 0;
    document.querySelectorAll('.sort-btn').forEach(function (button) {
      const th = button.closest('th');
      if (state.sortKey === button.dataset.sort) {
        th.setAttribute('aria-sort', state.sortDir === 'asc' ? 'ascending' : 'descending');
      } else {
        th.removeAttribute('aria-sort');
      }
    });
    const sortText = state.sortKey ? '按' + SORT_LABELS[state.sortKey] + ORDER_TEXT[state.sortKey][state.sortDir] : '默认顺序';
    $('table-status').textContent = '显示 ' + visible + ' / ' + state.data.indexes.length + ' 个指数 · ' + sortText + (q ? ' · 搜索「' + state.query.trim() + '」' : '') + '。';
  }

  // Estimated limit pools
  function renderPool() {
    const rows = (state.data.pools && state.data.pools[state.pool]) || [];
    const meta = POOL_META[state.pool];
    const q = state.poolQuery.trim().toLowerCase();
    const filtered = rows.filter(function (row) {
      return !q || (row.name + ' ' + row.code + ' ' + row.symbol).toLowerCase().indexOf(q) !== -1;
    });
    $('pool-tbody').innerHTML = filtered.map(function (row) {
      const tone = toneOf(row.pct);
      return '<tr>' +
        '<td><div class="pool-name"><strong>' + esc(row.name) + '</strong><small>' + esc(row.symbol.toUpperCase()) + ' · ' + esc(row.code) + '</small></div></td>' +
        '<td class="cell-strong">' + formatStockPrice(row.price) + '</td>' +
        '<td class="cell-strong ' + tone + '">' + arrowOf(row.pct) + ' ' + signed(row.pct, 2) + '%</td>' +
        '<td class="cell-strong">' + formatPoolAmount(row.amount) + '</td>' +
        '<td><span class="board-chip">' + esc(row.boardName) + '</span></td>' +
        '<td><span class="estimate-chip">' + esc(String(row.limitBand)) + '% 阈值</span></td>' +
        '</tr>';
    }).join('');
    $('pool-table').closest('.pool-scroll').hidden = filtered.length === 0;
    $('pool-empty').hidden = filtered.length !== 0;
    document.querySelectorAll('.pool-tab').forEach(function (button) {
      button.setAttribute('aria-pressed', button.dataset.pool === state.pool ? 'true' : 'false');
    });
    $('pool-status').textContent = meta.label + ' · 显示 ' + filtered.length + ' / ' + rows.length + ' 只 · ' + meta.order + '。';
  }

  // Canvas utilities
  function prepareCanvas(canvas) {
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1));
    const pixelWidth = Math.max(1, Math.round(rect.width * dpr));
    const pixelHeight = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    return { ctx: ctx, w: rect.width, h: rect.height };
  }
  function placeTip(tip, wrap, anchorX, topPreference) {
    if (!tip || !wrap) return;
    tip.hidden = false;
    const wrapWidth = wrap.clientWidth;
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    let left = anchorX + 14;
    if (left + width > wrapWidth - 4) left = anchorX - width - 14;
    left = Math.max(4, Math.min(left, wrapWidth - width - 4));
    let top = topPreference == null ? 8 : topPreference;
    if (top + height > wrap.clientHeight - 4) top = Math.max(4, wrap.clientHeight - height - 4);
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
  }
  function roundedBar(ctx, x, y, width, height, radius) {
    const rr = Math.min(radius, width / 2, Math.max(0, height));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + width - rr, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + rr);
    ctx.lineTo(x + width, y + height);
    ctx.lineTo(x, y + height);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  // Daily K-line chart
  function drawKline() {
    const canvas = $('kline-canvas');
    if (!canvas || !state.selected) return;
    const rows = (state.data.klines && state.data.klines[state.selected]) || [];
    if (!rows.length) return;
    const surface = prepareCanvas(canvas);
    if (!surface) return;
    const ctx = surface.ctx;
    const w = surface.w;
    const h = surface.h;
    const n = Math.min(state.range, rows.length);
    const start = rows.length - n;
    const visible = rows.slice(start);
    const compact = w < 370;
    const left = compact ? 4 : 8;
    const right = compact ? 51 : 58;
    const top = 18;
    const bottom = 20;
    const plotW = Math.max(20, w - left - right);
    const plotTop = top;
    const volH = compact ? 46 : 56;
    const gap = compact ? 29 : 25;
    const plotBottom = h - bottom - volH - gap;
    const volTop = plotBottom + gap;
    const volBottom = h - bottom;
    const closesAll = rows.map(function (row) { return row[2]; });
    const ma5All = movingAverage(closesAll, 5);
    const ma20All = movingAverage(closesAll, 20);
    const ma5 = ma5All.slice(start);
    const ma20 = ma20All.slice(start);
    let hi = -Infinity;
    let lo = Infinity;
    visible.forEach(function (row) { hi = Math.max(hi, row[3]); lo = Math.min(lo, row[4]); });
    ma5.concat(ma20).forEach(function (value) {
      if (isNum(value)) { hi = Math.max(hi, value); lo = Math.min(lo, value); }
    });
    const span = hi - lo || Math.max(1, hi * 0.01);
    const pad = span * 0.06;
    hi += pad;
    lo -= pad;
    const yOf = function (price) { return plotTop + ((hi - price) / (hi - lo)) * (plotBottom - plotTop); };
    const slot = plotW / n;
    const xOf = function (i) { return left + (i + 0.5) * slot; };

    ctx.lineWidth = 1;
    ctx.font = '500 ' + (compact ? 8.5 : 9.5) + 'px ' + MONO;
    for (let i = 0; i <= 4; i += 1) {
      const y = Math.round(plotTop + ((plotBottom - plotTop) * i) / 4) + 0.5;
      ctx.strokeStyle = 'rgba(145,170,192,.105)';
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + plotW, y);
      ctx.stroke();
      const price = hi - ((hi - lo) * i) / 4;
      ctx.fillStyle = '#728697';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(price.toFixed(2), left + plotW + 5, y);
    }
    const tickIndexes = Array.from(new Set([0, Math.round((n - 1) * 0.25), Math.round((n - 1) * 0.5), Math.round((n - 1) * 0.75), n - 1]));
    tickIndexes.forEach(function (i) {
      const x = Math.round(xOf(i)) + 0.5;
      ctx.strokeStyle = 'rgba(145,170,192,.055)';
      ctx.beginPath();
      ctx.moveTo(x, plotTop);
      ctx.lineTo(x, volBottom);
      ctx.stroke();
      ctx.fillStyle = '#687c8e';
      ctx.font = '500 ' + (compact ? 8.5 : 9) + 'px ' + MONO;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = i === 0 ? 'left' : i === n - 1 ? 'right' : 'center';
      const textX = i === 0 ? left : i === n - 1 ? left + plotW : xOf(i);
      ctx.fillText(visible[i][0].slice(5), textX, h - 3);
    });

    function drawLine(series, color) {
      ctx.beginPath();
      let started = false;
      series.forEach(function (value, i) {
        if (!isNum(value)) return;
        const x = xOf(i);
        const y = yOf(value);
        if (!started) { ctx.moveTo(x, y); started = true; } else { ctx.lineTo(x, y); }
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.15;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    drawLine(ma5, 'rgba(239,185,92,.82)');
    drawLine(ma20, 'rgba(120,182,255,.76)');

    const maxVol = Math.max.apply(null, visible.map(function (row) { return row[5]; }).concat([1]));
    ctx.fillStyle = '#677b8d';
    ctx.font = '500 8.5px ' + MONO;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('VOL', left + 1, volTop + 1);
    ctx.textAlign = 'left';
    ctx.fillText(formatVolume(maxVol), left + plotW + 5, volTop + 1);
    const bw = Math.max(1.1, Math.min(11, slot * 0.6));
    visible.forEach(function (row, i) {
      const open = row[1];
      const close = row[2];
      const high = row[3];
      const low = row[4];
      const volume = row[5];
      const x = xOf(i);
      const color = close > open ? ROSE : close < open ? TEAL : '#9fb2c4';
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.min(1.25, Math.max(1, slot * 0.25));
      ctx.beginPath();
      ctx.moveTo(x, yOf(high));
      ctx.lineTo(x, yOf(low));
      ctx.stroke();
      const yOpen = yOf(open);
      const yClose = yOf(close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(1, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(x - bw / 2, bodyTop, bw, bodyHeight);
      if (volume > 0) {
        const volumeHeight = Math.max(1, (volume / maxVol) * (volBottom - volTop));
        ctx.fillStyle = close > open ? 'rgba(242,122,138,.46)' : close < open ? 'rgba(99,200,172,.46)' : 'rgba(160,178,194,.38)';
        ctx.fillRect(x - bw / 2, volBottom - volumeHeight, bw, volumeHeight);
      }
    });
    ctx.strokeStyle = 'rgba(145,170,192,.12)';
    ctx.beginPath();
    ctx.moveTo(left, volBottom + 0.5);
    ctx.lineTo(left + plotW, volBottom + 0.5);
    ctx.stroke();
    if (hoverK != null && hoverK >= 0 && hoverK < n) {
      const x = xOf(hoverK);
      ctx.save();
      ctx.strokeStyle = 'rgba(239,185,92,.58)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, plotTop);
      ctx.lineTo(x, volBottom);
      ctx.stroke();
      ctx.restore();
    }
    charts.kline = { left: left, slot: slot, n: n, rows: rows, start: start, top: plotTop, bottom: volBottom, plotW: plotW };
  }
  function showKlineTip(index) {
    const layout = charts.kline;
    if (!layout) return;
    const i = Math.max(0, Math.min(layout.n - 1, index));
    const row = layout.rows[layout.start + i];
    const absoluteIndex = layout.start + i;
    const hasPrevious = absoluteIndex > 0;
    const previous = hasPrevious ? layout.rows[absoluteIndex - 1][2] : null;
    const change = hasPrevious && isNum(previous) ? row[2] - previous : null;
    const pct = hasPrevious && previous ? (change / previous) * 100 : null;
    const tone = change == null ? 'is-flat' : toneOf(change);
    const closes = layout.rows.map(function (item) { return item[2]; });
    const ma5 = movingAverage(closes, 5)[absoluteIndex];
    const ma20 = movingAverage(closes, 20)[absoluteIndex];
    const tip = $('kline-tip');
    tip.innerHTML = '<div class="tip-date"><span>' + esc(row[0]) + '</span><span>' + (i + 1) + ' / ' + layout.n + '</span></div>' +
      '<div class="tip-grid">' +
      '<span>开盘</span><b>' + formatPoint(row[1]) + '</b>' +
      '<span>最高</span><b>' + formatPoint(row[3]) + '</b>' +
      '<span>最低</span><b>' + formatPoint(row[4]) + '</b>' +
      '<span>收盘</span><b class="' + tone + '">' + formatPoint(row[2]) + '</b>' +
      '<span>较昨收</span><b class="' + tone + '">' + (change == null ? '—' : signed(change, 2) + ' / ' + signed(pct, 2) + '%') + '</b>' +
      '<span>成交量</span><b>' + formatVolume(row[5]) + '</b>' +
      '<span>MA5</span><b>' + (ma5 == null ? '—' : formatPoint(ma5)) + '</b>' +
      '<span>MA20</span><b>' + (ma20 == null ? '—' : formatPoint(ma20)) + '</b>' +
      '</div>';
    const wrap = $('kline-wrap');
    placeTip(tip, wrap, layout.left + (i + 0.5) * layout.slot, 8);
  }
  function clearKlineHover() {
    const tip = $('kline-tip');
    if (tip) tip.hidden = true;
    if (hoverK !== null) { hoverK = null; drawKline(); }
  }

  // Breadth histogram
  function drawBreadth() {
    const canvas = $('breadth-canvas');
    if (!canvas || !state.data || !state.data.breadth) return;
    const surface = prepareCanvas(canvas);
    if (!surface) return;
    const ctx = surface.ctx;
    const w = surface.w;
    const h = surface.h;
    const distribution = state.data.breadth.distribution;
    const n = distribution.length;
    const compact = w < 360;
    const left = 6;
    const right = 6;
    const top = 24;
    const bottom = 22;
    const plotW = Math.max(20, w - left - right);
    const plotH = Math.max(20, h - top - bottom);
    const baseY = top + plotH;
    const max = Math.max.apply(null, distribution.map(function (bucket) { return bucket.count; }).concat([1]));
    for (let g = 0; g <= 2; g += 1) {
      const y = Math.round(baseY - (plotH * g) / 2) + 0.5;
      ctx.strokeStyle = g === 0 ? 'rgba(145,170,192,.17)' : 'rgba(145,170,192,.07)';
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + plotW, y);
      ctx.stroke();
    }
    const slot = plotW / n;
    const barWidth = Math.min(22, Math.max(5, slot * 0.58));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    distribution.forEach(function (bucket, i) {
      const cx = left + (i + 0.5) * slot;
      const barHeight = max > 0 ? (bucket.count / max) * plotH : 0;
      const y = baseY - barHeight;
      const color = bucket.side === 'up' ? ROSE : bucket.side === 'down' ? TEAL : NEUTRAL;
      if (barHeight > 0) {
        ctx.fillStyle = hexToRgba(color, hoverB === i ? 0.97 : bucket.side === 'flat' ? 0.64 : 0.72);
        roundedBar(ctx, cx - barWidth / 2, y, barWidth, barHeight, Math.min(3, barWidth / 2));
        ctx.fill();
      }
      ctx.fillStyle = hoverB === i ? '#f6f8fa' : '#8498aa';
      ctx.font = '500 ' + (compact ? 8 : 8.5) + 'px ' + MONO;
      ctx.fillText(String(bucket.count), cx, Math.max(11, y - 5));
    });
    const labelFor = ['≤-9', '-9~-5', '-5~-3', '-3~-1', '-1~0', '平盘', '0~1', '1~3', '3~5', '5~9', '≥9'];
    const skipped = compact ? new Set([1, 3, 7, 9]) : new Set();
    distribution.forEach(function (bucket, i) {
      if (skipped.has(i)) return;
      ctx.fillStyle = hoverB === i ? GOLD : '#687d90';
      ctx.font = '500 ' + (compact ? 8 : 8.5) + 'px ' + SANS;
      ctx.fillText(labelFor[i] || '', left + (i + 0.5) * slot, h - 5);
    });
    charts.breadth = { left: left, slot: slot, n: n, top: top, baseY: baseY };
  }
  function showBreadthTip(index) {
    const layout = charts.breadth;
    if (!layout) return;
    const i = Math.max(0, Math.min(layout.n - 1, index));
    const bucket = state.data.breadth.distribution[i];
    const active = state.data.breadth.active;
    const share = active > 0 ? (bucket.count / active) * 100 : 0;
    const tip = $('breadth-tip');
    tip.innerHTML = '<div class="tip-date"><span>涨跌幅分布</span><span>' + (i + 1) + ' / ' + layout.n + '</span></div>' +
      '<div class="tip-title">' + esc(bucket.label) + '</div>' +
      '<div class="tip-row"><span>证券数</span><b>' + bucket.count.toLocaleString('en-US') + ' 只</b></div>' +
      '<div class="tip-row"><span>占有效报价</span><b>' + share.toFixed(2) + '%</b></div>' +
      '<div class="tip-note">' + (bucket.side === 'up' ? '上涨区间' : bucket.side === 'down' ? '下跌区间' : '平盘区间') + ' · 以当日涨跌幅分桶</div>';
    const wrap = $('breadth-wrap');
    placeTip(tip, wrap, layout.left + (i + 0.5) * layout.slot, 4);
  }
  function clearBreadthHover() {
    const tip = $('breadth-tip');
    if (tip) tip.hidden = true;
    if (hoverB !== null) { hoverB = null; drawBreadth(); }
  }

  // Watchlist normalized comparison
  function drawCompare() {
    const canvas = $('compare-canvas');
    if (!canvas || !state.data) return;
    if (!state.watch.length) { charts.compare = null; return; }
    const surface = prepareCanvas(canvas);
    if (!surface) return;
    const ctx = surface.ctx;
    const w = surface.w;
    const h = surface.h;
    const lines = state.watch.map(function (symbol) {
      const index = indexBySymbol(symbol);
      const rows = (state.data.klines && state.data.klines[symbol]) || [];
      return { symbol: symbol, name: index ? index.name : symbol, color: seriesColor(symbol), series: normalizeSeries(rows, 30) };
    }).filter(function (line) { return line.series.length > 1; });
    if (!lines.length) { charts.compare = null; return; }
    const n = lines[0].series.length;
    const compact = w < 360;
    const left = 5;
    const right = compact ? 40 : 46;
    const top = 11;
    const bottom = 19;
    const plotW = Math.max(20, w - left - right);
    const plotH = Math.max(20, h - top - bottom);
    let min = 0;
    let max = 0;
    lines.forEach(function (line) {
      line.series.forEach(function (point) { min = Math.min(min, point.value); max = Math.max(max, point.value); });
    });
    if (min === max) { min -= 0.5; max += 0.5; }
    const pad = Math.max(0.12, (max - min) * 0.08);
    min -= pad;
    max += pad;
    const yOf = function (value) { return top + ((max - value) / (max - min)) * plotH; };
    const xOf = function (i) { return left + (n <= 1 ? 0 : (i / (n - 1)) * plotW); };
    [max, 0, min].forEach(function (value) {
      const y = Math.round(yOf(value)) + 0.5;
      ctx.strokeStyle = value === 0 ? 'rgba(145,170,192,.19)' : 'rgba(145,170,192,.075)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + plotW, y);
      ctx.stroke();
      ctx.fillStyle = value === 0 ? '#8ea3b5' : '#687c8e';
      ctx.font = '500 ' + (compact ? 8 : 8.5) + 'px ' + MONO;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(signed(value, 1) + '%', left + plotW + 4, y);
    });
    const ticks = Array.from(new Set([0, Math.round((n - 1) / 2), n - 1]));
    ticks.forEach(function (i) {
      ctx.fillStyle = '#687c8e';
      ctx.font = '500 ' + (compact ? 8 : 8.5) + 'px ' + MONO;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = i === 0 ? 'left' : i === n - 1 ? 'right' : 'center';
      const textX = i === 0 ? left : i === n - 1 ? left + plotW : xOf(i);
      ctx.fillText(lines[0].series[i].date.slice(5), textX, h - 3);
    });
    lines.forEach(function (line) {
      ctx.beginPath();
      line.series.forEach(function (point, i) {
        const x = xOf(i);
        const y = yOf(point.value);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = line.color;
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      const last = line.series[n - 1];
      ctx.beginPath();
      ctx.arc(xOf(n - 1), yOf(last.value), 2.2, 0, Math.PI * 2);
      ctx.fillStyle = line.color;
      ctx.fill();
    });
    if (hoverC != null && hoverC >= 0 && hoverC < n) {
      const x = xOf(hoverC);
      ctx.save();
      ctx.strokeStyle = 'rgba(239,185,92,.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + plotH);
      ctx.stroke();
      ctx.restore();
    }
    charts.compare = { left: left, plotW: plotW, n: n, lines: lines };
    canvas.setAttribute('aria-label', '同屏观察近30日归一化走势：' + lines.map(function (line) {
      return line.name + ' ' + signed(line.series[n - 1].value, 2) + '%';
    }).join('，') + '。聚焦后可用左右方向键逐日查看。');
  }
  function showCompareTip(index) {
    const layout = charts.compare;
    if (!layout) return;
    const i = Math.max(0, Math.min(layout.n - 1, index));
    const date = layout.lines[0].series[i].date;
    const tip = $('compare-tip');
    tip.innerHTML = '<div class="tip-date"><span>' + esc(date) + '</span><span>' + (i + 1) + ' / ' + layout.n + '</span></div>' +
      layout.lines.map(function (line) {
        const value = line.series[i].value;
        return '<div class="tip-row"><span><i style="background:' + line.color + '"></i>' + esc(line.name) + '</span><b class="' + toneOf(value) + '">' + signed(value, 2) + '%</b></div>';
      }).join('') +
      '<div class="tip-note">区间累计涨跌，起点归一化为 0%</div>';
    const wrap = $('compare-wrap');
    const anchor = layout.left + (layout.n <= 1 ? 0 : (i / (layout.n - 1)) * layout.plotW);
    placeTip(tip, wrap, anchor, 4);
  }
  function clearCompareHover() {
    const tip = $('compare-tip');
    if (tip) tip.hidden = true;
    if (hoverC !== null) { hoverC = null; drawCompare(); }
  }

  // Selection and range controls
  function updateRangeStats() {
    const rows = (state.data.klines && state.data.klines[state.selected]) || [];
    const index = indexBySymbol(state.selected);
    const n = Math.min(state.range, rows.length);
    if (!index || !n) return;
    const start = rows.length - n;
    const visible = rows.slice(start);
    const last = visible[n - 1][2];
    const base = start > 0 ? rows[start - 1][2] : visible[0][1];
    const ret = base > 0 ? (last / base - 1) * 100 : null;
    let hi = -Infinity;
    let lo = Infinity;
    visible.forEach(function (row) { hi = Math.max(hi, row[3]); lo = Math.min(lo, row[4]); });
    const tone = toneOf(ret);
    $('chart-range-stats').innerHTML = '区间 <span class="' + tone + '">' + (ret == null ? '—' : signed(ret, 2) + '%') + '</span> · 最高 ' + formatPoint(hi) + ' · 最低 ' + formatPoint(lo);
    $('kline-canvas').setAttribute('aria-label', index.name + '最近' + n + '个交易日日K，区间涨跌' + (ret == null ? '未知' : signed(ret, 2) + '%') + '，最高' + formatPoint(hi) + '，最低' + formatPoint(lo) + '，最新收盘' + formatPoint(last) + '。聚焦后可用左右方向键逐日查看。');
  }
  function updateChartMeta() {
    if (!state.selected) return;
    const index = indexBySymbol(state.selected);
    if (!index) return;
    $('chart-index-name').textContent = index.name;
    $('chart-index-code').textContent = index.code + ' · ' + index.market;
    $('chart-dot').style.background = seriesColor(state.selected);
    $('chart-point').textContent = formatPoint(index.price);
    const change = $('chart-change');
    change.className = 'chart-change ' + toneOf(index.change);
    change.textContent = arrowOf(index.change) + ' ' + signed(index.change, 2) + ' (' + signed(index.pct, 2) + '%)';
    $('chart-amount').textContent = formatAmountYi(index.amount);
    updateRangeStats();
  }
  function selectIndex(symbol, origin) {
    const index = indexBySymbol(symbol);
    if (!index) return;
    state.selected = symbol;
    hoverK = null;
    const tip = $('kline-tip');
    if (tip) tip.hidden = true;
    syncSelection();
    updateChartMeta();
    drawKline();
    if (origin === 'table' || origin === 'watch') {
      const target = $('kline-wrap');
      if (target && target.scrollIntoView) target.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
    }
    announce('已选择' + index.name + '，正在显示近' + state.range + '个交易日日K。');
  }
  function setRange(nextRange) {
    if (![30, 60, 120].includes(nextRange)) return;
    state.range = nextRange;
    hoverK = null;
    const tip = $('kline-tip');
    if (tip) tip.hidden = true;
    document.querySelectorAll('.range-btn').forEach(function (button) {
      button.setAttribute('aria-pressed', Number(button.dataset.range) === nextRange ? 'true' : 'false');
    });
    updateRangeStats();
    drawKline();
    announce('日K已切换为近' + nextRange + '个交易日。');
  }

  // Events
  function handleDocumentClick(event) {
    if (!(event.target instanceof Element)) return;
    const watchButton = event.target.closest('[data-watch]');
    if (watchButton) {
      event.preventDefault();
      toggleWatch(watchButton.getAttribute('data-watch'), false);
      return;
    }
    const removeButton = event.target.closest('[data-watch-remove]');
    if (removeButton) {
      event.preventDefault();
      toggleWatch(removeButton.getAttribute('data-watch-remove'), true);
      return;
    }
    const selectButton = event.target.closest('[data-select]');
    if (selectButton) {
      event.preventDefault();
      const origin = selectButton.dataset.origin || (selectButton.classList.contains('index-select') ? 'card' : 'other');
      selectIndex(selectButton.dataset.select, origin);
    }
  }
  function bindStaticEvents() {
    document.addEventListener('click', handleDocumentClick);
    document.querySelectorAll('.range-btn').forEach(function (button) {
      button.addEventListener('click', function () { setRange(Number(button.dataset.range)); });
    });
    $('watch-reset').addEventListener('click', resetWatchlist);
    const indexSearch = $('index-search');
    const clearSearch = $('clear-search');
    indexSearch.addEventListener('input', function () {
      state.query = indexSearch.value;
      clearSearch.hidden = state.query.length === 0;
      applyTableState();
    });
    clearSearch.addEventListener('click', function () {
      state.query = '';
      indexSearch.value = '';
      clearSearch.hidden = true;
      applyTableState();
      indexSearch.focus();
    });
    document.querySelectorAll('.sort-btn').forEach(function (button) {
      button.addEventListener('click', function () {
        const key = button.dataset.sort;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sortKey = key;
          state.sortDir = 'asc';
        }
        applyTableState();
      });
    });
    const poolSearch = $('pool-search');
    poolSearch.addEventListener('input', function () {
      state.poolQuery = poolSearch.value;
      renderPool();
    });
    document.querySelectorAll('.pool-tab').forEach(function (button) {
      button.addEventListener('click', function () {
        if (POOL_META[button.dataset.pool]) {
          state.pool = button.dataset.pool;
          renderPool();
        }
      });
    });
  }
  function bindChartEvents() {
    const kline = $('kline-canvas');
    kline.addEventListener('pointerdown', function () { kline.focus({ preventScroll: true }); });
    kline.addEventListener('pointermove', function (event) {
      const layout = charts.kline;
      if (!layout) return;
      const rect = kline.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const index = Math.floor((x - layout.left) / layout.slot);
      if (index < 0 || index >= layout.n) { clearKlineHover(); return; }
      if (hoverK !== index) { hoverK = index; drawKline(); }
      showKlineTip(index);
    });
    kline.addEventListener('pointerleave', clearKlineHover);
    kline.addEventListener('pointercancel', clearKlineHover);
    kline.addEventListener('blur', clearKlineHover);
    kline.addEventListener('keydown', function (event) {
      const layout = charts.kline;
      if (!layout) return;
      let next = hoverK;
      if (event.key === 'ArrowLeft') next = next == null ? layout.n - 1 : Math.max(0, next - 1);
      else if (event.key === 'ArrowRight') next = next == null ? 0 : Math.min(layout.n - 1, next + 1);
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = layout.n - 1;
      else if (event.key === 'Escape') { clearKlineHover(); return; }
      else return;
      event.preventDefault();
      hoverK = next;
      drawKline();
      showKlineTip(next);
    });

    const breadth = $('breadth-canvas');
    breadth.addEventListener('pointerdown', function () { breadth.focus({ preventScroll: true }); });
    breadth.addEventListener('pointermove', function (event) {
      const layout = charts.breadth;
      if (!layout) return;
      const rect = breadth.getBoundingClientRect();
      const index = Math.floor((event.clientX - rect.left - layout.left) / layout.slot);
      if (index < 0 || index >= layout.n) { clearBreadthHover(); return; }
      if (hoverB !== index) { hoverB = index; drawBreadth(); }
      showBreadthTip(index);
    });
    breadth.addEventListener('pointerleave', clearBreadthHover);
    breadth.addEventListener('pointercancel', clearBreadthHover);
    breadth.addEventListener('blur', clearBreadthHover);
    breadth.addEventListener('keydown', function (event) {
      const layout = charts.breadth;
      if (!layout) return;
      let next = hoverB;
      if (event.key === 'ArrowLeft') next = next == null ? layout.n - 1 : Math.max(0, next - 1);
      else if (event.key === 'ArrowRight') next = next == null ? 0 : Math.min(layout.n - 1, next + 1);
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = layout.n - 1;
      else if (event.key === 'Escape') { clearBreadthHover(); return; }
      else return;
      event.preventDefault();
      hoverB = next;
      drawBreadth();
      showBreadthTip(next);
    });

    const compare = $('compare-canvas');
    compare.addEventListener('pointerdown', function () { compare.focus({ preventScroll: true }); });
    compare.addEventListener('pointermove', function (event) {
      const layout = charts.compare;
      if (!layout) return;
      const rect = compare.getBoundingClientRect();
      const x = event.clientX - rect.left;
      if (x < layout.left - 6 || x > layout.left + layout.plotW + 6) { clearCompareHover(); return; }
      let index = layout.n <= 1 ? 0 : Math.round(((x - layout.left) / layout.plotW) * (layout.n - 1));
      index = Math.max(0, Math.min(layout.n - 1, index));
      if (hoverC !== index) { hoverC = index; drawCompare(); }
      showCompareTip(index);
    });
    compare.addEventListener('pointerleave', clearCompareHover);
    compare.addEventListener('pointercancel', clearCompareHover);
    compare.addEventListener('blur', clearCompareHover);
    compare.addEventListener('keydown', function (event) {
      const layout = charts.compare;
      if (!layout) return;
      let next = hoverC;
      if (event.key === 'ArrowLeft') next = next == null ? layout.n - 1 : Math.max(0, next - 1);
      else if (event.key === 'ArrowRight') next = next == null ? 0 : Math.min(layout.n - 1, next + 1);
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = layout.n - 1;
      else if (event.key === 'Escape') { clearCompareHover(); return; }
      else return;
      event.preventDefault();
      hoverC = next;
      drawCompare();
      showCompareTip(next);
    });
  }
  function scheduleRedraw() {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(function () {
      drawKline();
      drawBreadth();
      drawCompare();
    });
  }
  function watchResize() {
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(scheduleRedraw);
      [$('kline-canvas'), $('breadth-canvas'), $('compare-canvas')].forEach(function (canvas) {
        if (canvas) observer.observe(canvas);
      });
    } else {
      window.addEventListener('resize', scheduleRedraw, { passive: true });
    }
  }
  function showFatal(message) {
    const main = $('market-main');
    if (main) {
      const box = document.createElement('section');
      box.className = 'panel';
      box.style.margin = '16px 0';
      box.setAttribute('role', 'alert');
      const heading = document.createElement('h2');
      heading.textContent = '市场快照未能载入';
      const detail = document.createElement('p');
      detail.style.color = 'var(--muted)';
      detail.textContent = message + ' 请重新生成 market-data.js 后刷新页面。';
      box.appendChild(heading);
      box.appendChild(detail);
      main.prepend(box);
    }
    const note = $('session-note');
    if (note) note.textContent = '本地行情快照不可用。';
  }
  function validSnapshot(data) {
    return !!(data && data.schema === 'solar-market-snapshot/1' && Array.isArray(data.indexes) && data.indexes.length &&
      data.klines && data.breadth && Array.isArray(data.breadth.distribution) && data.breadth.distribution.length && data.pools);
  }
  function paintAll() {
    renderSnapshotMeta();
    renderCards();
    renderTableRows();
    updateBreadthUI();
    syncWatchControls();
    renderWatchlist();
    $('pool-up-count').textContent = String(state.data.breadth.limitUpCount);
    $('pool-down-count').textContent = String(state.data.breadth.limitDownCount);
    renderPool();
    applyTableState();
    updateChartMeta();
    drawKline();
    drawBreadth();
    drawCompare();
  }
  function applySnapshot(next) {
    if (!validSnapshot(next)) throw new Error('联网行情快照结构无效');
    state.data = next;
    if (!state.selected || !next.indexes.some(function (item) { return item.symbol === state.selected; })) {
      state.selected = next.indexes[0].symbol;
    }
    loadWatchlist();
    paintAll();
    requestAnimationFrame(function () {
      drawKline();
      drawBreadth();
      drawCompare();
    });
    return true;
  }
  function init() {
    if (!validSnapshot(DATA)) {
      showFatal('页面没有读取到有效的本地行情快照。');
      return;
    }
    state.data = DATA;
    state.selected = DATA.indexes[0].symbol;
    loadWatchlist();
    bindStaticEvents();
    bindChartEvents();
    paintAll();
    watchResize();
    requestAnimationFrame(function () {
      drawKline();
      drawBreadth();
      drawCompare();
    });
  }

  window.SOLAR_MARKET_UI = Object.freeze({ applySnapshot: applySnapshot, getSnapshot: function () { return state.data; } });
  try {
    init();
  } catch (error) {
    showFatal('初始化时出现异常：' + (error && error.message ? error.message : '未知错误') + '。');
  }
})();
