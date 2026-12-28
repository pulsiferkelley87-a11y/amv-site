/* 小太阳研究台 · 浏览器直连公开行情
 *
 * market.html: 腾讯公开行情 → 指数、120日前复权日K、全A广度与估算观察池。
 * cashflow.html: 东方财富公开板块资金截面 → 行业与概念列表。
 *
 * 只获取公开只读数据，不带账号 Cookie；先保留本地快照可用，全部请求成功并
 * 通过完整性检查后才原子替换。失败不覆盖上一份可用数据。
 */
(function () {
  'use strict';

  var PAGE = /cashflow\.html$/i.test(location.pathname) ? 'cashflow' : /market\.html$/i.test(location.pathname) ? 'market' : null;
  if (!PAGE) return;

  var QUOTE = 'https://qt.gtimg.cn/q=';
  var KLINE = 'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get';
  var EAST_HOSTS = ['https://push2test.eastmoney.com', 'https://push2.eastmoney.com'];
  var EAST_PATH = '/api/qt/clist/get';
  var runtime = {
    page: PAGE,
    status: 'idle',
    attempts: 0,
    lastSuccessAt: null,
    lastSnapshotAt: null,
    lastAsOf: null,
    lastError: null,
    lastDurationMs: null,
    nextRefreshAt: null,
    inflight: null
  };
  window.__SOLAR_LIVE__ = runtime;

  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function errText(error) {
    if (!error) return '未知错误';
    if (error.name === 'AbortError') return '请求超时';
    return String(error.message || error).slice(0, 180);
  }
  function finite(value) {
    var n = typeof value === 'number' ? value : (typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN);
    return Number.isFinite(n) ? n : null;
  }
  function cleanName(value) {
    return String(value == null ? '' : value).replace(/[\s\u3000]+/g, ' ').trim();
  }
  function beijingStamp(date) {
    var d = new Date(date.getTime() + 8 * 3600000);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) +
      'T' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) + '+08:00';
  }
  function beijingDateTime(epochSeconds) {
    if (!Number.isFinite(epochSeconds)) return '—';
    var d = new Date((epochSeconds + 8 * 3600) * 1000);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) +
      ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds());
  }
  function inTradingWindow(now) {
    var d = new Date(now.getTime() + 8 * 3600000);
    var day = d.getUTCDay();
    var minute = d.getUTCHours() * 60 + d.getUTCMinutes();
    return day >= 1 && day <= 5 && minute >= 550 && minute <= 905;
  }

  async function fetchWithRetry(url, kind, retries) {
    var lastError = null;
    var tries = retries == null ? 1 : retries;
    for (var attempt = 0; attempt <= tries; attempt += 1) {
      var controller = new AbortController();
      var timer = setTimeout(function () { controller.abort(); }, 25000);
      try {
        var response = await fetch(url, {
          method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store',
          redirect: 'follow', signal: controller.signal
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        if (kind === 'gbk') return new TextDecoder('gb18030').decode(await response.arrayBuffer());
        var text = await response.text();
        return kind === 'json' ? JSON.parse(text) : text;
      } catch (error) {
        lastError = error;
        if (attempt < tries) await sleep(650 * (attempt + 1));
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error(errText(lastError));
  }

  async function mapLimit(items, limit, worker) {
    var out = new Array(items.length);
    var cursor = 0;
    async function runner() {
      while (true) {
        var index = cursor;
        cursor += 1;
        if (index >= items.length) return;
        out[index] = await worker(items[index], index);
      }
    }
    var workers = [];
    for (var i = 0; i < Math.min(limit, items.length); i += 1) workers.push(runner());
    await Promise.all(workers);
    return out;
  }

  function emit(status) {
    try {
      window.dispatchEvent(new CustomEvent('solar:live-status', {
        detail: { page: PAGE, status: status, lastSuccessAt: runtime.lastSuccessAt, lastAsOf: runtime.lastAsOf, lastError: runtime.lastError }
      }));
    } catch (_) { /* CustomEvent is optional for rendering. */ }
  }

  function marketPaint(status) {
    var badge = document.querySelector('#snapshot-badge span');
    var label = document.getElementById('session-label');
    var note = document.getElementById('session-note');
    var local = document.querySelector('.snapshot-local');
    if (status === 'loading') {
      if (badge) badge.textContent = '联网更新中';
      if (label) label.textContent = '直连公开行情';
      if (note) note.textContent = '正在直接获取腾讯公开行情；等待期间先展示上一份可用快照。';
      if (local) local.textContent = 'BROWSER LIVE · CONNECTING';
    } else if (status === 'connected') {
      if (badge) badge.textContent = '联网已连接';
      if (local) local.textContent = 'BROWSER LIVE · PUBLIC DATA';
    } else if (status === 'degraded' || status === 'fallback') {
      if (badge) badge.textContent = status === 'degraded' ? '缓存 · 重试中' : '离线兜底';
      if (label) label.textContent = status === 'degraded' ? '保留联网结果' : '保留本地快照';
      if (note) note.textContent = '浏览器直连刷新暂未成功：' + runtime.lastError + '。当前继续显示上一份可用数据，稍后自动重试。';
      if (local) local.textContent = 'FALLBACK · LAST KNOWN SNAPSHOT';
    }
  }

  function cashflowPaint(status) {
    var source = document.getElementById('source-label');
    var asof = document.getElementById('asof-label');
    var transport = document.getElementById('cashflow-transport-badge');
    if (status === 'loading') {
      if (source) source.textContent = '正在直连东方财富公开行情…';
      if (asof) asof.textContent = '等待新截面 · 暂留可用快照';
      if (transport) transport.lastChild.textContent = '公开行情 · 正在直连';
    } else if (status === 'connected') {
      if (transport) transport.lastChild.textContent = '浏览器直连 · 公开行情';
    } else if (status === 'degraded' || status === 'fallback') {
      if (source) source.textContent = (status === 'degraded' ? '直连刷新暂失败 · 保留最近直连结果' : '直连暂不可用 · 保留本地快照');
      if (asof && runtime.lastAsOf) asof.textContent = '截面 ' + runtime.lastAsOf;
      if (transport) transport.lastChild.textContent = status === 'degraded' ? '缓存结果 · 自动重试' : '本地兜底 · 公开快照';
    }
  }
  function paintStatus(status) {
    if (PAGE === 'market') marketPaint(status); else cashflowPaint(status);
  }

  /* ------------------------------ Market ------------------------------ */
  var DISTRIBUTION_TEMPLATE = [
    ['le_m9', '≤ -9%', 'down'], ['m9_m5', '-9% ~ -5%', 'down'], ['m5_m3', '-5% ~ -3%', 'down'],
    ['m3_m1', '-3% ~ -1%', 'down'], ['m1_0', '-1% ~ 0%', 'down'], ['flat', '平盘', 'flat'],
    ['0_1', '0% ~ 1%', 'up'], ['1_3', '1% ~ 3%', 'up'], ['3_5', '3% ~ 5%', 'up'],
    ['5_9', '5% ~ 9%', 'up'], ['ge_9', '≥ 9%', 'up']
  ];
  function distributionIndex(pct) {
    if (pct <= -9) return 0;
    if (pct <= -5) return 1;
    if (pct <= -3) return 2;
    if (pct <= -1) return 3;
    if (pct < 0) return 4;
    if (pct === 0) return 5;
    if (pct < 1) return 6;
    if (pct < 3) return 7;
    if (pct < 5) return 8;
    if (pct < 9) return 9;
    return 10;
  }
  function boardDetails(symbol, name) {
    if (symbol.indexOf('bj') === 0) return { board: 'bse', boardName: '北交所', limitBand: 30 };
    if (/^sh68[89]/.test(symbol)) return { board: 'star', boardName: '科创板', limitBand: 20 };
    if (/^sz30[01]/.test(symbol)) return { board: 'chinext', boardName: '创业板', limitBand: 20 };
    var st = name.toUpperCase().indexOf('ST') !== -1;
    return { board: 'main', boardName: symbol.indexOf('sh') === 0 ? '沪市主板' : '深市主板', limitBand: st ? 5 : 10 };
  }
  function parseCompactQuotes(text, quotedRows) {
    var pattern = /v_s_([a-z]{2}\d{6})="([^"]*)"/g;
    var match;
    while ((match = pattern.exec(text)) !== null) {
      var f = match[2].split('~');
      var symbol = match[1];
      quotedRows.set(symbol, {
        name: cleanName(f[1]), code: cleanName(f[2]), price: finite(f[3]), change: finite(f[4]),
        pct: finite(f[5]), volume: finite(f[6]), amountWan: finite(f[7])
      });
    }
  }
  function quoteUrl(symbols, compact) {
    return QUOTE + symbols.map(function (symbol) { return (compact ? 's_' : '') + symbol; }).join(',');
  }
  async function fetchIndexQuotes(base) {
    var symbols = base.indexes.map(function (item) { return item.symbol; });
    var rows = new Map();
    parseCompactQuotes(await fetchWithRetry(quoteUrl(symbols, true), 'gbk', 2), rows);
    return base.indexes.map(function (template) {
      var q = rows.get(template.symbol);
      if (!q || !q.name || !(q.price > 0) || q.change == null || q.pct == null || q.amountWan == null) {
        throw new Error('指数报价字段不完整：' + template.symbol);
      }
      var prev = q.price - q.change;
      if (!(prev > 0) || Math.abs((q.price - prev) / prev * 100 - q.pct) > 0.35) throw new Error('指数报价校验失败：' + template.symbol);
      return Object.assign({}, template, {
        name: q.name || template.name, sourceName: q.name || template.sourceName,
        price: Math.round(q.price * 100) / 100, change: Math.round(q.change * 1000) / 1000,
        pct: Math.round(q.pct * 1000) / 1000, volume: q.volume == null ? 0 : q.volume,
        amount: Math.round(q.amountWan * 10000), prevClose: Math.round(prev * 1000) / 1000
      });
    });
  }
  async function fetchIndexKlines(base) {
    var symbols = base.indexes.map(function (item) { return item.symbol; });
    var payloads = await mapLimit(symbols, 6, async function (symbol) {
      var url = KLINE + '?param=' + encodeURIComponent(symbol + ',day,,,120,qfq');
      var payload = await fetchWithRetry(url, 'json', 2);
      var node = payload && payload.data && payload.data[symbol];
      var raw = node && ((Array.isArray(node.qfqday) && node.qfqday.length) ? node.qfqday : node.day);
      if (!Array.isArray(raw) || raw.length !== 120) throw new Error(symbol + ' 的日K条数不是120');
      var rows = raw.map(function (row) {
        var values = [String(row[0]), finite(row[1]), finite(row[2]), finite(row[3]), finite(row[4]), finite(row[5])];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(values[0]) || values.slice(1).some(function (v) { return v == null || v < 0; })) throw new Error(symbol + ' 日K含异常值');
        return values;
      });
      for (var i = 1; i < rows.length; i += 1) if (rows[i][0] <= rows[i - 1][0]) throw new Error(symbol + ' 日K未严格升序');
      return { symbol: symbol, rows: rows, last: rows[rows.length - 1][0] };
    });
    var klines = {};
    var dates = new Set(payloads.map(function (item) { return item.last; }));
    if (dates.size !== 1) throw new Error('六大指数日K截止日期不一致');
    payloads.forEach(function (item) { klines[item.symbol] = item.rows; });
    return { klines: klines, tradeDate: payloads[0].last };
  }
  async function fetchMarketBreadth() {
    var universe = window.__SOLAR_STOCK_UNIVERSE__;
    if (!universe || universe.schema !== 1 || !Array.isArray(universe.stocks) || universe.stocks.length < 4000 || universe.total !== universe.stocks.length) {
      throw new Error('全A代码目录尚未就绪或校验失败');
    }
    var symbols = universe.stocks.map(function (row) {
      var parts = String(row[0]).split('.');
      if (parts.length !== 2 || !/^\d{6}$/.test(parts[0]) || !/^(SH|SZ|BJ)$/.test(parts[1])) throw new Error('全A目录含异常代码');
      return parts[1].toLowerCase() + parts[0];
    });
    var batches = [];
    for (var i = 0; i < symbols.length; i += 250) batches.push(symbols.slice(i, i + 250));
    var texts = await mapLimit(batches, 6, function (batch) { return fetchWithRetry(quoteUrl(batch, true), 'gbk', 2); });
    var rows = new Map();
    texts.forEach(function (text) { parseCompactQuotes(text, rows); });
    if (rows.size !== symbols.length) throw new Error('全A报价不完整：' + rows.size + ' / ' + symbols.length);

    var up = 0, down = 0, flat = 0, suspended = 0, invalid = 0;
    var distribution = DISTRIBUTION_TEMPLATE.map(function (b) { return { key: b[0], label: b[1], count: 0, side: b[2] }; });
    var limitUp = [], limitDown = [], activeRows = [];
    symbols.forEach(function (symbol) {
      var q = rows.get(symbol);
      if (!q || !q.name || !/^\d{6}$/.test(q.code) || q.code !== symbol.slice(2)) { invalid += 1; return; }
      if (!(q.price > 0) || q.change == null || q.pct == null) { suspended += 1; return; }
      var prev = q.price - q.change;
      if (!(prev > 0) || Math.abs((q.price - prev) / prev * 100 - q.pct) > 0.35) { invalid += 1; return; }
      if (q.pct > 0) up += 1; else if (q.pct < 0) down += 1; else flat += 1;
      distribution[distributionIndex(q.pct)].count += 1;
      var band = boardDetails(symbol, q.name);
      var compact = {
        symbol: symbol, code: q.code, name: q.name,
        price: Math.round(q.price * 1000) / 1000, pct: Math.round(q.pct * 1000) / 1000,
        amount: Math.round((q.amountWan || 0) * 10000), volume: Math.round(q.volume || 0),
        board: band.board, boardName: band.boardName, limitBand: band.limitBand
      };
      activeRows.push(compact);
      if (/^[NC]/i.test(q.name)) return;
      if (q.pct >= band.limitBand - 0.5 && q.pct <= band.limitBand + 1.0) limitUp.push(compact);
      if (q.pct <= -(band.limitBand - 0.5) && q.pct >= -(band.limitBand + 1.0)) limitDown.push(compact);
    });
    var active = up + down + flat;
    if (active < 4000 || active !== distribution.reduce(function (n, b) { return n + b.count; }, 0) || active + suspended + invalid !== rows.size) {
      throw new Error('全A涨跌分布校验失败');
    }
    if (up === 0 || down === 0) throw new Error('全A涨跌家数出现异常全边分布');
    function codeAsc(a, b) { return a.code < b.code ? -1 : a.code > b.code ? 1 : 0; }
    limitUp.sort(function (a, b) { return (-b.pct - -a.pct) || (b.amount - a.amount) || codeAsc(a, b); });
    limitDown.sort(function (a, b) { return (a.pct - b.pct) || (b.amount - a.amount) || codeAsc(a, b); });
    activeRows.sort(function (a, b) { return (b.amount - a.amount) || codeAsc(a, b); });
    return {
      breadth: {
        total: rows.size, declaredTotal: universe.total, active: active, up: up, down: down, flat: flat,
        suspended: suspended, invalid: invalid, limitUpCount: limitUp.length, limitDownCount: limitDown.length,
        distribution: distribution
      },
      pools: { limitUp: limitUp, limitDown: limitDown, active: activeRows.slice(0, 20) }
    };
  }

  async function loadMarketSnapshot() {
    var base = window.__SOLAR_MARKET__;
    var ui = window.SOLAR_MARKET_UI;
    if (!base || !base.indexes || !ui || typeof ui.applySnapshot !== 'function') throw new Error('行情页面尚未初始化');
    var results = await Promise.all([fetchIndexQuotes(base), fetchIndexKlines(base), fetchMarketBreadth()]);
    var now = new Date();
    var indexes = results[0];
    var klineResult = results[1];
    var tradeDate = klineResult.tradeDate;
    if (Math.abs(indexes[0].price - klineResult.klines[indexes[0].symbol].at(-1)[2]) > 0.05) throw new Error('上证指数最新报价与日K收盘不一致');
    var trading = inTradingWindow(now);
    var session = trading
      ? { label: '联网盘中', phase: 'intraday', note: '浏览器直连腾讯公开行情 · 交易时段约每60秒刷新' }
      : { label: '联网收盘', phase: 'closed', note: '浏览器直连腾讯公开行情 · 交易时段约每60秒刷新，休市自动降频' };
    var snapshot = Object.assign({}, base, {
      capturedAt: beijingStamp(now), asOf: tradeDate, source: '腾讯公开行情 · 浏览器直连',
      sources: [
        { name: '腾讯公开行情', detail: '浏览器直连：六大宽基报价、120日前复权日K、全A报价截面' },
        { name: '独立A股目录', detail: '全A代码映射，仅用于浏览器端分批复核和统计' }
      ],
      session: session, snapshot: false, realtime: true, live: true,
      indexes: indexes, klines: klineResult.klines, breadth: results[2].breadth, pools: results[2].pools,
      notes: [
        '行情由浏览器直接向腾讯公开行情接口获取；交易时段约每60秒自动刷新，休市自动降频。',
        '指数日K为120日前复权口径；涨跌家数仅统计有效报价，停牌与无有效报价另行注明。',
        '涨跌停池按板块涨跌幅阈值估算并剔除 N/C 新股，不等同于交易所官方封单数据。',
        '公开数据可能延迟、调整或短暂不可用；请求失败时保留上一份可用快照，不补零、不伪造报价。'
      ]
    });
    ui.applySnapshot(snapshot);
    runtime.lastSnapshotAt = snapshot.capturedAt;
    runtime.lastAsOf = tradeDate;
  }

  /* ----------------------------- Cash flow ----------------------------- */
  var EAST_FIELDS = 'f12,f14,f2,f3,f62,f184,f66,f72,f78,f84,f124';
  function eastNumber(value, integer) {
    var n = finite(value);
    return n == null ? null : (integer ? Math.round(n) : n);
  }
  async function fetchEastMarket(marketKey) {
    var theme = marketKey === 'industry' ? 'm:90+t:2+f:!50' : 'm:90+t:3+f:!50';
    var query = '?pn=1&pz=1000&po=1&np=1&fltt=2&invt=2&fid=f62&fs=' + encodeURIComponent(theme) + '&fields=' + EAST_FIELDS;
    var lastError = null;
    for (var h = 0; h < EAST_HOSTS.length; h += 1) {
      try {
        var payload = await fetchWithRetry(EAST_HOSTS[h] + EAST_PATH + query, 'json', 1);
        var data = payload && payload.data;
        var diff = data && data.diff;
        var rawRows = Array.isArray(diff) ? diff : (diff && typeof diff === 'object' ? Object.values(diff) : []);
        var total = finite(data && data.total);
        if (!rawRows.length || total == null || rawRows.length < 100) throw new Error('资金列表为空或字段不完整');
        var seen = new Set();
        var normalized = [];
        rawRows.forEach(function (row) {
          if (!row || !/^BK\d+$/.test(String(row.f12 || '')) || !cleanName(row.f14) || seen.has(String(row.f12))) return;
          seen.add(String(row.f12));
          normalized.push({
            f12: String(row.f12), f14: cleanName(row.f14),
            f2: eastNumber(row.f2, false), f3: eastNumber(row.f3, false), f62: eastNumber(row.f62, false),
            f184: eastNumber(row.f184, false), f66: eastNumber(row.f66, false), f72: eastNumber(row.f72, false),
            f78: eastNumber(row.f78, false), f84: eastNumber(row.f84, false), f124: eastNumber(row.f124, true)
          });
        });
        if (normalized.length !== rawRows.length || normalized.length !== total) throw new Error('资金板块数量不完整');
        return { label: marketKey === 'industry' ? '行业板块' : '概念板块', apiTotal: Math.round(total), rows: normalized };
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error((marketKey === 'industry' ? '行业' : '概念') + '资金列表刷新失败：' + errText(lastError));
  }
  function cashflowValidation(rows) {
    var out = { rows: rows.length, valid: 0, inflow: 0, outflow: 0, flat: 0, missing: 0, decomp_checked: 0, decomp_mismatch: 0, decomp_max_gap: 0 };
    rows.forEach(function (r) {
      if (r.f62 == null) { out.missing += 1; return; }
      out.valid += 1;
      if (r.f62 > 0) out.inflow += 1; else if (r.f62 < 0) out.outflow += 1; else out.flat += 1;
      if (r.f66 != null && r.f72 != null) {
        out.decomp_checked += 1;
        var gap = Math.abs(r.f66 + r.f72 - r.f62);
        var tol = Math.max(2, Math.abs(r.f62) * 1e-9);
        if (gap <= tol) out.decomp_max_gap = Math.max(out.decomp_max_gap, gap);
        else { out.decomp_mismatch += 1; out.decomp_max_gap = Math.max(out.decomp_max_gap, gap); }
      }
    });
    return out;
  }
  async function loadCashflowSnapshot() {
    var base = window.__SOLAR_CASHFLOW__;
    var ui = window.SOLAR_CASHFLOW;
    if (!base || !base.markets || !ui || typeof ui.applySnapshot !== 'function') throw new Error('资金页面尚未初始化');
    var values = await Promise.all([fetchEastMarket('industry'), fetchEastMarket('concept')]);
    var now = new Date();
    var epochs = values[0].rows.concat(values[1].rows).map(function (r) { return r.f124; }).filter(function (v) { return v != null && v > 0; });
    var asOfEpoch = epochs.length ? Math.max.apply(null, epochs) : Math.floor(now.getTime() / 1000);
    var asOf = beijingDateTime(asOfEpoch);
    var markets = { industry: values[0], concept: values[1] };
    var snapshot = Object.assign({}, base, {
      source: '东方财富公开行情 · 浏览器直连', sourceDetail: '浏览器直接读取公开板块资金列表（行业 t:2 / 概念 t:3），只读、无账号 Cookie',
      capturedAt: now.toISOString(), capturedAtBeijing: beijingDateTime(Math.floor(now.getTime() / 1000)),
      asOfEpoch: asOfEpoch, asOf: asOf, asOfIso: new Date(asOfEpoch * 1000).toISOString(),
      timezone: 'Asia/Shanghai (UTC+8)', limit: 1000, live: true, snapshot: false, markets: markets,
      notes: [
        '本页在打开时由浏览器直接读取东方财富公开资金列表，并保留嵌入快照作为断网兜底；两次请求均完整且通过校验后才替换当前截面。',
        'f62 主力净额与 f66 超大单、f72 大单为接口原始数值（单位：元）；逐行核验 f66 + f72 = f62。',
        'f78 中单、f84 小单为接口独立字段，与主力、超大、大单四项相加不保证为零；原样展示，不强行配平。',
        'f184 主力净占比为接口原值（%），仅核验符号一致，未独立复算。',
        '各板块成分与层级存在重叠，样本合计、涨跌家数只是当前列表的算术统计，不代表全市场净流入。',
        '浏览器直连结果仍可能延迟或与商业终端口径不同；失败时保留上一份可用数据，不补值、不伪造曲线。'
      ],
      validation: {
        decompIdentity: 'f66 + f72 = f62（逐行，容差 max(2元, |f62|*1e-9)）',
        markets: { industry: cashflowValidation(values[0].rows), concept: cashflowValidation(values[1].rows) }
      }
    });
    ui.applySnapshot(snapshot);
    runtime.lastSnapshotAt = snapshot.capturedAtBeijing;
    runtime.lastAsOf = asOf;
  }

  var timer = 0;
  function delayMs() {
    return inTradingWindow(new Date()) ? 60000 : 300000;
  }
  function schedule(delay) {
    clearTimeout(timer);
    runtime.nextRefreshAt = null;
    if (document.hidden) return;
    var wait = delay == null ? delayMs() : delay;
    runtime.nextRefreshAt = new Date(Date.now() + wait).toISOString();
    timer = setTimeout(function () { if (!document.hidden) refresh('timer'); }, wait);
  }
  async function refresh(reason) {
    if (runtime.inflight) return runtime.inflight;
    runtime.inflight = (async function () {
      runtime.attempts += 1;
      var began = Date.now();
      if (runtime.status !== 'connected' && runtime.status !== 'degraded') {
        runtime.status = 'loading'; paintStatus('loading'); emit('loading');
      }
      try {
        if (PAGE === 'market') await loadMarketSnapshot(); else await loadCashflowSnapshot();
        runtime.status = 'connected';
        runtime.lastSuccessAt = new Date().toISOString();
        runtime.lastError = null;
        runtime.lastDurationMs = Date.now() - began;
        runtime.lastTrigger = reason || 'timer';
        paintStatus(runtime.status);
        emit('connected');
        return true;
      } catch (error) {
        runtime.lastError = errText(error);
        runtime.status = runtime.lastSuccessAt ? 'degraded' : 'fallback';
        runtime.lastDurationMs = Date.now() - began;
        runtime.lastTrigger = reason || 'timer';
        paintStatus(runtime.status); emit(runtime.status);
        return false;
      } finally {
        runtime.inflight = null;
        schedule(runtime.status === 'connected' ? delayMs() : (inTradingWindow(new Date()) ? 60000 : 120000));
      }
    })();
    return runtime.inflight;
  }
  runtime.refresh = refresh;

  function start() {
    window.addEventListener('online', function () { refresh('online'); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { clearTimeout(timer); runtime.nextRefreshAt = null; }
      else if (runtime.inflight) return;
      else if (!runtime.lastSuccessAt) refresh('visible');
      else if (!runtime.nextRefreshAt || Date.now() >= Date.parse(runtime.nextRefreshAt)) refresh('visible');
      else schedule(Date.parse(runtime.nextRefreshAt) - Date.now());
    });
    refresh('initial');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else setTimeout(start, 0);
})();
