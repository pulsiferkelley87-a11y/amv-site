/*
 * Solar self-calculation engine — independent, deterministic indicator math.
 *
 * Public API is attached to globalThis.SolarEngine in the browser and exported
 * through module.exports for offline verification. No network calls, storage,
 * credentials, third-party libraries or DOM access live here.
 *
 * Maturity labels are part of the contract:
 *   exact   — matched archived reference values to floating-point tolerance on
 *             the validation domain (daily sector series, warm-up excluded).
 *   partial — a verified arithmetic component, not the full proprietary score.
 *   input-dependent — the transformation is exact, while inputs such as J/RSI
 *             depend on historical warm-up and the data feed's convention.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SolarEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';
  var FIN = function (v) { return typeof v === 'number' && Number.isFinite(v); };
  var clip = function (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); };
  var round = function (v, digits) {
    if (!FIN(v)) return null;
    var p = Math.pow(10, digits == null ? 6 : digits);
    var z = Math.round((v + Number.EPSILON) * p) / p;
    return Object.is(z, -0) ? 0 : z;
  };

  /* Definitional AMV transforms. Formula verified on the board domain. */
  function amvDerivatives(amv) {
    var src = Array.isArray(amv) ? amv : [];
    var n = src.length, change = new Array(n).fill(null);
    var line10 = new Array(n).fill(null), line20 = new Array(n).fill(null);
    var alpha = 2 / 11, inner = null, outer = null, sum10 = 0, run = 0;
    for (var i = 0; i < n; i++) {
      var v = src[i];
      if (!FIN(v)) { sum10 = 0; run = 0; inner = null; outer = null; continue; }
      var prev = i > 0 ? src[i - 1] : null;
      if (FIN(prev) && prev !== 0) change[i] = (v / prev - 1) * 100;
      sum10 += v; run += 1;
      if (run > 10) { var old = src[i - 10]; if (FIN(old)) sum10 -= old; }
      if (run >= 10) line10[i] = sum10 / 10;
      // AMV_LINE20 is EMA(EMA(AMV,10),10), not a 20-day simple average.
      inner = inner == null ? v : alpha * v + (1 - alpha) * inner;
      outer = outer == null ? inner : alpha * inner + (1 - alpha) * outer;
      line20[i] = outer;
    }
    return { AMV_CHANGE: change, AMV_LINE10: line10, AMV_LINE20: line20 };
  }

  /* Exact verified MOM_BUFF arithmetic. */
  function momBuff(volume, prevVolume) {
    if (!FIN(volume) || !FIN(prevVolume) || prevVolume <= 0 || volume < 0) return null;
    return clip(3 * (volume / prevVolume - 5), 0, 10);
  }

  function meanStd(a) {
    if (!a || !a.length) return { mean: null, sd: null };
    var s = 0, i;
    for (i = 0; i < a.length; i++) s += a[i];
    var mean = s / a.length, ss = 0;
    for (i = 0; i < a.length; i++) { var d = a[i] - mean; ss += d * d; }
    return { mean: mean, sd: Math.sqrt(ss / (a.length - 1)) };
  }

  /* Exact verified MOM_ZPEN arithmetic, with a complete inclusive 45-session window. */
  function momZpen(returns, i) {
    var a = returns || [], end = i == null ? a.length - 1 : i;
    if (end < 44) return null;
    var window = [];
    for (var j = end - 44; j <= end; j++) { if (!FIN(a[j])) return null; window.push(a[j]); }
    var ms = meanStd(window);
    if (!(ms.sd > 0)) return null;
    return -10 * clip((((a[end] - ms.mean) / ms.sd) - 2.5) / 0.7, 0, 1);
  }

  /* Exact verified penalties evaluated on the previous row's J / RSI3. */
  function momJpen(prevJ) {
    if (!FIN(prevJ)) return null;
    return -20 * clip((prevJ - 19) / 11, 0, 1);
  }
  function momRpen(prevRsi3) {
    if (!FIN(prevRsi3)) return null;
    return -30 * clip((prevRsi3 - 29) / 11, 0, 1);
  }

  /* Standard chart-input conventions, kept explicit so stocks can be tested
   * without pretending that warm-up ties to the upstream proprietary feed. */
  function kdj(bars) {
    var n = bars.length, K = new Array(n).fill(null), D = new Array(n).fill(null), J = new Array(n).fill(null);
    var k = 50, d = 50;
    for (var i = 0; i < n; i++) {
      var a = Math.max(0, i - 8), hi = -Infinity, lo = Infinity;
      for (var j = a; j <= i; j++) { hi = Math.max(hi, bars[j][2]); lo = Math.min(lo, bars[j][3]); }
      var rsv = hi === lo ? 50 : (bars[i][4] - lo) / (hi - lo) * 100;
      k = k * 2 / 3 + rsv / 3; d = d * 2 / 3 + k / 3;
      K[i] = k; D[i] = d; J[i] = 3 * k - 2 * d;
    }
    return { K: K, D: D, J: J };
  }

  function rsi(close, N) {
    var n = close.length, out = new Array(n).fill(null), au = 0, ad = 0;
    for (var i = 1; i < n; i++) {
      if (!FIN(close[i]) || !FIN(close[i - 1])) { out[i] = null; continue; }
      var delta = close[i] - close[i - 1];
      au = (au * (N - 1) + Math.max(delta, 0)) / N;
      ad = (ad * (N - 1) + Math.max(-delta, 0)) / N;
      out[i] = au + ad ? au / (au + ad) * 100 : 50;
    }
    return out;
  }

  /* Input bars follow studio-dark's normalized stock contract:
   * [date, open, high, low, close, pct, volume(万股), constant]. */
  function stockFactorLines(bars) {
    var n = bars.length;
    var close = bars.map(function (b) { return b[4]; });
    var pct = bars.map(function (b) { return b[5]; });
    var vol = bars.map(function (b) { return b[6]; });
    var kk = kdj(bars).J, rr = rsi(close, 3);
    var BUFF = new Array(n).fill(null), ZPEN = new Array(n).fill(null);
    var JPEN = new Array(n).fill(null), RPEN = new Array(n).fill(null);
    var KNOWN_SUM = new Array(n).fill(null);
    for (var i = 0; i < n; i++) {
      if (i > 0) BUFF[i] = momBuff(vol[i], vol[i - 1]);
      ZPEN[i] = momZpen(pct, i);
      if (i > 0) {
        JPEN[i] = momJpen(kk[i - 1]);
        RPEN[i] = momRpen(rr[i - 1]);
      }
      if (FIN(BUFF[i]) && FIN(ZPEN[i]) && FIN(JPEN[i]) && FIN(RPEN[i])) {
        // This is only the sum of the four verified raw components. MOM_VPEN,
        // the R>0 branch of MOM_BASE, MOM_X and the display gate are not inferred here.
        KNOWN_SUM[i] = BUFF[i] + ZPEN[i] + JPEN[i] + RPEN[i];
      }
    }
    return { BUFF: BUFF, ZPEN: ZPEN, JPEN: JPEN, RPEN: RPEN, KNOWN_SUM: KNOWN_SUM };
  }

  /* Transparent experimental one-step recurrence from the AMV research report.
   * pred_t = (15/16) * previousState + c * amount_t * (1 + 0.14 * returnPct_t).
   * c and beta are caller-supplied calibration inputs; there is no universal
   * calibrated c for arbitrary feeds. This function is for explicit labelled
   * scenario/adapted calculations and is not used as a claimed exact AMV value. */
  function amvCandidateStep(previousState, amount, returnPct, c, options) {
    var opts = options || {}, N = opts.window || 16, k = opts.k == null ? 0.14 : opts.k;
    if (!FIN(previousState) || !FIN(amount) || !FIN(returnPct) || !FIN(c)) return null;
    var alpha = 1 / N;
    return (1 - alpha) * previousState + c * amount * (1 + k * returnPct);
  }

  var FORMULAS = [
    { id: 'AMV_CHANGE', label: 'AMV 日变动', maturity: 'exact', expr: '(AMVₜ / AMVₜ₋₁ − 1) × 100', note: '输出为百分比；定义性变换，依赖 AMV 原值。' },
    { id: 'AMV_LINE10', label: 'AMV 均线10', maturity: 'exact', expr: 'SMA₁₀(AMV)', note: '滚动10日算术平均；预热期取决于历史长度。' },
    { id: 'AMV_LINE20', label: 'AMV 均线20', maturity: 'exact', expr: 'EMA₁₀(EMA₁₀(AMV))', note: '双 EMA10（α=2/11），非20日简单均线；已独立复核。' },
    { id: 'MOM_BUFF', label: '量能奖励', maturity: 'exact', expr: 'clip(3 × (Vₜ/Vₜ₋₁ − 5), 0, 10)', note: '精确算术；独立应用需完整的前一交易日成交量。' },
    { id: 'MOM_ZPEN', label: '涨幅惩罚', maturity: 'exact', expr: '−10 × clip((z₄₅ − 2.5)/0.7, 0, 1)', note: 'z 使用含当日的45期均值与样本标准差（ddof=1）。' },
    { id: 'MOM_JPEN', label: 'J值惩罚', maturity: 'exact', expr: '−20 × clip((Jₜ₋₁ − 19)/11, 0, 1)', note: '用前一行的 J；J 的计算与预热由行情序列决定。' },
    { id: 'MOM_RPEN', label: 'RSI惩罚', maturity: 'exact', expr: '−30 × clip((RSI3ₜ₋₁ − 29)/11, 0, 1)', note: '用前一行的 RSI3；RSI3 的计算与预热由行情序列决定。' },
    { id: 'KNOWN_SUM', label: '四项已知分项和', maturity: 'partial', expr: 'BUFF + ZPEN + JPEN + RPEN', note: '只汇总四项已验证分项，不是完整动能总分，未实现展示门控。' },
    { id: 'AMV_ABS', label: 'AMV 绝对值', maturity: 'candidate', expr: '收益调整成交额的状态递推（候选）', note: '高可信统计候选；多步外推会漂移，不用于冒充精确原值。' }
  ];

  return {
    version: 'solar-engine-v1', formulas: FORMULAS,
    finite: FIN, clip: clip, round: round,
    amvDerivatives: amvDerivatives, momBuff: momBuff, momZpen: momZpen,
    momJpen: momJpen, momRpen: momRpen, kdj: kdj, rsi: rsi,
    stockFactorLines: stockFactorLines, amvCandidateStep: amvCandidateStep
  };
});
