/* 小太阳研究台 · 概率模拟器（纯本地、可复现）
 * 独立自写：凯利公式 + 固定 seed mulberry32 蒙特卡洛。
 * 无网络请求、无第三方库、无持久化、无行情依赖。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.SolarSimu = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  var WIN = typeof window !== 'undefined' ? window : null;
  var VERSION = 'solar-simu-v1';
  var PRNG_NAME = 'mulberry32';
  var BIN_COUNT = 32;
  var LN = Math.log;
  var LN10 = Math.LN10;
  var EPS = 1e-12;
  var LOG_CAP = 700; // exp(700) 仍为有限 double

  var DEFAULTS = {
    winRate: 45, payoff: 2, trades: 100, annualTrades: 50,
    targetAnnual: 50, maxDrawdown: 20, initial: 100000,
    mode: 'half', fixedRisk: 5, paths: 2000, seed: 20261228
  };
  var PRESETS = {
    textbook: { winRate: 45, payoff: 2, trades: 100, annualTrades: 50, targetAnnual: 50, maxDrawdown: 20, initial: 100000, mode: 'half', fixedRisk: 5, paths: 2000, seed: 20261228 },
    lowwin: { winRate: 30, payoff: 4, trades: 120, annualTrades: 60, targetAnnual: 30, maxDrawdown: 25, initial: 100000, mode: 'half', fixedRisk: 5, paths: 2000, seed: 20261228 },
    stress: { winRate: 35, payoff: 1.5, trades: 100, annualTrades: 50, targetAnnual: 20, maxDrawdown: 20, initial: 100000, mode: 'fixed', fixedRisk: 10, paths: 2000, seed: 20261228 }
  };

  /* ───────────── 纯数学引擎（Node 也可直接测试） ───────────── */

  function readNumeric(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '') return Number(v);
    return NaN;
  }
  function readOptional(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string' && v.trim() === '') return null;
    return readNumeric(v);
  }
  function isInteger(v) { return isFinite(v) && Math.floor(v) === v; }

  function normalizeConfig(raw) {
    raw = raw || {};
    var errors = {};
    var c = {};
    function pick(key) { return raw[key] === undefined ? DEFAULTS[key] : raw[key]; }

    c.winRate = readNumeric(pick('winRate'));
    if (!isFinite(c.winRate) || c.winRate < 0 || c.winRate > 100) errors.winRate = '胜率需在 0–100 之间。';

    c.payoff = readNumeric(pick('payoff'));
    if (!isFinite(c.payoff) || c.payoff <= 0 || c.payoff > 1000) errors.payoff = '盈亏比需大于 0 且不超过 1000。';

    c.trades = readNumeric(pick('trades'));
    if (!isInteger(c.trades) || c.trades < 1 || c.trades > 1000) errors.trades = '计划交易笔数需为 1–1000 的整数。';

    c.annualTrades = readNumeric(pick('annualTrades'));
    if (!isFinite(c.annualTrades) || c.annualTrades < 0.1 || c.annualTrades > 5000) errors.annualTrades = '年均交易笔数需在 0.1–5000 之间。';

    c.targetAnnual = readOptional(pick('targetAnnual'));
    if (c.targetAnnual !== null && (!isFinite(c.targetAnnual) || c.targetAnnual <= -100 || c.targetAnnual > 100000)) {
      errors.targetAnnual = '目标年化需大于 -100% 且不超过 100000%；留空表示不评估。';
    }

    c.maxDrawdown = readOptional(pick('maxDrawdown'));
    if (c.maxDrawdown !== null && (!isFinite(c.maxDrawdown) || c.maxDrawdown <= 0 || c.maxDrawdown > 100)) {
      errors.maxDrawdown = '最大回撤阈值需大于 0% 且不超过 100%；留空表示不评估。';
    }

    c.initial = readNumeric(pick('initial'));
    if (!isFinite(c.initial) || c.initial <= 0 || c.initial > 1e12) errors.initial = '初始资金需大于 0 且不超过 1 万亿元。';

    var mode = raw.mode === undefined ? DEFAULTS.mode : String(raw.mode);
    if (mode !== 'half' && mode !== 'full' && mode !== 'fixed') { errors.mode = '仓位模式无效。'; mode = DEFAULTS.mode; }
    c.mode = mode;
    var fr = readNumeric(pick('fixedRisk'));
    if (mode === 'fixed') {
      c.fixedRisk = fr;
      if (!isFinite(c.fixedRisk) || c.fixedRisk < 0 || c.fixedRisk > 100) errors.fixedRisk = '固定风险比例需在 0–100% 之间。';
    } else {
      c.fixedRisk = isFinite(fr) ? fr : DEFAULTS.fixedRisk;
    }

    c.paths = readNumeric(pick('paths'));
    if (!isInteger(c.paths) || c.paths < 200 || c.paths > 5000) errors.paths = '模拟路径数需为 200–5000 的整数。';

    c.seed = readNumeric(pick('seed'));
    if (!isInteger(c.seed) || c.seed < 0 || c.seed > 4294967295) errors.seed = '随机种子需为 0–4294967295 的整数。';

    return { ok: Object.keys(errors).length === 0, errors: errors, config: c };
  }

  function kellyMetrics(winRatePct, payoff) {
    var p = winRatePct / 100;
    var q = 1 - p;
    var b = payoff;
    var expectedR = p * b - q;
    var breakevenP = 1 / (1 + b);
    var kellyRaw = p - q / b;
    var hasEdge = expectedR > EPS;
    var kelly = hasEdge ? Math.min(1, Math.max(0, kellyRaw)) : 0;
    return {
      p: p, q: q, b: b,
      expectedR: expectedR,
      breakevenP: breakevenP,
      breakevenPct: breakevenP * 100,
      kellyRawFraction: kellyRaw,
      kellyRawPct: kellyRaw * 100,
      kellyFraction: kelly,
      kellyPct: kelly * 100,
      fullKellyPct: kelly * 100,
      halfKellyPct: kelly * 50,
      hasEdge: hasEdge,
      edgePts: (p - breakevenP) * 100
    };
  }

  function resolveRisk(config, metrics) {
    if (config.mode === 'full') return metrics.kellyFraction;
    if (config.mode === 'half') return metrics.kellyFraction / 2;
    return config.fixedRisk / 100;
  }

  /* mulberry32：32 位状态，[0,1) 均匀分布；不使用 Math.random */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* 线性插值分位数（R-7 / NumPy 默认）。排序数组含 -Infinity 时返回 -Infinity，避免 NaN。 */
  function quantileSorted(sorted, q) {
    var n = sorted.length;
    if (!n) return NaN;
    if (n === 1) return sorted[0];
    var pos = (n - 1) * q;
    var lo = Math.floor(pos);
    var hi = Math.ceil(pos);
    var a = sorted[lo];
    var b = sorted[hi];
    if (a === -Infinity) return -Infinity;
    if (lo === hi) return a;
    return a + (b - a) * (pos - lo);
  }

  function toAmount(logV) {
    if (logV === -Infinity) return 0;
    if (logV === null || logV === undefined || Number.isNaN(logV)) return NaN;
    if (logV > LOG_CAP) return Math.exp(LOG_CAP);
    return Math.exp(logV);
  }

  function simulate(rawConfig) {
    var norm = normalizeConfig(rawConfig);
    if (!norm.ok) return { ok: false, errors: norm.errors };
    var c = norm.config;
    var m = kellyMetrics(c.winRate, c.payoff);
    var risk = resolveRisk(c, m);
    risk = Math.min(1, Math.max(0, risk));
    var p = m.p, q = m.q, b = m.b;
    var lnInitial = LN(c.initial);
    var lnWin = Math.log1p(risk * b);
    var lnLoss = risk >= 1 ? -Infinity : Math.log1p(-risk);
    var muLog;
    if (risk <= 0) muLog = 0;
    else if (risk >= 1 && q > 0) muLog = -Infinity;
    else muLog = p * lnWin + q * lnLoss;

    // 采样时点（含 0 与 trades，最多 161 个）
    var sampleCount = Math.min(c.trades, 160);
    var sampleIndices = new Array(sampleCount + 1);
    var k;
    for (k = 0; k <= sampleCount; k++) sampleIndices[k] = Math.round(k * c.trades / sampleCount);
    var stride = sampleCount + 1;

    var paths = c.paths, trades = c.trades;
    var rng = mulberry32(c.seed);
    var finalLogs = new Float64Array(paths);
    var ddMax = new Float64Array(paths);
    var curves = new Float64Array(paths * stride);
    var ruinCount = 0;
    var i, t, nextK, off, logEq, peak, mdd, ruined, u;

    for (i = 0; i < paths; i++) {
      logEq = lnInitial; peak = lnInitial; mdd = 0; ruined = false;
      off = i * stride; curves[off] = logEq; nextK = 1;
      for (t = 1; t <= trades; t++) {
        u = rng(); // 破产后仍消耗随机数：各模式共享同一输赢序列
        if (!ruined) {
          if (u < p) logEq += lnWin; else logEq += lnLoss;
          if (logEq === -Infinity) { ruined = true; mdd = 1; }
          else {
            if (logEq > peak) peak = logEq;
            var dd = 1 - Math.exp(logEq - peak);
            if (dd < 0) dd = 0; else if (dd > 1) dd = 1;
            if (dd > mdd) mdd = dd;
          }
        }
        if (nextK <= sampleCount && t === sampleIndices[nextK]) { curves[off + nextK] = logEq; nextK++; }
      }
      finalLogs[i] = logEq; ddMax[i] = mdd;
      if (ruined) ruinCount++;
    }

    // 期末资金分位（在对数空间排序后取分位，再映射回金额，避免溢出）
    var sortedFinal = finalLogs.slice();
    sortedFinal.sort();
    var qKeys = ['min', 'p5', 'p25', 'p50', 'p75', 'p95', 'max'];
    var qProbs = [0, 0.05, 0.25, 0.5, 0.75, 0.95, 1];
    var qLabels = ['最低', 'P5', 'P25', 'P50', 'P75', 'P95', '最高'];
    var finalPct = {}, finalQuantiles = [];
    for (k = 0; k < qKeys.length; k++) {
      var lv = quantileSorted(sortedFinal, qProbs[k]);
      finalPct[qKeys[k]] = lv;
      finalQuantiles.push({ key: qKeys[k], label: qLabels[k], q: qProbs[k], log: lv, value: toAmount(lv), overflow: lv > LOG_CAP });
    }

    // 最大回撤分位
    var sortedDD = ddMax.slice(); sortedDD.sort();
    var ddPct = {}, ddQuantiles = [], ddSum = 0;
    for (i = 0; i < paths; i++) ddSum += ddMax[i];
    for (k = 0; k < qKeys.length; k++) {
      var dv = quantileSorted(sortedDD, qProbs[k]);
      ddPct[qKeys[k]] = dv;
      ddQuantiles.push({ key: qKeys[k], label: qLabels[k], q: qProbs[k], value: dv });
    }
    var ddMean = ddSum / paths;

    // 各时点横截面分位带
    var band = { p5: [], p25: [], p50: [], p75: [], p95: [] };
    for (k = 0; k < stride; k++) {
      var col = new Float64Array(paths);
      for (i = 0; i < paths; i++) col[i] = curves[i * stride + k];
      col.sort();
      band.p5.push(quantileSorted(col, 0.05));
      band.p25.push(quantileSorted(col, 0.25));
      band.p50.push(quantileSorted(col, 0.50));
      band.p75.push(quantileSorted(col, 0.75));
      band.p95.push(quantileSorted(col, 0.95));
    }

    function nearestIndex(logs, target) {
      var best = 0, bestD = Infinity, j, d;
      if (target === -Infinity) {
        for (j = 0; j < paths; j++) if (logs[j] === -Infinity) return j;
      }
      for (j = 0; j < paths; j++) {
        d = Math.abs(logs[j] - target);
        if (d < bestD) { bestD = d; best = j; }
      }
      return best;
    }
    function representative(key) {
      var idx = nearestIndex(finalLogs, finalPct[key]);
      var arr = new Array(stride);
      for (var s = 0; s < stride; s++) arr[s] = curves[idx * stride + s];
      return { index: idx, finalLog: finalLogs[idx], path: arr };
    }
    var representatives = { p5: representative('p5'), p50: representative('p50'), p95: representative('p95') };

    // 期末对数收益直方图（不含破产路径；破产单独成柱）
    var nonRuin = [];
    for (i = 0; i < paths; i++) if (finalLogs[i] !== -Infinity) nonRuin.push(finalLogs[i] - lnInitial);
    var hist = { ruinCount: ruinCount, count: nonRuin.length, bins: [], min: null, max: null, binWidth: null, single: false };
    if (nonRuin.length) {
      var hmin = Infinity, hmax = -Infinity;
      for (i = 0; i < nonRuin.length; i++) { if (nonRuin[i] < hmin) hmin = nonRuin[i]; if (nonRuin[i] > hmax) hmax = nonRuin[i]; }
      hist.min = hmin; hist.max = hmax;
      if (hmax - hmin < 1e-12) { hist.single = true; hist.bins = [nonRuin.length]; }
      else {
        var bw = (hmax - hmin) / BIN_COUNT;
        hist.binWidth = bw;
        var bins = new Array(BIN_COUNT); for (k = 0; k < BIN_COUNT; k++) bins[k] = 0;
        for (i = 0; i < nonRuin.length; i++) {
          var bi = Math.floor((nonRuin[i] - hmin) / bw);
          if (bi < 0) bi = 0; if (bi >= BIN_COUNT) bi = BIN_COUNT - 1;
          bins[bi]++;
        }
        hist.bins = bins;
      }
    }

    // 目标与风险约束
    var years = trades / c.annualTrades;
    var horizon = {
      years: years,
      targetEnabled: c.targetAnnual !== null,
      targetAnnualPct: c.targetAnnual,
      targetLogMultiple: null, targetFinalLog: null, targetFinalValue: null, targetOverflow: false,
      requiredLogPerTrade: null, requiredReturnPerTrade: null, requiredReturnPerTradePct: null, requiredEdgeR: null,
      muLog: muLog, muLogPct: muLog === -Infinity ? -Infinity : muLog * 100,
      annualLogGrowth: muLog === -Infinity ? -Infinity : muLog * c.annualTrades,
      expectedReturnPerTrade: risk * m.expectedR,
      expectedReturnPerTradePct: risk * m.expectedR * 100,
      neededTrades: null, neededTradesOverflow: false, ratioToTarget: null,
      verdict: { level: 'none', label: '未设目标' }
    };

    var lossCount = 0, goalCount = 0, ddHitCount = 0, goalProb = null, ddHitProb = null;
    var ddThresholdFrac = c.maxDrawdown === null ? null : c.maxDrawdown / 100;
    for (i = 0; i < paths; i++) {
      if (finalLogs[i] < lnInitial) lossCount++;
      if (ddThresholdFrac !== null && ddMax[i] >= ddThresholdFrac - EPS) ddHitCount++;
    }
    if (c.targetAnnual !== null) {
      var g = c.targetAnnual / 100;
      var logG = Math.log1p(g);
      horizon.targetLogMultiple = years * logG;
      horizon.targetFinalLog = lnInitial + horizon.targetLogMultiple;
      horizon.targetFinalValue = toAmount(horizon.targetFinalLog);
      horizon.targetOverflow = horizon.targetFinalLog > LOG_CAP;
      horizon.requiredLogPerTrade = logG / c.annualTrades;
      horizon.requiredReturnPerTrade = Math.expm1(horizon.requiredLogPerTrade);
      horizon.requiredReturnPerTradePct = horizon.requiredReturnPerTrade * 100;
      horizon.requiredEdgeR = risk > 0 ? horizon.requiredReturnPerTrade / risk : null;
      for (i = 0; i < paths; i++) if (finalLogs[i] >= horizon.targetFinalLog - EPS) goalCount++;
      goalProb = goalCount / paths;
      if (logG <= 0) {
        horizon.verdict = { level: 'defensive', label: '守本目标' };
      } else if (!(muLog > 0)) {
        horizon.verdict = { level: 'unreachable', label: '模型内无正增长' };
      } else {
        var ratio = horizon.requiredLogPerTrade / muLog;
        horizon.ratioToTarget = ratio;
        var totalLogNeed = years * logG;
        var need = totalLogNeed / muLog;
        if (isFinite(need) && need <= 1e9) horizon.neededTrades = Math.ceil(need);
        else horizon.neededTradesOverflow = true;
        if (ratio > 1.5) horizon.verdict = { level: 'stretch', label: '明显高于模型中枢' };
        else if (ratio > 1.05) horizon.verdict = { level: 'above', label: '高于模型中枢' };
        else if (ratio > 0.8) horizon.verdict = { level: 'near', label: '接近模型中枢' };
        else horizon.verdict = { level: 'within', label: '模型内相对温和' };
      }
    }
    if (ddThresholdFrac !== null) ddHitProb = ddHitCount / paths;

    var stats = {
      paths: paths, trades: trades, steps: paths * trades, sampleIndices: sampleIndices, samples: stride,
      ruinCount: ruinCount, ruinProb: ruinCount / paths,
      lossCount: lossCount, lossProb: lossCount / paths,
      goalEnabled: c.targetAnnual !== null, goalCount: goalCount, goalProb: goalProb,
      ddEnabled: ddThresholdFrac !== null, ddThresholdPct: c.maxDrawdown, ddHitCount: ddHitCount, ddHitProb: ddHitProb,
      finalQuantiles: finalQuantiles, finalPct: finalPct,
      ddQuantiles: ddQuantiles, ddPct: ddPct, ddMean: ddMean,
      band: band, representatives: representatives, histogram: hist
    };

    return {
      ok: true,
      config: c,
      metrics: m,
      applied: {
        mode: c.mode,
        riskFraction: risk,
        riskPct: risk * 100,
        kellyRawPct: m.kellyRawPct,
        note: c.mode === 'fixed'
          ? (m.hasEdge ? '固定风险：按输入比例下注。' : '固定风险忽略凯利信号：当前无正优势，仅作压力测试。')
          : (m.hasEdge ? '' : '凯利 f* ≤ 0：无正优势，本轮按 0% 风险（不下注）模拟。')
      },
      horizon: horizon,
      stats: stats
    };
  }

  /* ───────────── 格式化（供 UI 与 QA 复用） ───────────── */

  function trimZeros(s) {
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }
  function fmtNum(x, digits) {
    if (x === null || x === undefined || !isFinite(x)) return '—';
    return trimZeros(Number(x).toFixed(digits === undefined ? 3 : digits));
  }
  function fmtR(x) {
    if (!isFinite(x)) return '—';
    if (Math.abs(x) < 5e-10) x = 0;
    var sign = x > 0 ? '+' : (x < 0 ? '−' : '');
    var a = Math.abs(x);
    var s = a >= 1000 ? a.toFixed(0) : (a >= 10 ? a.toFixed(1) : (a >= 1 ? a.toFixed(2) : a.toFixed(3)));
    s = trimZeros(s);
    return sign + s + 'R';
  }
  function fmtPctValue(pct, digits) {
    if (pct === null || pct === undefined || !isFinite(pct)) return '—';
    var d = digits === undefined ? 2 : digits;
    if (Math.abs(pct) < 5e-10) pct = 0;
    if (Math.abs(pct) >= 1e7) return (pct < 0 ? '−' : '') + Math.abs(pct).toExponential(1) + '%';
    return (pct < 0 ? '−' : '') + Math.abs(pct).toFixed(d) + '%';
  }
  function fmtPctFlex(pct, minDigits) {
    if (!isFinite(pct)) return '—';
    var a = Math.abs(pct);
    if (a >= 1e7) return fmtPctValue(pct);
    if (a < 0.01) return fmtPctValue(pct, 4);
    if (a < 1) return fmtPctValue(pct, Math.max(3, minDigits || 0));
    return fmtPctValue(pct, 2);
  }
  function fmtProb(frac) {
    if (frac === null || frac === undefined || !isFinite(frac)) return '—';
    if (frac === 0) return '0.00%';
    if (frac < 0.0001) return '<0.01%';
    return (frac * 100).toFixed(2) + '%';
  }
  function fmtMoney(v, compact) {
    if (!isFinite(v)) return '—';
    if (v <= 0) return '¥0';
    if (compact) {
      if (v >= 1e12) return '¥' + trimZeros((v / 1e12).toFixed(2)) + ' 万亿';
      if (v >= 1e8) return '¥' + trimZeros((v / 1e8).toFixed(2)) + ' 亿';
      if (v >= 1e6) return '¥' + trimZeros((v / 1e4).toFixed(1)) + ' 万';
      if (v >= 1000) return '¥' + Math.round(v).toLocaleString('en-US');
      if (v >= 1) return '¥' + trimZeros(v.toFixed(2));
      if (v >= 0.005) return '¥' + trimZeros(v.toFixed(3));
      return '<¥0.01';
    }
    if (v >= 1e9) return '¥' + trimZeros((v / 1e8).toFixed(2)) + ' 亿';
    if (v >= 1000) return '¥' + Math.round(v).toLocaleString('en-US');
    if (v >= 1) return '¥' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (v >= 0.01) return '¥' + trimZeros(v.toFixed(3));
    return '¥' + v.toExponential(2);
  }
  function fmtMoneyLog(logV, compact) {
    if (logV === -Infinity) return '¥0';
    if (logV === null || logV === undefined || Number.isNaN(logV)) return '—';
    var l10 = logV / LN10;
    if (l10 > 299) return '≈10^' + (l10 >= 100 ? Math.round(l10) : l10.toFixed(1)) + ' 元';
    return fmtMoney(Math.exp(logV), compact);
  }
  function fmtRatePct(pct) {
    if (pct === -Infinity) return '−∞';
    if (pct === Infinity) return '+∞';
    if (!isFinite(pct)) return '—';
    if (Math.abs(pct) < 5e-10) return '0.00%';
    if (Math.abs(pct) >= 1e7) return fmtPctValue(pct);
    return fmtPctValue(pct, Math.abs(pct) < 1 ? 3 : 2);
  }
  function fmtAnnualFromLog(annualLog) {
    if (annualLog === -Infinity) return '−100.00%';
    if (annualLog === Infinity) return '+∞';
    if (!isFinite(annualLog)) return '—';
    if (annualLog > 20) return '≈10^' + (annualLog / LN10).toFixed(1) + ' 倍';
    var pct = Math.expm1(annualLog) * 100;
    if (pct >= 1e7) return '≈10^' + (annualLog / LN10).toFixed(1) + ' 倍';
    return (pct >= 0 ? '+' : '−') + Math.abs(pct).toFixed(Math.abs(pct) >= 1000 ? 0 : 2) + '%';
  }
  function fmtCompactNumber(n) {
    if (!isFinite(n)) return '—';
    return Math.round(n).toLocaleString('en-US');
  }

  /* ───────────── 浏览器 UI ───────────── */

  var FIELD_IDS = {
    winRate: 'win-rate', payoff: 'payoff', trades: 'trades', annualTrades: 'annual-trades',
    targetAnnual: 'target-annual', maxDrawdown: 'max-dd', initial: 'initial',
    fixedRisk: 'fixed-risk', paths: 'paths', seed: 'seed'
  };
  var OPTIONAL_FIELDS = { targetAnnual: true, maxDrawdown: true };
  var RANGE_FIELDS = ['winRate', 'payoff', 'trades', 'annualTrades', 'fixedRisk', 'paths'];
  var VERDICT_CLASS = { none: 'neutral', defensive: 'neutral', unreachable: 'danger', stretch: 'danger', above: 'warn', near: 'warn', within: 'good' };
  var Q_ORDER = ['min', 'p5', 'p25', 'p50', 'p75', 'p95', 'max'];
  var Q_LABEL = { min: '最低', p5: 'P5', p25: 'P25', p50: 'P50', p75: 'P75', p95: 'P95', max: '最高' };

  function initUI() {
    var doc = WIN.document;
    var $ = function (id) { return doc.getElementById(id); };
    if (!$('sim-form')) return;
    var form = $('sim-form');
    var wrapPath = $('path-wrap'), wrapHist = $('hist-wrap');
    var state = { result: null, elapsedMs: 0, scale: 'linear', hoverIndex: null, timer: 0, pathGeo: null };

    function setText(id, text) { var el = $(id); if (el) el.textContent = text; }
    function checkRadio() {
      var r = form.querySelector('input[name="mode"]:checked');
      return r ? r.value : 'half';
    }
    function readRaw() {
      var raw = {}, i, k, el, txt;
      for (i = 0; i < Object.keys(FIELD_IDS).length; i++) {
        k = Object.keys(FIELD_IDS)[i]; el = $(FIELD_IDS[k]); txt = el ? String(el.value).trim() : '';
        if (OPTIONAL_FIELDS[k]) raw[k] = txt === '' ? null : Number(txt);
        else raw[k] = txt === '' ? NaN : Number(txt);
      }
      raw.mode = checkRadio();
      return raw;
    }
    function rangeFor(k) { return form.querySelector('[data-range-for="' + k + '"]'); }
    function syncRangeFromNumber(k) {
      var r = rangeFor(k), n = $(FIELD_IDS[k]);
      if (!r || !n) return;
      var txt = String(n.value).trim();
      if (txt === '') return;
      var v = Number(txt);
      if (!isFinite(v)) return;
      var min = Number(r.min), max = Number(r.max), step = Number(r.step) || 1;
      var clamped = Math.min(max, Math.max(min, v));
      var snapped = min + Math.round((clamped - min) / step) * step;
      snapped = Math.min(max, Math.max(min, snapped));
      r.value = String(snapped);
    }
    function syncRangeAll() { for (var i = 0; i < RANGE_FIELDS.length; i++) syncRangeFromNumber(RANGE_FIELDS[i]); }

    function applyConfigToForm(cfg) {
      var i, k;
      for (i = 0; i < Object.keys(FIELD_IDS).length; i++) {
        k = Object.keys(FIELD_IDS)[i];
        var el = $(FIELD_IDS[k]);
        el.value = (cfg[k] === null || cfg[k] === undefined) ? '' : String(cfg[k]);
      }
      syncRangeAll();
      var radios = form.querySelectorAll('input[name="mode"]');
      for (i = 0; i < radios.length; i++) radios[i].checked = radios[i].value === cfg.mode;
      updateModeUI();
    }
    function updateModeUI() {
      var isFixed = checkRadio() === 'fixed';
      var field = $('fixed-risk-field');
      if (field) field.hidden = !isFixed;
      var n = $('fixed-risk'), r = rangeFor('fixedRisk');
      if (n) n.disabled = !isFixed;
      if (r) r.disabled = !isFixed;
    }
    function showErrors(errors) {
      var keys = Object.keys(FIELD_IDS);
      var i, k, span, el;
      for (i = 0; i < keys.length; i++) {
        k = keys[i];
        span = form.querySelector('[data-error-for="' + k + '"]');
        if (span) span.textContent = errors[k] || '';
        el = $(FIELD_IDS[k]);
        if (el) { if (errors[k]) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); }
      }
      var errKeys = Object.keys(errors);
      var box = $('form-error');
      if (errKeys.length) { box.hidden = false; box.textContent = '请先修正：' + errKeys.map(function (x) { return errors[x]; }).join(' '); }
      else { box.hidden = true; box.textContent = ''; }
    }
    function updateActiveRiskPreview() {
      var raw = readRaw();
      var wr = readNumeric(raw.winRate), b = readNumeric(raw.payoff);
      var elRisk = $('active-risk'), elNote = $('active-risk-note');
      if (!isFinite(wr) || wr < 0 || wr > 100 || !isFinite(b) || b <= 0 || b > 1000) {
        elRisk.textContent = '—'; elNote.textContent = '输入有效胜率与盈亏比后显示。'; return;
      }
      var m = kellyMetrics(wr, b), pct, note;
      if (raw.mode === 'fixed') {
        var fr = readNumeric(raw.fixedRisk);
        if (!isFinite(fr) || fr < 0 || fr > 100) { elRisk.textContent = '—'; elNote.textContent = '固定风险需在 0–100% 之间。'; return; }
        pct = fr;
        note = m.hasEdge ? '固定风险：每笔亏损时损失当前资金的 ' + fmtPctValue(pct) + '。' : '固定风险忽略凯利优势：当前无正优势，仅作压力测试。';
      } else {
        var full = raw.mode === 'full';
        pct = m.kellyPct * (full ? 1 : 0.5);
        if (!m.hasEdge) note = '凯利 f* ≤ 0：无正优势，本轮按 0% 风险（不下注）模拟。';
        else note = (full ? '满凯利 = f*（上限 100%）' : '半凯利 = f* / 2') + '；每笔亏损时损失当前资金的 ' + fmtPctValue(pct) + '。';
      }
      elRisk.textContent = fmtPctValue(pct);
      elNote.textContent = note;
    }
    function setStatus(text, cls) {
      var el = $('run-status');
      el.textContent = text;
      el.className = 'status-badge' + (cls ? ' ' + cls : '');
    }
    function setKpiTag(id, text, cls) {
      var el = $(id); el.textContent = text; el.className = 'kpi-tag' + (cls ? ' ' + cls : '');
    }
    function setCard(id, good, bad) {
      var el = $(id); el.classList.toggle('is-good', !!good); el.classList.toggle('is-bad', !!bad);
    }

    function renderInvalid() {
      state.result = null; state.hoverIndex = null;
      doc.documentElement.dataset.simuReady = 'invalid';
      var ids = ['kpi-expected', 'kpi-kelly', 'kpi-suggested', 'kpi-breakeven', 'out-median', 'out-loss', 'out-goal', 'out-dd', 'out-ruin'];
      ids.forEach(function (id) { setText(id, '—'); });
      ['kpi-expected-sub', 'kpi-kelly-sub', 'kpi-suggested-sub', 'kpi-breakeven-sub', 'out-median-sub', 'out-loss-sub', 'out-goal-sub', 'out-dd-sub', 'out-ruin-sub'].forEach(function (id) { setText(id, '—'); });
      ['kpi-expected-tag', 'kpi-kelly-tag', 'kpi-suggested-tag', 'kpi-breakeven-tag'].forEach(function (id) { setKpiTag(id, '—', ''); });
      ['kpi-expected-card', 'kpi-kelly-card', 'kpi-suggested-card', 'kpi-breakeven-card'].forEach(function (id) { setCard(id, false, false); });
      setStatus('参数待修正', 'is-bad');
      setText('run-meta', '修正标红输入后自动重算。');
      setText('path-caption', '等待有效参数。');
      setText('hist-caption', '等待有效参数。');
      setText('stats-caption', '—');
      var body = $('stats-body'); body.textContent = '';
      var tr = doc.createElement('tr'); var td = doc.createElement('td'); td.colSpan = 3; td.className = 'empty'; td.textContent = '等待有效参数'; tr.appendChild(td); body.appendChild(tr);
      $('qstrip-labels').textContent = '—';
      $('qstrip').setAttribute('aria-label', '等待有效参数');
      ['qstrip-span', 'qstrip-iqr', 'qstrip-med', 'qstrip-p25', 'qstrip-p75'].forEach(function (id) { $(id).style.left = '50%'; $(id).style.width = id === 'qstrip-span' ? '0%' : '0%'; });
      $('qstrip-target').hidden = true;
      wrapPath.setAttribute('aria-label', '资金路径图，等待有效参数');
      wrapHist.setAttribute('aria-label', '期末资金分布直方图，等待有效参数');
      var cIds = ['c-years', 'c-years-sub', 'c-target', 'c-target-sub', 'c-req-return', 'c-req-return-sub', 'c-req-edge', 'c-req-edge-sub', 'c-mu', 'c-mu-sub', 'c-annual', 'c-annual-sub', 'c-needed', 'c-needed-sub', 'c-expect', 'c-expect-sub'];
      cIds.forEach(function (id) { setText(id, '—'); });
      $('compare-box').hidden = true;
      var pill = $('verdict-pill'); pill.textContent = '未评估'; pill.className = 'verdict neutral';
      setText('constraint-copy', '修正参数后显示目标约束。');
      drawAll();
    }

    function targetMultipleText(h) {
      if (h.targetLogMultiple === null) return '—';
      if (h.targetLogMultiple > 690) return '≈10^' + (h.targetLogMultiple / LN10).toFixed(1) + '×';
      var m = Math.exp(h.targetLogMultiple);
      if (!isFinite(m)) return '≈10^' + (h.targetLogMultiple / LN10).toFixed(1) + '×';
      return trimZeros(m.toFixed(m >= 100 ? 0 : 2)) + '×';
    }

    function renderResult(res, elapsed) {
      var c = res.config, m = res.metrics, s = res.stats, h = res.horizon;
      var riskPct = res.applied.riskPct;
      // KPI
      setText('kpi-expected', fmtR(m.expectedR));
      setText('kpi-expected-sub', 'p·b − (1−p) = ' + fmtNum(m.p, 4) + ' × ' + fmtNum(m.b, 4) + ' − ' + fmtNum(m.q, 4));
      setCard('kpi-expected-card', m.hasEdge, !m.hasEdge);
      setKpiTag('kpi-expected-tag', m.hasEdge ? '正优势' : '无正优势', m.hasEdge ? 'good' : 'bad');
      setText('kpi-kelly', fmtPctValue(m.kellyRawPct));
      setText('kpi-kelly-sub', m.hasEdge
        ? 'f* = p − q/b = ' + fmtNum(m.p, 4) + ' − ' + fmtNum(m.q, 4) + '/' + fmtNum(m.b, 4) + '；上限 100%，不引入杠杆'
        : 'f* ≤ 0：没有正优势，理论建议不下注（建议仓位记 0%）');
      setCard('kpi-kelly-card', m.hasEdge, !m.hasEdge);
      setKpiTag('kpi-kelly-tag', m.hasEdge ? '正优势' : '无正优势', m.hasEdge ? 'good' : 'bad');
      setText('kpi-suggested', fmtPctValue(m.halfKellyPct));
      setText('kpi-suggested-sub', '半凯利 = max(0, f*) / 2；满凯利为 ' + fmtPctValue(m.kellyPct) + '。单笔风险以当前资金为基数。');
      setCard('kpi-suggested-card', false, false);
      setKpiTag('kpi-suggested-tag', '半凯利 · 建议', 'gold');
      setText('kpi-breakeven', fmtPctValue(m.breakevenPct));
      setText('kpi-breakeven-sub', 'p* = 1 / (1 + b) = 1 / ' + fmtNum(1 + m.b, 4) + '；当前胜率 ' + fmtPctValue(m.p * 100) + '。');
      setKpiTag('kpi-breakeven-tag', m.edgePts > 1e-9 ? '高出 ' + m.edgePts.toFixed(2) + ' 个百分点' : (m.edgePts < -1e-9 ? '低于 ' + Math.abs(m.edgePts).toFixed(2) + ' 个百分点' : '恰好平衡'), m.edgePts > 1e-9 ? 'good' : (m.edgePts < -1e-9 ? 'bad' : ''));

      // 结果摘要
      setText('out-median', fmtMoneyLog(s.finalPct.p50, true));
      setText('out-median-sub', 'P5 ' + fmtMoneyLog(s.finalPct.p5, true) + ' · P95 ' + fmtMoneyLog(s.finalPct.p95, true));
      setText('out-loss', fmtProb(s.lossProb));
      setText('out-loss-sub', fmtCompactNumber(s.lossCount) + ' / ' + fmtCompactNumber(s.paths) + ' 条路径期末低于初始资金');
      if (s.goalEnabled) {
        setText('out-goal', fmtProb(s.goalProb));
        setText('out-goal-sub', '期末 ≥ ' + fmtMoneyLog(h.targetFinalLog, true) + ' · 目标年化 ' + fmtPctValue(c.targetAnnual) + ' × ' + h.years.toFixed(2) + ' 年');
      } else { setText('out-goal', '—'); setText('out-goal-sub', '目标年化留空：本轮不评估达到目标概率'); }
      if (s.ddEnabled) {
        setText('out-dd', fmtProb(s.ddHitProb));
        setText('out-dd-sub', '最大回撤 ≥ ' + fmtPctValue(c.maxDrawdown) + ' 的路径占比');
      } else { setText('out-dd', '—'); setText('out-dd-sub', '最大回撤阈值留空：本轮不评估触及回撤概率'); }
      setText('out-ruin', fmtProb(s.ruinProb));
      setText('out-ruin-sub', fmtCompactNumber(s.ruinCount) + ' 条路径资金 ≤ 0（记 0 元，不再恢复）');
      setStatus('已计算 · seed ' + c.seed, 'is-ok');
      setText('run-meta', fmtCompactNumber(c.paths) + ' 条路径 × ' + fmtCompactNumber(c.trades) + ' 笔 = ' + fmtCompactNumber(s.steps) + ' 步 · PRNG mulberry32 · 用时 ' + (elapsed !== undefined ? elapsed.toFixed(1) : '—') + ' ms · 同 seed 逐位可复现');

      // 路径图
      setText('path-caption', pathCaption(res));
      // 分布
      setText('hist-caption', histCaption(res));
      renderQuantileStrip(res);
      renderStats(res);
      renderConstraint(res);
      drawAll();
    }

    function pathCaption(res) {
      var s = res.stats;
      var txt = '期末 P50 ' + fmtMoneyLog(s.finalPct.p50, true) + '，P5–P95 为 ' + fmtMoneyLog(s.finalPct.p5, true) + ' 至 ' + fmtMoneyLog(s.finalPct.p95, true) + '。阴影是每个交易时点的横截面分位带；细线是期末最接近 P5 / P50 / P95 的三条真实样本路径。';
      if (state.scale === 'log') txt += ' 对数纵轴：资金 ≤ 0 的路径（如有）贴底显示。';
      if (state.scale === 'focus') txt += ' 聚焦模式：纵轴只覆盖 P5–P95 分位带与初始资金，极端路径可能超出画面。';
      return txt;
    }
    function histCaption(res) {
      var hist = res.stats.histogram;
      var txt = '直方图：' + fmtCompactNumber(hist.count) + ' 条正资金路径的每笔复利对数收益分布';
      if (hist.ruinCount > 0) txt += '；另有 ' + fmtCompactNumber(hist.ruinCount) + ' 条破产路径单列为左侧柱';
      txt += '。金色竖线为 P50，虚线为初始资金' + (res.stats.goalEnabled ? '与目标资金' : '') + '。';
      return txt;
    }
    function renderQuantileStrip(res) {
      var s = res.stats;
      var p5 = s.finalPct.p5, p25 = s.finalPct.p25, p50 = s.finalPct.p50, p75 = s.finalPct.p75, p95 = s.finalPct.p95;
      var v5 = toAmount(p5), v25 = toAmount(p25), v50 = toAmount(p50), v75 = toAmount(p75), v95 = toAmount(p95);
      var span = v95 - v5;
      function pos(v) { if (!(span > 0)) return 50; return Math.max(0, Math.min(100, (v - v5) / span * 100)); }
      var a = pos(v25), b = pos(v75), med = pos(v50);
      var spanEl = $('qstrip-span'), iqr = $('qstrip-iqr'), medEl = $('qstrip-med');
      spanEl.style.left = '0%'; spanEl.style.width = '100%';
      iqr.style.left = a + '%'; iqr.style.width = Math.max(0, b - a) + '%';
      $('qstrip-p25').style.left = a + '%'; $('qstrip-p75').style.left = b + '%';
      medEl.style.left = med + '%';
      var tgt = $('qstrip-target');
      if (s.goalEnabled && span > 0 && res.horizon.targetLogMultiple > 0) {
        var tv = toAmount(res.horizon.targetFinalLog);
        if (tv >= v5 && tv <= v95) { tgt.hidden = false; tgt.style.left = pos(tv) + '%'; }
        else tgt.hidden = true;
      } else tgt.hidden = true;
      var labels = $('qstrip-labels'); labels.textContent = '';
      ['p5', 'p25', 'p50', 'p75', 'p95'].forEach(function (k) {
        var d = doc.createElement('span');
        var e = doc.createElement('em'); e.textContent = k.toUpperCase();
        var bEl = doc.createElement('b'); bEl.textContent = fmtMoneyLog(s.finalPct[k], true);
        d.appendChild(e); d.appendChild(bEl); if (k === 'p50') d.className = 'is-med';
        labels.appendChild(d);
      });
      var aria = '期末资金分位数条：' + ['p5', 'p25', 'p50', 'p75', 'p95'].map(function (k) { return k.toUpperCase() + ' ' + fmtMoneyLog(s.finalPct[k], false); }).join('，');
      $('qstrip').setAttribute('aria-label', aria);
    }
    function renderStats(res) {
      var s = res.stats, body = $('stats-body');
      body.textContent = '';
      Q_ORDER.forEach(function (k) {
        var tr = doc.createElement('tr');
        var td1 = doc.createElement('td'); td1.textContent = Q_LABEL[k];
        var td2 = doc.createElement('td'); td2.className = 'num'; td2.textContent = fmtMoneyLog(s.finalPct[k], false);
        var td3 = doc.createElement('td'); td3.className = 'num'; td3.textContent = fmtPctValue(s.ddPct[k] * 100);
        tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3);
        if (k === 'p50') tr.className = 'is-median';
        body.appendChild(tr);
      });
      var txt = '最大回撤按每笔交易结束时的资金相对历史峰值计算，均值 ' + fmtPctValue(s.ddMean * 100) + '。';
      if (s.ddEnabled) txt += '最大回撤 ≥ ' + fmtPctValue(s.ddThresholdPct) + ' 的路径 ' + fmtCompactNumber(s.ddHitCount) + ' 条（' + fmtProb(s.ddHitProb) + '）。';
      if (s.ruinCount > 0) txt += '资金 ≤ 0 的路径最大回撤记为 100%。';
      setText('stats-caption', txt);
    }
    function renderConstraint(res) {
      var c = res.config, m = res.metrics, h = res.horizon;
      var riskPct = res.applied.riskPct;
      setText('c-years', h.years.toFixed(2) + ' 年');
      setText('c-years-sub', '计划 ' + c.trades + ' 笔 ÷ 年均 ' + fmtNum(c.annualTrades, 3) + ' 笔');
      setText('c-mu', fmtRatePct(h.muLogPct));
      setText('c-mu-sub', '每笔：p·ln(1+f·b) + q·ln(1−f)，f = ' + fmtPctValue(riskPct));
      setText('c-annual', fmtAnnualFromLog(h.annualLogGrowth));
      setText('c-annual-sub', 'exp(每笔对数增长 × 年均笔数) − 1；模型几何中枢，不是承诺。');
      setText('c-expect', fmtR(h.expectedReturnPerTrade));
      setText('c-expect-sub', '当前风险 ' + fmtPctValue(riskPct) + ' × E[R] = 每笔算术期望（未扣成本）');
      var pill = $('verdict-pill');
      pill.textContent = h.verdict.label;
      pill.className = 'verdict ' + (VERDICT_CLASS[h.verdict.level] || 'neutral');
      var compare = $('compare-box');
      var copy;
      if (!h.targetEnabled) {
        ['c-target', 'c-req-return', 'c-req-edge', 'c-needed'].forEach(function (id) { setText(id, '—'); });
        ['c-target-sub', 'c-req-return-sub', 'c-req-edge-sub', 'c-needed-sub'].forEach(function (id) { setText(id, '填写目标年化后评估。'); });
        compare.hidden = true;
        copy = '目标年化留空：本轮只做分布与回撤评估。填入目标年化后，这里会比较“目标要求速度”与当前风险下的模型中枢速度。';
      } else {
        setText('c-target', fmtMoneyLog(h.targetFinalLog, true));
        setText('c-target-sub', '初始资金 × (1 + ' + fmtPctValue(c.targetAnnual) + ')^' + h.years.toFixed(2) + ' = ' + targetMultipleText(h));
        setText('c-req-return', fmtPctFlex(h.requiredReturnPerTradePct));
        setText('c-req-return-sub', '每笔几何增长：(1 + ' + fmtPctValue(c.targetAnnual) + ')^(1 / ' + fmtNum(c.annualTrades, 3) + ') − 1');
        if (h.requiredEdgeR === null) { setText('c-req-edge', '—'); setText('c-req-edge-sub', '当前单笔风险为 0，无法换算所需优势。'); }
        else { setText('c-req-edge', fmtR(h.requiredEdgeR)); setText('c-req-edge-sub', '≈ 每笔收益 ÷ 当前风险（算术近似）；当前 E[R] = ' + fmtR(m.expectedR)); }

        var logG = Math.log1p(c.targetAnnual / 100);
        var gNeedPct = h.requiredLogPerTrade * 100;
        var muPct = h.muLog === -Infinity ? -Infinity : h.muLog * 100;
        var level = h.verdict.level;
        if (logG <= 0) {
          setText('c-needed', '—'); setText('c-needed-sub', '目标不高于初始资金，无增长笔数要求。');
          compare.hidden = true;
          copy = '目标年化不高于 0%：目标资金不高于初始资金，不构成增长约束；请重点查看亏损概率、回撤分布与破产概率。';
        } else if (!(h.muLog > 0)) {
          setText('c-needed', '无法达到'); setText('c-needed-sub', '模型每笔对数增长不为正，目标高于初始资金。');
          compare.hidden = true;
          copy = '按当前单笔风险 ' + fmtPctValue(riskPct) + '，模型每笔期望对数增长为 ' + fmtRatePct(muPct) + '（≤ 0）。在独立同分布与固定赔率假设下，该模型对高于初始资金的目标没有正增长支撑；“达到目标概率”只是有限笔数内的抽样比例，固定风险并不因凯利 f* ≤ 0 而改变。';
        } else {
          if (h.neededTrades !== null) {
            setText('c-needed', fmtCompactNumber(h.neededTrades) + ' 笔');
            setText('c-needed-sub', '计划 ' + c.trades + ' 笔；按模型中枢速度估算，' + (h.neededTrades <= c.trades ? '少于计划笔数。' : '多于计划笔数。'));
          } else { setText('c-needed', '远超计划'); setText('c-needed-sub', '按模型每笔对数增长估算，需要超过 10 亿笔。'); }
          compare.hidden = false;
          var maxRate = Math.max(gNeedPct, muPct, 1e-9);
          $('bar-need').style.width = Math.min(100, gNeedPct / maxRate * 100) + '%';
          $('bar-mu').style.width = Math.min(100, muPct / maxRate * 100) + '%';
          setText('bar-need-val', fmtRatePct(gNeedPct));
          setText('bar-mu-val', fmtRatePct(muPct));
          var ratioTxt = h.ratioToTarget === null ? '—' : h.ratioToTarget.toFixed(2) + ' 倍';
          if (level === 'stretch') copy = '目标要求每笔对数增长 ' + fmtRatePct(gNeedPct) + '，模型中枢为 ' + fmtRatePct(muPct) + '，目标速度约为模型中枢的 ' + ratioTxt + '：在这组假设下明显偏激进。可对照“达到目标概率”与回撤分布；提高风险并不必然提高几何增长。';
          else if (level === 'above') copy = '目标要求每笔对数增长 ' + fmtRatePct(gNeedPct) + '，高于模型中枢 ' + fmtRatePct(muPct) + '（约 ' + ratioTxt + '）：模型内需要偏顺的路径才能实现，不属于中枢情形。';
          else if (level === 'near') copy = '目标要求每笔对数增长 ' + fmtRatePct(gNeedPct) + '，与模型中枢 ' + fmtRatePct(muPct) + ' 接近（约 ' + ratioTxt + '）：模型内并非不现实，但路径波动会让相当一部分路径落在目标之下，请以“达到目标概率”为准。';
          else copy = '目标要求每笔对数增长 ' + fmtRatePct(gNeedPct) + '，低于模型中枢 ' + fmtRatePct(muPct) + '（约 ' + ratioTxt + '）：在这组假设内相对温和；这不代表容易或确定，假设一旦失真，结论会随之改变。';
          copy += ' 模型每笔对数增长 = p·ln(1+f·b) + q·ln(1−f)，不含费用、税费与滑点；仅为假设内测算。';
        }
      }
      setText('constraint-copy', copy);
    }

    /* Canvas 绘图 */
    function sizeCanvas(canvas) {
      var box = canvas.parentElement.getBoundingClientRect();
      var w = Math.max(180, Math.round(box.width || canvas.parentElement.clientWidth || 300));
      var h = Math.max(120, Math.round(box.height || 260));
      var dpr = Math.min(3, WIN.devicePixelRatio || 1);
      var bw = Math.round(w * dpr), bh = Math.round(h * dpr);
      if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
      var ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      return { ctx: ctx, w: w, h: h };
    }
    function drawEmpty(canvas, text) {
      var sz = sizeCanvas(canvas), ctx = sz.ctx;
      ctx.fillStyle = '#6c8196';
      ctx.font = '12px "Microsoft YaHei UI","PingFang SC",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, sz.w / 2, sz.h / 2);
    }
    function trimTickStr(s) { return s; }
    function shortMoney(v) {
      if (!isFinite(v)) return '—';
      var av = Math.abs(v);
      if (av === 0) return '0';
      if (av >= 1e16) { var e = Math.log10(av); return Math.abs(e - Math.round(e)) < 0.05 ? '10^' + Math.round(e) : '10^' + e.toFixed(1); }
      if (av >= 1e12) return trimZeros((v / 1e12).toFixed(av >= 1e13 ? 0 : 1)) + '万亿';
      if (av >= 1e8) return trimZeros((v / 1e8).toFixed(av >= 1e9 ? 0 : 1)) + '亿';
      if (av >= 1e4) return trimZeros((v / 1e4).toFixed(av >= 1e5 ? 0 : 1)) + '万';
      if (av >= 100) return Math.round(v).toLocaleString('en-US');
      if (av >= 1) return trimZeros(v.toFixed(2));
      return trimZeros(v.toFixed(3));
    }
    function shortMoneyLog10(l10) {
      if (l10 >= 16) return '10^' + (Math.abs(l10 - Math.round(l10)) < 0.05 ? Math.round(l10) : l10.toFixed(1));
      return shortMoney(Math.pow(10, l10));
    }
    function niceTicks(lo, hi, count) {
      if (!(hi > lo)) return [lo];
      var span = hi - lo;
      var rawStep = span / Math.max(1, count);
      var mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
      var norm = rawStep / mag;
      var mult = norm <= 1 ? 1 : (norm <= 2 ? 2 : (norm <= 2.5 ? 2.5 : (norm <= 5 ? 5 : 10)));
      var step = mult * mag;
      var start = Math.ceil(lo / step - 1e-9) * step;
      var ticks = [];
      for (var v = start; v <= hi + step * 1e-9 && ticks.length < 14; v += step) ticks.push(v);
      return ticks;
    }
    function logTicks(lo, hi) {
      if (!(hi > lo)) return [lo];
      var span = hi - lo;
      var expStep = span <= 1.4 ? 0.2 : (span <= 3 ? 0.5 : (span <= 7 ? 1 : (span <= 16 ? 2 : (span <= 40 ? 5 : Math.pow(10, Math.floor(Math.log10(span / 5)))))));
      var ticks = [];
      if (expStep < 1) {
        var n = Math.min(6, Math.max(2, Math.round(span / expStep)));
        for (var k = 0; k <= n; k++) ticks.push(lo + span * k / n);
        return ticks;
      }
      var startE = Math.ceil(lo / expStep - 1e-9) * expStep;
      for (var e = startE; e <= hi + 1e-9 && ticks.length < 14; e += expStep) {
        var mults = [1, 2, 5];
        for (var j = 0; j < mults.length; j++) {
          var l10 = e + Math.log10(mults[j]);
          if (l10 >= lo - 1e-9 && l10 <= hi + 1e-9) ticks.push(l10);
        }
      }
      ticks.sort(function (a, b) { return a - b; });
      if (ticks.length < 3) { ticks = []; var n2 = Math.max(2, Math.round(span / 0.6)); for (var k2 = 0; k2 <= n2; k2++) ticks.push(lo + span * k2 / n2); }
      return ticks;
    }
    function drawPathChart() {
      var canvas = $('path-canvas'), wrap = wrapPath;
      var res = state.result;
      if (!res) { state.pathGeo = null; drawEmpty(canvas, '等待有效参数'); return; }
      var sz = sizeCanvas(canvas), ctx = sz.ctx, w = sz.w, h = sz.h;
      var compact = w < 520;
      var pad = { l: compact ? 56 : 72, r: 14, t: 16, b: 30 };
      var pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
      if (!(pw > 20 && ph > 20)) return;
      var s = res.stats, band = s.band, stride = s.samples, c = res.config;
      var lnInitial = LN(c.initial);
      var reps = s.representatives;
      var scale = state.scale;
      var mode = scale === 'log' ? 'log' : 'linear';
      var domain = scale === 'focus' ? 'focus' : 'all';

      // 收集可见的 log 值范围（P5..P95、初始、三条代表路径）
      var vals = [];
      var k;
      for (k = 0; k < stride; k++) {
        vals.push(band.p5[k], band.p95[k]);
        if (domain === 'all') { vals.push(band.p25[k], band.p50[k], band.p75[k]); vals.push(reps.p5.path[k], reps.p50.path[k], reps.p95.path[k]); }
      }
      vals.push(lnInitial);
      var minL = Infinity, maxL = -Infinity, posMin = Infinity, posMax = -Infinity;
      for (k = 0; k < vals.length; k++) {
        var lv = vals[k];
        if (lv === -Infinity) continue;
        if (lv < minL) minL = lv; if (lv > maxL) maxL = lv;
        if (lv > posMin) { /* placeholder to keep structure clear */ }
        if (lv < posMin && lv > 0) posMin = lv;
        if (lv > posMax) posMax = lv;
      }
      if (!isFinite(minL) || !isFinite(maxL)) { drawEmpty(canvas, '数据范围无效'); return; }

      var yOf, yTicks = [], tickLabels = {};
      if (mode === 'log') {
        var loL = minL / LN10, hiL = maxL / LN10;
        if (!(hiL > loL)) { loL -= 0.1; hiL += 0.1; }
        var spanL = hiL - loL;
        loL -= spanL * 0.05; hiL += spanL * 0.05;
        var floorL = loL;
        yOf = function (logV) {
          var l10 = logV === -Infinity ? floorL : logV / LN10;
          if (l10 < loL) l10 = loL; if (l10 > hiL) l10 = hiL;
          return pad.t + ph * (1 - (l10 - loL) / (hiL - loL));
        };
        yTicks = logTicks(loL + (hiL - loL) * 0.02, hiL - (hiL - loL) * 0.02);
        yTicks.forEach(function (l10) { tickLabels[l10] = (l10 >= 16 ? '' : '¥') + shortMoneyLog10(l10); });
        state._yTickMap = yTicks.map(function (l10) { return { y: pad.t + ph * (1 - (l10 - loL) / (hiL - loL)), label: tickLabels[l10] }; });
      } else {
        var loV, hiV;
        if (mode === 'log') { /* unreachable */ }
        var sortedVals = [];
        for (k = 0; k < vals.length; k++) { if (vals[k] !== -Infinity) sortedVals.push(toAmount(vals[k])); else if (domain !== 'focus') sortedVals.push(0); }
        // 代表路径的 0 也纳入（线性）
        if (domain !== 'focus') { for (k = 0; k < stride; k++) { if (reps.p5.path[k] === -Infinity || reps.p50.path[k] === -Infinity || reps.p95.path[k] === -Infinity) sortedVals.push(0); } }
        var lo = Math.min.apply(null, sortedVals), hi = Math.max.apply(null, sortedVals);
        if (!(hi > lo)) { var padv = Math.max(1, Math.abs(hi) * 0.05); lo = Math.max(0, lo - padv); hi = hi + padv; }
        else { var sp = hi - lo; lo = Math.max(0, lo - sp * 0.06); hi = hi + sp * 0.06; }
        yOf = function (logV) {
          var v = logV === -Infinity ? 0 : toAmount(logV);
          if (v < lo) v = lo; if (v > hi) v = hi;
          return pad.t + ph * (1 - (v - lo) / (hi - lo));
        };
        var linTicks = niceTicks(lo, hi, compact ? 4 : 5);
        state._yTickMap = linTicks.map(function (v) { return { y: pad.t + ph * (1 - (v - lo) / (hi - lo)), label: '¥' + shortMoney(v) }; });
      }
      var tickMap = state._yTickMap || [];

      // 网格 & 坐标
      ctx.save();
      ctx.lineWidth = 1;
      ctx.font = '10px "Microsoft YaHei UI","PingFang SC",sans-serif';
      ctx.fillStyle = '#7e93a8';
      ctx.strokeStyle = 'rgba(148,176,202,0.09)';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      tickMap.forEach(function (t) {
        var yy = Math.round(t.y) + 0.5;
        ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(pad.l + pw, yy); ctx.stroke();
        ctx.fillText(t.label, pad.l - 8, t.y);
      });
      var xTickCount = compact ? 5 : 5;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (k = 0; k < xTickCount; k++) {
        var frac = k / (xTickCount - 1);
        var xi = Math.round(round(frac * (stride - 1)));
        var xx = pad.l + pw * (xi / (stride - 1));
        ctx.strokeStyle = 'rgba(148,176,202,0.055)';
        ctx.beginPath(); ctx.moveTo(Math.round(xx) + 0.5, pad.t); ctx.lineTo(Math.round(xx) + 0.5, pad.t + ph); ctx.stroke();
        ctx.fillStyle = '#7e93a8';
        ctx.fillText(String(s.sampleIndices[xi]), xx, pad.t + ph + 9);
      }
      ctx.textAlign = 'right'; ctx.fillStyle = '#61768b';
      ctx.fillText('交易笔数', w - 12, h - 12);

      // 裁剪绘图区
      ctx.save();
      ctx.beginPath(); ctx.rect(pad.l, pad.t, pw, ph); ctx.clip();

      // 初始资金线
      var yInit = yOf(lnInitial);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(150,170,190,0.55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.l, yInit); ctx.lineTo(pad.l + pw, yInit); ctx.stroke();
      ctx.setLineDash([]);

      // 分位带
      function bandPoly(loArr, hiArr, fill) {
        ctx.beginPath();
        for (var j = 0; j < stride; j++) { var x = pad.l + pw * j / (stride - 1); var y = yOf(hiArr[j]); if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        for (var j2 = stride - 1; j2 >= 0; j2--) { ctx.lineTo(pad.l + pw * j2 / (stride - 1), yOf(loArr[j2])); }
        ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
      }
      bandPoly(band.p5, band.p95, 'rgba(99,200,172,0.075)');
      bandPoly(band.p25, band.p75, 'rgba(99,200,172,0.15)');

      // 三条真实代表路径
      function drawRep(pathArr, color, alpha, width) {
        ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round';
        ctx.beginPath();
        for (var j = 0; j < stride; j++) { var x = pad.l + pw * j / (stride - 1); var y = yOf(pathArr[j]); if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        ctx.stroke(); ctx.globalAlpha = 1;
      }
      drawRep(reps.p5.path, '#f27a8a', 0.6, 1);
      drawRep(reps.p50.path, '#8fb4d9', 0.45, 1);
      drawRep(reps.p95.path, '#63c8ac', 0.6, 1);

      // P50 分位中位线
      ctx.strokeStyle = '#efb95c'; ctx.lineWidth = 2.2; ctx.lineJoin = 'round';
      ctx.beginPath();
      for (k = 0; k < stride; k++) { var mx = pad.l + pw * k / (stride - 1); var my = yOf(band.p50[k]); if (k === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my); }
      ctx.stroke();

      // hover 十字线
      if (state.hoverIndex !== null && state.hoverIndex >= 0 && state.hoverIndex < stride) {
        var hk = state.hoverIndex;
        var hx = pad.l + pw * hk / (stride - 1);
        ctx.strokeStyle = 'rgba(232,238,244,0.35)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(hx, pad.t); ctx.lineTo(hx, pad.t + ph); ctx.stroke(); ctx.setLineDash([]);
        var hy = yOf(band.p50[hk]);
        ctx.fillStyle = '#efb95c'; ctx.beginPath(); ctx.arc(hx, hy, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      // 外框
      ctx.strokeStyle = 'rgba(148,176,202,0.16)'; ctx.lineWidth = 1;
      ctx.strokeRect(pad.l + 0.5, pad.t + 0.5, pw - 1, ph - 1);
      ctx.restore();
      state.pathGeo = { pad: pad, pw: pw, ph: ph, w: w, h: h, count: stride };
    }
    function round(v) { return Math.round(v); }

    function drawHistChart() {
      var canvas = $('hist-canvas');
      var res = state.result;
      if (!res) { drawEmpty(canvas, '等待有效参数'); return; }
      var sz = sizeCanvas(canvas), ctx = sz.ctx, w = sz.w, h = sz.h;
      var compact = w < 420;
      var pad = { l: compact ? 44 : 52, r: 14, t: 16, b: 30 };
      var pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
      if (!(pw > 20 && ph > 20)) return;
      var hist = res.stats.histogram, s = res.stats, c = res.config;
      var total = s.paths, lnInitial = LN(c.initial);
      var ruin = hist.ruinCount > 0;
      var ruinW = ruin ? Math.max(26, pw * 0.075) : 0;
      var gap = ruin ? Math.max(6, pw * 0.018) : 0;
      var x0 = pad.l + (ruin ? ruinW + gap : 0);
      var plotW = pw - (ruin ? ruinW + gap : 0);
      var maxCount = 0, i;
      for (i = 0; i < hist.bins.length; i++) if (hist.bins[i] > maxCount) maxCount = hist.bins[i];
      if (ruin && hist.ruinCount > maxCount) maxCount = hist.ruinCount;
      if (maxCount <= 0) { drawEmpty(canvas, '没有可绘制的路径'); return; }
      var topCount = maxCount;
      function yCount(cnt) { return pad.t + ph * (1 - cnt / topCount); }

      ctx.save();
      ctx.font = '10px "Microsoft YaHei UI","PingFang SC",sans-serif';
      // 网格
      ctx.strokeStyle = 'rgba(148,176,202,0.09)'; ctx.lineWidth = 1;
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#7e93a8';
      for (var g = 0; g <= 4; g++) {
        var gy = Math.round(yCount(topCount * g / 4)) + 0.5;
        ctx.beginPath(); ctx.moveTo(pad.l, gy); ctx.lineTo(pad.l + pw, gy); ctx.stroke();
        var pct = (topCount * g / 4) / total * 100;
        ctx.fillText(pct === 0 ? '0' : trimZeros(pct.toFixed(pct < 1 ? 1 : 0)) + '%', pad.l - 7, yCount(topCount * g / 4));
      }

      // 破产柱
      if (ruin) {
        var ry = yCount(hist.ruinCount);
        ctx.fillStyle = 'rgba(242,122,138,0.62)';
        ctx.fillRect(pad.l, ry, ruinW, pad.t + ph - ry);
        ctx.strokeStyle = 'rgba(242,122,138,0.95)'; ctx.strokeRect(pad.l + 0.5, ry + 0.5, ruinW - 1, Math.max(0, pad.t + ph - ry - 1));
        ctx.fillStyle = '#e6a0ab'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText('≤0', pad.l + ruinW / 2, pad.t + ph + 8);
        if (ruinW >= 24) { ctx.fillStyle = '#f27a8a'; ctx.textBaseline = 'bottom'; ctx.fillText(fmtProb(hist.ruinCount / total).replace('.00%', '%'), pad.l + ruinW / 2, ry - 3); }
      }

      // 正资金直方图
      var bins = hist.bins, nb = bins.length;
      var rMin = hist.min, rMax = hist.max;
      var rspan = (rMax - rMin) || 1;
      if (hist.single) { rMin = rMin - 0.5; rMax = rMax + 0.5; rspan = 1; }
      function xOfR(r) { return x0 + (r - rMin) / rspan * plotW; }
      var zeroR = 0;
      if (nb > 0) {
        var barW = plotW / nb;
        for (i = 0; i < nb; i++) {
          if (!bins[i]) continue;
          var bx = x0 + i * barW + (barW > 4 ? 1 : 0);
          var bw = Math.max(1, barW - (barW > 4 ? 2 : 0.5));
          var by = yCount(bins[i]);
          var centerR = hist.single ? rMin + 0.5 : rMin + (i + 0.5) / nb * rspan;
          var grad = ctx.createLinearGradient(0, by, 0, pad.t + ph);
          if (centerR < 0) { grad.addColorStop(0, 'rgba(242,122,138,0.85)'); grad.addColorStop(1, 'rgba(242,122,138,0.28)'); }
          else { grad.addColorStop(0, 'rgba(99,200,172,0.85)'); grad.addColorStop(1, 'rgba(99,200,172,0.26)'); }
          ctx.fillStyle = grad;
          ctx.fillRect(bx, by, bw, pad.t + ph - by);
        }
      }
      // 初始线（r=0）
      if (!hist.single && zeroR >= rMin && zeroR <= rMax) {
        var zx = xOfR(0);
        ctx.strokeStyle = 'rgba(232,238,244,0.42)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(zx, pad.t); ctx.lineTo(zx, pad.t + ph); ctx.stroke(); ctx.setLineDash([]);
      }
      // 中位线
      if (!hist.single && isFinite(s.finalPct.p50)) {
        var rMed = s.finalPct.p50 - lnInitial;
        if (rMed >= rMin && rMed <= rMax) {
          var mx = xOfR(rMed);
          ctx.strokeStyle = '#efb95c'; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(mx, pad.t); ctx.lineTo(mx, pad.t + ph); ctx.stroke();
        }
      }
      // 目标线
      if (s.goalEnabled && !hist.single && res.horizon.targetLogMultiple > 0) {
        var rT = res.horizon.targetLogMultiple;
        if (rT >= rMin && rT <= rMax) {
          var tx = xOfR(rT);
          ctx.strokeStyle = '#f27a8a'; ctx.lineWidth = 1.4; ctx.setLineDash([5, 3]);
          ctx.beginPath(); ctx.moveTo(tx, pad.t); ctx.lineTo(tx, pad.t + ph); ctx.stroke(); ctx.setLineDash([]);
        }
      }
      // x 轴刻度
      ctx.fillStyle = '#7e93a8'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      var xtCount = compact ? 3 : 5;
      for (var t = 0; t < xtCount; t++) {
        var fr = t / (xtCount - 1);
        var rv = rMin + rspan * fr;
        if (hist.single) rv = hist.min;
        var txp = xOfR(rMin + rspan * fr);
        ctx.fillText(shortMoney(c.initial * Math.exp(rv)), txp, pad.t + ph + 9);
      }
      ctx.restore();
    }
    function drawAll() {
      // 注意：drawPathChart 在无结果时也会清空画布
      try { drawPathChart(); } catch (e) { /* 不让单次绘图异常影响表单 */ }
      try { drawHistChart(); } catch (e2) { /* 同上 */ }
    }

    /* hover / tooltip */
    function hideTip() { var tip = $('path-tip'); tip.hidden = true; }
    function clearHover() { state.hoverIndex = null; hideTip(); drawPathChart(); }
    function positionTip() {
      if (state.hoverIndex === null || !state.result || !state.pathGeo) { hideTip(); return; }
      var s = state.result.stats, k = state.hoverIndex, tip = $('path-tip');
      var band = s.band;
      tip.textContent = '第 ' + s.sampleIndices[k] + ' 笔交易\n' +
        'P50      ' + fmtMoneyLog(band.p50[k], true) + '\n' +
        'P25–P75  ' + fmtMoneyLog(band.p25[k], true) + ' – ' + fmtMoneyLog(band.p75[k], true) + '\n' +
        'P5–P95   ' + fmtMoneyLog(band.p5[k], true) + ' – ' + fmtMoneyLog(band.p95[k], true);
      tip.hidden = false;
      var g = state.pathGeo;
      var wrapW = wrapPath.clientWidth;
      var x = g.pad.l + g.pw * k / (g.count - 1);
      var tw = tip.offsetWidth || 190;
      var left = x + 14;
      if (left + tw > wrapW - 8) left = Math.max(8, x - tw - 14);
      left = Math.max(8, Math.min(wrapW - tw - 8, left));
      tip.style.left = left + 'px'; tip.style.top = '8px';
    }
    function setHover(k) {
      if (!state.result) return;
      var n = state.result.stats.samples;
      if (k < 0) k = 0; if (k > n - 1) k = n - 1;
      state.hoverIndex = k; drawPathChart(); positionTip();
    }
    wrapPath.addEventListener('pointermove', function (ev) {
      if (!state.result || !state.pathGeo) return;
      var rect = wrapPath.getBoundingClientRect(), g = state.pathGeo;
      var mx = ev.clientX - rect.left;
      var frac = (mx - g.pad.l) / g.pw;
      if (frac < -0.02 || frac > 1.02) { if (state.hoverIndex !== null) clearHover(); return; }
      frac = Math.max(0, Math.min(1, frac));
      setHover(Math.round(frac * (g.count - 1)));
    });
    wrapPath.addEventListener('pointerleave', function () { if (state.hoverIndex !== null) clearHover(); });
    wrapPath.addEventListener('keydown', function (ev) {
      if (!state.result) return;
      var n = state.result.stats.samples, k = state.hoverIndex;
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); setHover(k === null ? Math.floor(n / 2) : k - 1); }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); setHover(k === null ? Math.floor(n / 2) : k + 1); }
      else if (ev.key === 'Home') { ev.preventDefault(); setHover(0); }
      else if (ev.key === 'End') { ev.preventDefault(); setHover(n - 1); }
      else if (ev.key === 'Escape') { ev.preventDefault(); clearHover(); }
    });
    wrapPath.addEventListener('blur', function () { if (state.hoverIndex !== null) clearHover(); });

    /* 尺度切换 */
    var scaleBtns = form.parentElement ? doc.querySelectorAll('[data-scale]') : doc.querySelectorAll('[data-scale]');
    function setScale(scale) {
      if (scale !== 'linear' && scale !== 'log' && scale !== 'focus') return;
      state.scale = scale;
      for (var i = 0; i < scaleBtns.length; i++) {
        var b = scaleBtns[i], on = b.getAttribute('data-scale') === scale;
        b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      if (state.result) setText('path-caption', pathCaption(state.result));
      drawPathChart();
    }
    for (var sb = 0; sb < scaleBtns.length; sb++) {
      (function (btn) { btn.addEventListener('click', function () { setScale(btn.getAttribute('data-scale')); }); })(scaleBtns[sb]);
    }

    /* 运行 */
    function runNow() {
      clearTimeout(state.timer);
      var raw = readRaw();
      var norm = normalizeConfig(raw);
      showErrors(norm.errors);
      updateActiveRiskPreview();
      if (!norm.ok) { renderInvalid(); return; }
      var t0 = (WIN.performance && WIN.performance.now) ? WIN.performance.now() : Date.now();
      var res = simulate(norm.config);
      var elapsed = ((WIN.performance && WIN.performance.now) ? WIN.performance.now() : Date.now()) - t0;
      if (!res.ok) { renderInvalid(); return; }
      state.result = res; state.elapsedMs = elapsed; state.hoverIndex = null; hideTip();
      renderResult(res, elapsed);
      doc.documentElement.dataset.simuReady = '1';
    }
    function onInput(immediate) {
      clearTimeout(state.timer);
      var raw = readRaw();
      var norm = normalizeConfig(raw);
      showErrors(norm.errors);
      updateActiveRiskPreview();
      if (!norm.ok) { renderInvalid(); return; }
      setStatus('计算中…', 'is-pending');
      state.timer = setTimeout(runNow, immediate ? 0 : 70);
    }

    // 绑定 range/number 同步
    RANGE_FIELDS.forEach(function (k) {
      var r = rangeFor(k), n = $(FIELD_IDS[k]);
      if (!r || !n) return;
      r.addEventListener('input', function () { n.value = r.value; onInput(false); });
      n.addEventListener('input', function () { syncRangeFromNumber(k); onInput(false); });
    });
    Object.keys(FIELD_IDS).forEach(function (k) {
      if (RANGE_FIELDS.indexOf(k) >= 0) return;
      var n = $(FIELD_IDS[k]);
      if (n) n.addEventListener('input', function () { onInput(false); });
    });
    form.querySelectorAll('input[name="mode"]').forEach(function (r) {
      r.addEventListener('change', function () { updateModeUI(); updateActiveRiskPreview(); onInput(true); });
    });
    form.addEventListener('submit', function (ev) { ev.preventDefault(); runNow(); });

    var seedCounter = 0;
    function randomSeed() {
      seedCounter++;
      try {
        if (WIN.crypto && WIN.crypto.getRandomValues) {
          var a = new Uint32Array(1); WIN.crypto.getRandomValues(a); return a[0] >>> 0;
        }
      } catch (e) { /* fall through */ }
      var mixed = (Date.now() ^ Math.imul(seedCounter, 2654435761)) >>> 0;
      mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b); mixed ^= mixed >>> 16;
      return mixed >>> 0;
    }
    $('btn-resample').addEventListener('click', function () {
      clearTimeout(state.timer);
      var input = $('seed');
      var cur = Number(input.value);
      var ns = randomSeed();
      if (ns === cur) ns = (ns + 1) >>> 0;
      input.value = String(ns);
      runNow();
    });
    $('btn-rerun').addEventListener('click', function () { runNow(); });
    $('btn-reset').addEventListener('click', function () {
      applyConfigToForm(DEFAULTS); showErrors({}); setScale('linear'); runNow();
    });
    var presetBtns = doc.querySelectorAll('[data-preset]');
    for (var pb = 0; pb < presetBtns.length; pb++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.getAttribute('data-preset');
          var cfg = PRESETS[key] || DEFAULTS;
          applyConfigToForm(cfg); showErrors({}); setScale('linear'); runNow();
        });
      })(presetBtns[pb]);
    }

    // 尺寸变化重绘
    var raf = 0;
    function scheduleRedraw() {
      if (raf) return;
      raf = (WIN.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); })(function () { raf = 0; drawAll(); });
    }
    if (WIN.ResizeObserver) {
      var ro = new ResizeObserver(scheduleRedraw);
      ro.observe(wrapPath); ro.observe(wrapHist);
    }
    WIN.addEventListener('resize', scheduleRedraw);

    // 初始填充并计算
    applyConfigToForm(DEFAULTS);
    showErrors({});
    updateActiveRiskPreview();
    runNow();
  }

  if (WIN && WIN.document) {
    if (WIN.document.readyState === 'loading') WIN.document.addEventListener('DOMContentLoaded', initUI, { once: true });
    else initUI();
  }

  return {
    version: VERSION, prng: PRNG_NAME, defaults: DEFAULTS, presets: PRESETS, binCount: BIN_COUNT,
    normalizeConfig: normalizeConfig, kellyMetrics: kellyMetrics, resolveRisk: resolveRisk,
    mulberry32: mulberry32, quantileSorted: quantileSorted, simulate: simulate,
    format: {
      r: fmtR, pct: fmtPctValue, prob: fmtProb, money: fmtMoney, moneyLog: fmtMoneyLog,
      ratePct: fmtRatePct, annualFromLog: fmtAnnualFromLog, num: fmtNum
    }
  };
});
