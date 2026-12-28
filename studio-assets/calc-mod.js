/* 小太阳研究台 · 仓位计算（One-Calc 同类自研版）
 * 本地计算：开仓 / 以损定仓、出坑计算、利润回撤保护。
 * 纯原生 JS，无网络请求、无外部依赖；公式与假设见页面「本站口径」及 six_modules/calc_notes.md。
 */
(function (root) {
  'use strict';

  var HISTORY_KEY = 'solar_calc_history_v1';
  var HISTORY_LIMIT = 12;

  var PROFILES = {
    steady: { key: 'steady', label: '稳健', pct: 0.5, note: '优先控制回撤。' },
    balanced: { key: 'balanced', label: '平衡', pct: 1.0, note: '在回撤与执行空间之间取中。' },
    aggressive: { key: 'aggressive', label: '进取', pct: 2.0, note: '波动与连续亏损时的回撤压力更大。' }
  };
  var PROFILE_ORDER = ['steady', 'balanced', 'aggressive'];
  var RR_PRESETS = { '10': 10, '5': 5, '3': 3, 'custom': null };
  var TOOL_ORDER = ['position', 'pit', 'protect'];
  var TOOL_LABELS = { position: '开仓', pit: '出坑', protect: '回撤保护' };

  /* ---------- 纯函数：解析、取整与格式化 ---------- */

  function parseNumber(raw) {
    if (typeof raw === 'number') {
      return isFinite(raw) ? { ok: true, value: raw } : { ok: false, code: 'invalid' };
    }
    if (raw === null || raw === undefined) return { ok: false, code: 'empty' };
    var s = String(raw).trim();
    if (!s) return { ok: false, code: 'empty' };
    s = s.replace(/[\uFF10-\uFF19]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    }).replace(/\uFF0E/g, '.').replace(/\u3002/g, '.')
      .replace(/\u2212/g, '-').replace(/\uFF0D/g, '-').replace(/\uFF0B/g, '+')
      .replace(/[\s,]/g, '').replace(/%$/, '');
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return { ok: false, code: 'invalid' };
    var n = Number(s);
    if (!isFinite(n)) return { ok: false, code: 'invalid' };
    return { ok: true, value: n };
  }

  function readField(raw, label, field, errors) {
    var p = parseNumber(raw);
    if (!p.ok) {
      errors.push({ field: field, message: p.code === 'empty' ? ('请输入' + label) : (label + '不是有效数字') });
      return null;
    }
    return p.value;
  }

  /* 向下取整到 lot 的整数倍；对二进制浮点噪声仅容忍 1e-9 个交易单位。 */
  function floorToLot(rawShares, lotSize) {
    var lot = lotSize === 1 ? 1 : 100;
    if (typeof rawShares !== 'number' || !isFinite(rawShares) || rawShares <= 0) return 0;
    var lots = Math.floor(rawShares / lot + 1e-9);
    if (lots <= 0) return 0;
    return lots * lot;
  }

  function trimFixed(n, digits) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    var s = n.toFixed(digits);
    if (s.indexOf('.') !== -1) s = s.replace(/\.?0+$/, '');
    if (s === '-0' || s === '') s = '0';
    return s;
  }

  function fmtNumber(n, digits) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    var fixed = Math.abs(n).toFixed(digits);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var out = parts.join('.');
    var neg = n < 0 && Number(fixed) !== 0;
    return (neg ? '-' : '') + out;
  }

  function fmtMoney(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    var s = fmtNumber(n, 2);
    return s.charAt(0) === '-' ? ('-¥' + s.slice(1)) : ('¥' + s);
  }

  function fmtMoneySigned(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    var s = fmtNumber(n, 2);
    if (s.charAt(0) === '-') return '-¥' + s.slice(1);
    return (Number(s.replace(/,/g, '')) > 0 ? '+¥' : '¥') + s;
  }

  function fmtPct(n, signed) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    var s = fmtNumber(n, 2);
    var prefix = '';
    if (signed && s.charAt(0) !== '-' && Number(s.replace(/,/g, '')) > 0) prefix = '+';
    return prefix + s + '%';
  }

  function fmtRatio(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    return fmtNumber(n, 2) + ' : 1';
  }

  function fmtShares(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    return fmtNumber(n, 0);
  }

  /* ---------- 默认输入（示例参数，可在页面一键重置回来） ---------- */

  function defaultPosition() {
    return {
      capital: '100000', riskMode: 'pct', riskPct: '1', riskAmount: '1000', profile: 'balanced',
      entry: '20', stopMode: 'price', stopPrice: '18', stopPct: '10',
      targetMode: 'price', targetPrice: '28', rr: '4', lotSize: 100
    };
  }
  function defaultPit() { return { rim: '20', bottom: '12', current: '16' }; }
  function defaultProtect() {
    return { buy: '20', stop: '18', high: '25', current: '', rrPreset: '3', customRr: '2', tol: '30' };
  }
  function defaultInputs(tool) {
    if (tool === 'position') return defaultPosition();
    if (tool === 'pit') return defaultPit();
    if (tool === 'protect') return defaultProtect();
    return null;
  }

  /* ---------- A. 开仓 / 以损定仓（仅多头） ---------- */

  function computePosition(input) {
    input = input || {};
    var errors = [];
    function push(field, message) { errors.push({ field: field, message: message }); }

    var capital = readField(input.capital, '账户总资金', 'capital', errors);
    if (capital !== null && !(capital > 0)) { push('capital', '账户总资金应大于 0'); capital = null; }

    var riskMode = input.riskMode === 'amount' ? 'amount' : 'pct';
    var riskPct = null, riskAmount = null;
    if (riskMode === 'pct') {
      var rp = readField(input.riskPct, '单笔风险比例', 'riskPct', errors);
      if (rp !== null) { if (!(rp > 0)) push('riskPct', '单笔风险比例应大于 0'); else riskPct = rp; }
    } else {
      var ra = readField(input.riskAmount, '单笔风险金额', 'riskAmount', errors);
      if (ra !== null) { if (!(ra > 0)) push('riskAmount', '单笔风险金额应大于 0'); else riskAmount = ra; }
    }

    var entry = readField(input.entry, '入场价', 'entry', errors);
    if (entry !== null && !(entry > 0)) { push('entry', '入场价应大于 0'); entry = null; }

    var stopMode = input.stopMode === 'pct' ? 'pct' : 'price';
    var stop = null, stopPct = null, perShareRisk = null;
    if (stopMode === 'price') {
      var sp = readField(input.stopPrice, '止损价', 'stopPrice', errors);
      if (sp !== null) {
        if (!(sp > 0)) push('stopPrice', '止损价应大于 0');
        else if (entry !== null && !(sp < entry)) push('stopPrice', '多头止损价应低于入场价');
        else if (entry !== null) { stop = sp; perShareRisk = entry - sp; stopPct = perShareRisk / entry * 100; }
      }
    } else {
      var spp = readField(input.stopPct, '止损幅度', 'stopPct', errors);
      if (spp !== null) {
        if (!(spp > 0)) push('stopPct', '止损幅度应大于 0%');
        else if (!(spp < 100)) push('stopPct', '止损幅度应小于 100%');
        else if (entry !== null) {
          perShareRisk = entry * spp / 100;
          stop = entry - perShareRisk;
          if (!(perShareRisk > 0) || !(stop > 0) || !isFinite(perShareRisk) || !isFinite(stop)) {
            push('stopPct', '止损幅度与入场价无法得出有效风险'); perShareRisk = null; stop = null;
          } else stopPct = spp;
        }
      }
    }

    var targetMode = input.targetMode === 'rr' ? 'rr' : 'price';
    var target = null, rr = null, perShareReward = null;
    if (targetMode === 'price') {
      var tp = readField(input.targetPrice, '目标价', 'targetPrice', errors);
      if (tp !== null) {
        if (!(tp > 0)) push('targetPrice', '目标价应大于 0');
        else if (entry !== null && !(tp > entry)) push('targetPrice', '多头目标价应高于入场价');
        else if (entry !== null && perShareRisk !== null) {
          perShareReward = tp - entry; rr = perShareReward / perShareRisk;
          if (!isFinite(perShareReward) || !isFinite(rr)) push('targetPrice', '目标价与止损距离无法得出有效盈亏比，请检查输入量级');
          else target = tp;
        }
      }
    } else {
      var kp = readField(input.rr, '预期盈亏比', 'rr', errors);
      if (kp !== null) {
        if (!(kp > 0)) push('rr', '预期盈亏比应大于 0');
        else if (entry !== null && perShareRisk !== null) {
          target = entry + kp * perShareRisk;
          perShareReward = kp * perShareRisk;
          if (!isFinite(target) || !(target > entry) || !isFinite(perShareReward)) {
            push('rr', '目标价超出可计算范围，请检查输入量级'); target = null;
          } else rr = kp;
        }
      }
    }

    if (errors.length) return { ok: false, errors: errors };

    if (riskMode === 'pct') {
      riskAmount = capital * riskPct / 100;
      if (!isFinite(riskAmount) || !(riskAmount > 0)) return { ok: false, errors: [{ field: 'riskPct', message: '风险预算超出可计算范围，请检查输入量级' }] };
    } else {
      riskPct = riskAmount / capital * 100;
      if (!isFinite(riskPct) || !(riskPct > 0)) return { ok: false, errors: [{ field: 'riskAmount', message: '风险比例超出可计算范围，请检查输入量级' }] };
    }
    var budgetRatioPct = riskAmount / capital * 100;
    if (!isFinite(budgetRatioPct)) budgetRatioPct = null;

    var lotSize = Number(input.lotSize) === 1 ? 1 : 100;
    var rawRiskShares = riskAmount / perShareRisk;
    var rawAffordShares = capital / entry;
    if (!isFinite(rawRiskShares) || !isFinite(rawAffordShares)) return { ok: false, errors: [{ field: 'form', message: '计算结果超出可计算范围，请检查金额与价格量级' }] };
    var riskShares = floorToLot(rawRiskShares, lotSize);
    var affordShares = floorToLot(rawAffordShares, lotSize);
    var shares = Math.min(riskShares, affordShares);
    if (!isFinite(shares) || shares > 9007199254740991) return { ok: false, errors: [{ field: 'form', message: '计算结果超出可表示范围，请检查金额与价格量级' }] };

    var lots = shares / lotSize;
    var positionAmount = shares * entry;
    var weightPct = positionAmount / capital * 100;
    var actualRisk = shares * perShareRisk;
    var actualRiskPct = actualRisk / capital * 100;
    var budgetUsedPct = actualRisk / riskAmount * 100;
    var potentialProfit = shares * perShareReward;
    var positionReturnPct = perShareReward / entry * 100;
    var accountReturnPct = potentialProfit / capital * 100;
    var derived = [lots, positionAmount, weightPct, actualRisk, actualRiskPct, budgetUsedPct, potentialProfit, positionReturnPct, accountReturnPct];
    for (var di = 0; di < derived.length; di++) {
      if (!isFinite(derived[di])) return { ok: false, errors: [{ field: 'form', message: '计算结果超出可计算范围，请检查输入量级' }] };
    }

    var profile = PROFILES[input.profile] ? input.profile : 'balanced';
    var profileOver = riskPct > PROFILES[profile].pct + 1e-9;
    var budgetOver = riskAmount > capital * (1 + 1e-12);
    var withinBudget = actualRisk <= riskAmount + 1e-9 * Math.max(1, riskAmount);

    var binding;
    if (shares === 0 && riskShares === 0 && affordShares === 0) binding = 'both';
    else if (shares === 0) binding = riskShares === 0 ? 'budget' : 'capital';
    else binding = affordShares < riskShares ? 'capital' : 'budget';

    var lotName = lotSize === 100 ? '1 手（100 股）' : '1 股';
    var warnings = [];
    if (budgetOver) {
      warnings.push({ level: 'danger', text: '风险预算超限：单笔风险预算 ' + fmtMoney(riskAmount) + ' 已超过账户总资金 ' + fmtMoney(capital) + '（占资金 ' + (budgetRatioPct === null ? '超过 100%' : fmtPct(budgetRatioPct)) + '）。仓位已按可用资金上限约束，请降低风险预算。' });
    }
    if (profileOver) {
      warnings.push({ level: 'warn', text: '当前单笔风险比例 ' + fmtPct(riskPct) + ' 高于「' + PROFILES[profile].label + '」参考起点 ' + fmtPct(PROFILES[profile].pct) + '，已超出该风险偏好的参考预算。' });
    }
    if (!withinBudget) {
      warnings.push({ level: 'danger', text: '取整后的实际风险 ' + fmtMoney(actualRisk) + ' 高于风险预算 ' + fmtMoney(riskAmount) + '，请检查输入。' });
    }
    if (shares === 0) {
      if (riskShares === 0) {
        warnings.push({ level: 'warn', text: '不足' + (lotSize === 100 ? '一手' : ' 1 股') + '：按当前风险预算最多只能买 0 ' + (lotSize === 100 ? '手' : '股') + '。' + lotName + '的风险为 ' + fmtMoney(perShareRisk * lotSize) + '，当前风险预算为 ' + fmtMoney(riskAmount) + '。可提高风险预算或收紧止损。' });
      }
      if (affordShares === 0) {
        warnings.push({ level: 'warn', text: '资金不足' + (lotSize === 100 ? '一手' : ' 1 股') + '：' + lotName + '成本为 ' + fmtMoney(entry * lotSize) + '，当前账户总资金为 ' + fmtMoney(capital) + '。' });
      }
    } else if (binding === 'capital') {
      warnings.push({ level: 'info', text: '仓位受账户资金约束：按风险预算最多可买 ' + fmtShares(riskShares) + ' 股，但可用资金最多支持 ' + fmtShares(affordShares) + ' 股（未计费用）。' });
    } else if (riskShares === shares) {
      warnings.push({ level: 'info', text: '已按风险预算向下取整至' + (lotSize === 100 ? '整手' : '整数股') + '：最多 ' + fmtShares(shares) + ' 股；剩余风险预算不足以再增加 ' + (lotSize === 100 ? '1 手。' : '1 股。') });
    }
    warnings.push({ level: 'info', text: '未计佣金、印花税、过户费与滑点；实际可成交数量可能更少。' });

    return {
      ok: true, errors: [], capital: capital, riskMode: riskMode, riskPct: riskPct, riskAmount: riskAmount,
      profile: profile, entry: entry, stop: stop, stopPct: stopPct, perShareRisk: perShareRisk,
      target: target, rr: rr, perShareReward: perShareReward, lotSize: lotSize,
      riskShares: riskShares, affordShares: affordShares, shares: shares, lots: lots,
      positionAmount: positionAmount, weightPct: weightPct, actualRisk: actualRisk, actualRiskPct: actualRiskPct,
      budgetUsedPct: budgetUsedPct, potentialProfit: potentialProfit, positionReturnPct: positionReturnPct,
      accountReturnPct: accountReturnPct, binding: binding, budgetRatioPct: budgetRatioPct,
      budgetOver: budgetOver, withinBudget: withinBudget, profileOver: profileOver, warnings: warnings
    };
  }

  /* ---------- B. 出坑计算（对称价格投影示例） ---------- */

  function computePit(input) {
    input = input || {};
    var errors = [];
    function push(field, message) { errors.push({ field: field, message: message }); }

    var rim = readField(input.rim, '坑口价', 'rim', errors);
    if (rim !== null && !(rim > 0)) { push('rim', '坑口价应大于 0'); rim = null; }
    var bottom = readField(input.bottom, '坑底价', 'bottom', errors);
    if (bottom !== null && !(bottom > 0)) { push('bottom', '坑底价应大于 0'); bottom = null; }
    if (rim !== null && bottom !== null && !(rim > bottom)) push('rim', '坑口价应高于坑底价');
    var current = readField(input.current, '现价', 'current', errors);
    if (current !== null && !(current > 0)) { push('current', '现价应大于 0'); current = null; }
    if (errors.length) return { ok: false, errors: errors };

    var pitDepth = rim - bottom;
    var pitDepthPct = pitDepth / rim * 100;
    var target = rim + pitDepth;
    var upsidePerShare = target - current;
    var potentialProfitPct = upsidePerShare / current * 100;
    var riseToRimPct = (rim - current) / current * 100;
    var riseFromBottomToTargetPct = (target - bottom) / bottom * 100;
    var derived = [pitDepth, pitDepthPct, target, upsidePerShare, potentialProfitPct, riseToRimPct, riseFromBottomToTargetPct];
    for (var i = 0; i < derived.length; i++) {
      if (!isFinite(derived[i])) return { ok: false, errors: [{ field: 'form', message: '计算结果超出可计算范围，请检查输入量级' }] };
    }

    var eps = 1e-9 * Math.max(1, rim);
    var zoneText;
    if (current < bottom - eps) zoneText = '低于坑底';
    else if (Math.abs(current - bottom) <= eps) zoneText = '位于坑底';
    else if (current < rim - eps) zoneText = '坑底与坑口之间';
    else if (Math.abs(current - rim) <= eps) zoneText = '位于坑口';
    else if (current < target - eps) zoneText = '坑口与出坑目标之间';
    else if (Math.abs(current - target) <= eps) zoneText = '位于出坑目标';
    else zoneText = '出坑目标之上';

    var warnings = [];
    if (current < bottom - eps) warnings.push({ level: 'warn', text: '现价低于坑底价：输入可能不一致，请检查；公式仍按当前数值投影。' });
    else if (current >= target - eps) warnings.push({ level: 'warn', text: '现价已达到或高于出坑目标价，按公式计算的潜在利润率不为正。' });
    else if (current > rim + eps) warnings.push({ level: 'info', text: '现价已回到坑口上方，至出坑目标仍有 ' + fmtPct(potentialProfitPct, true) + ' 的理论空间。' });
    else if (current < rim - eps) warnings.push({ level: 'info', text: '现价仍在坑口下方：回到坑口需上涨 ' + fmtPct(riseToRimPct, true) + '，到出坑目标需上涨 ' + fmtPct(potentialProfitPct, true) + '。' });
    else warnings.push({ level: 'info', text: '现价正好位于坑口：到出坑目标的空间等于坑深占坑口的比例 ' + fmtPct(pitDepthPct) + '。' });
    warnings.push({ level: 'info', text: '公式是对称价格投影示例，不保证价格会到达目标价；未计交易成本与税费。' });

    return {
      ok: true, errors: [], rim: rim, bottom: bottom, current: current, pitDepth: pitDepth, pitDepthPct: pitDepthPct,
      target: target, upsidePerShare: upsidePerShare, potentialProfitPct: potentialProfitPct,
      riseToRimPct: riseToRimPct, riseFromBottomToTargetPct: riseFromBottomToTargetPct,
      zoneText: zoneText, warnings: warnings
    };
  }

  /* ---------- C. 利润回撤保护（本站公开口径，仅多头） ---------- */

  function computeProtect(input) {
    input = input || {};
    var errors = [];
    function push(field, message) { errors.push({ field: field, message: message }); }

    var buy = readField(input.buy, '买入价', 'buy', errors);
    if (buy !== null && !(buy > 0)) { push('buy', '买入价应大于 0'); buy = null; }
    var stop = readField(input.stop, '止损价', 'stop', errors);
    if (stop !== null) {
      if (!(stop > 0)) { push('stop', '止损价应大于 0'); stop = null; }
      else if (buy !== null && !(stop < buy)) { push('stop', '多头止损价应低于买入价'); stop = null; }
    }
    var high = readField(input.high, '最高价', 'high', errors);
    if (high !== null) {
      if (!(high > 0)) { push('high', '最高价应大于 0'); high = null; }
      else if (buy !== null && high < buy) { push('high', '最高价应不低于买入价'); high = null; }
    }

    var current = null;
    var rawCurrent = input.current;
    var currentEmpty = rawCurrent === null || rawCurrent === undefined || (typeof rawCurrent === 'string' && rawCurrent.trim() === '');
    if (!currentEmpty) {
      var cp = readField(rawCurrent, '当前价', 'current', errors);
      if (cp !== null) {
        if (!(cp > 0)) push('current', '当前价应大于 0');
        else if (high !== null && cp > high) push('current', '当前价不应高于最高价：请先将最高价更新为不低于当前价');
        else current = cp;
      }
    }

    var rrPreset = String(input.rrPreset === undefined ? '3' : input.rrPreset);
    var rr = null;
    if (!Object.prototype.hasOwnProperty.call(RR_PRESETS, rrPreset)) push('rrPreset', '请选择预期盈亏比档位');
    else if (rrPreset === 'custom') {
      var ck = readField(input.customRr, '自定义盈亏比', 'customRr', errors);
      if (ck !== null) { if (!(ck > 0)) push('customRr', '自定义盈亏比应大于 0'); else rr = ck; }
    } else rr = RR_PRESETS[rrPreset];

    var tol = readField(input.tol, '利润回撤容忍度', 'tol', errors);
    if (tol !== null && !(tol >= 0 && tol <= 100)) { push('tol', '利润回撤容忍度应在 0%–100% 之间'); tol = null; }
    if (errors.length) return { ok: false, errors: errors };

    var riskPerShare = buy - stop;
    var target = buy + rr * riskPerShare;
    var targetGainPerShare = rr * riskPerShare;
    var targetReturnPct = targetGainPerShare / buy * 100;
    var peakGainPerShare = high - buy;
    var peakGainPct = peakGainPerShare / buy * 100;
    var tolFrac = tol / 100;
    var protectPrice = high - peakGainPerShare * tolFrac;
    var givebackPerShare = high - protectPrice;
    var lockedPerShare = protectPrice - buy;
    var lockedPct = lockedPerShare / buy * 100;
    var lockedPer100 = lockedPerShare * 100;
    var protectDrawdownPct = givebackPerShare / high * 100;
    var targetProtectPrice = buy + (1 - tolFrac) * (target - buy);
    var targetGivebackPerShare = target - targetProtectPrice;
    var targetLockedPerShare = targetProtectPrice - buy;
    var targetLockedPct = targetLockedPerShare / buy * 100;
    var assumedAtHigh = current === null;
    var evalPrice = assumedAtHigh ? high : current;
    var currentGainPerShare = evalPrice - buy;
    var currentGainPct = currentGainPerShare / buy * 100;
    var currentDrawdownPct = (high - evalPrice) / high * 100;
    var distanceToProtectPerShare = evalPrice - protectPrice;
    var distanceToProtectPct = distanceToProtectPerShare / evalPrice * 100;
    var epsPrice = 1e-9 * Math.max(1, high);
    var triggered = evalPrice <= protectPrice + epsPrice;
    var belowStop = evalPrice <= stop + epsPrice;

    var derived = [riskPerShare, target, targetGainPerShare, targetReturnPct, peakGainPerShare, peakGainPct, protectPrice,
      givebackPerShare, lockedPerShare, lockedPct, lockedPer100, protectDrawdownPct, targetProtectPrice,
      targetGivebackPerShare, targetLockedPerShare, targetLockedPct, currentGainPerShare, currentGainPct,
      currentDrawdownPct, distanceToProtectPerShare, distanceToProtectPct];
    for (var i = 0; i < derived.length; i++) {
      if (!isFinite(derived[i])) return { ok: false, errors: [{ field: 'form', message: '计算结果超出可计算范围，请检查输入量级' }] };
    }

    var warnings = [];
    if (high === buy) warnings.push({ level: 'info', text: '最高价等于买入价：尚未产生浮盈，保护价等于买入价，锁定利润为 0。' });
    if (tol === 100) warnings.push({ level: 'info', text: '容忍 100% 回撤：保护价 = 买入价，全部浮盈都可能回吐，仅保护本金（未计费用）。' });
    else if (tol === 0) warnings.push({ level: 'info', text: '容忍 0% 回撤：保护价 = 最高价，任何回落都会触发保护。' });

    if (belowStop) {
      warnings.push({ level: 'danger', text: '当前评估价已不高于初始止损价 ' + fmtMoney(stop) + '：按初始止损口径应已离场，请检查输入与执行纪律。' });
    } else if (triggered) {
      if (assumedAtHigh) warnings.push({ level: 'warn', text: '未填当前价：按现价 = 最高价评估，现价恰好落在保护价上（常见于 0% 容忍或最高价 = 买入价）。' });
      else warnings.push({ level: 'warn', text: '当前价已触及或低于保护价：按本页规则视为保护已触发；实际成交可能因跳空、跌停或流动性不足低于保护价。' });
    } else if (assumedAtHigh) {
      warnings.push({ level: 'info', text: '未填当前价：按现价 = 最高价 ' + fmtMoney(high) + ' 评估，价格自最高价回撤 ' + fmtPct(protectDrawdownPct) + ' 时触及保护价。' });
    } else if (evalPrice < high) {
      warnings.push({ level: 'info', text: '当前价低于最高价但仍在保护价上方：距保护价还有 ' + fmtPct(distanceToProtectPct) + ' 缓冲（每股 ' + fmtMoney(distanceToProtectPerShare) + '）。' });
    }
    warnings.push({ level: 'info', text: '保护价是规则触发价，不保证在该价位成交；未计佣金、印花税、过户费与滑点。' });

    return {
      ok: true, errors: [], buy: buy, stop: stop, high: high, current: current, rrPreset: rrPreset, rr: rr, tolPct: tol,
      riskPerShare: riskPerShare, target: target, targetGainPerShare: targetGainPerShare, targetReturnPct: targetReturnPct,
      peakGainPerShare: peakGainPerShare, peakGainPct: peakGainPct, protectPrice: protectPrice,
      lockedPerShare: lockedPerShare, lockedPct: lockedPct, lockedPer100: lockedPer100,
      givebackPerShare: givebackPerShare, protectDrawdownPct: protectDrawdownPct,
      targetProtectPrice: targetProtectPrice, targetGivebackPerShare: targetGivebackPerShare,
      targetLockedPerShare: targetLockedPerShare, targetLockedPct: targetLockedPct,
      assumedAtHigh: assumedAtHigh, evalPrice: evalPrice, currentGainPerShare: currentGainPerShare, currentGainPct: currentGainPct,
      currentDrawdownPct: currentDrawdownPct, distanceToProtectPerShare: distanceToProtectPerShare,
      distanceToProtectPct: distanceToProtectPct, triggered: triggered, belowStop: belowStop, warnings: warnings
    };
  }

  function computeForTool(tool, inputs) {
    if (tool === 'position') return computePosition(inputs);
    if (tool === 'pit') return computePit(inputs);
    if (tool === 'protect') return computeProtect(inputs);
    return { ok: false, errors: [{ field: 'form', message: '未知的计算工具' }] };
  }

  /* ---------- 历史记录：规范化、描述、校验 ---------- */

  function sanitizeInputs(tool, raw) {
    var def = defaultInputs(tool);
    if (!def || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var out = {};
    var keys = Object.keys(def);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!Object.prototype.hasOwnProperty.call(raw, k)) return null;
      var v = raw[k];
      if (typeof v === 'number') { if (!isFinite(v)) return null; v = String(v); }
      if (typeof v !== 'string') return null;
      if (v.length > 64) return null;
      if (k === 'lotSize') {
        if (v !== '100' && v !== '1') return null;
        continue;
      }
      out[k] = v;
    }
    if (tool === 'position') {
      var lotNum = Number(raw.lotSize);
      if (lotNum !== 100 && lotNum !== 1) return null;
      out.lotSize = lotNum;
      if (!PROFILES[out.profile]) return null;
      if (out.riskMode !== 'pct' && out.riskMode !== 'amount') return null;
      if (out.stopMode !== 'price' && out.stopMode !== 'pct') return null;
      if (out.targetMode !== 'price' && out.targetMode !== 'rr') return null;
    } else if (tool === 'protect') {
      if (!Object.prototype.hasOwnProperty.call(RR_PRESETS, out.rrPreset)) return null;
    }
    return out;
  }

  function describeRecord(tool, inputs, res) {
    if (tool === 'position') {
      return {
        title: '开仓 · 建议买入 ' + fmtShares(res.shares) + ' 股',
        summary: fmtMoney(res.positionAmount) + ' 仓位（账户 ' + fmtPct(res.weightPct) + '）· 风险 ' + fmtMoney(res.actualRisk) + '（账户 ' + fmtPct(res.actualRiskPct) + '）· 盈亏比 ' + fmtRatio(res.rr)
      };
    }
    if (tool === 'pit') {
      return {
        title: '出坑 · 目标价 ' + fmtMoney(res.target),
        summary: '坑深 ' + fmtPct(res.pitDepthPct) + ' · 现价至目标潜在利润 ' + fmtPct(res.potentialProfitPct, true) + ' · 回到坑口需涨 ' + fmtPct(res.riseToRimPct, true)
      };
    }
    if (tool === 'protect') {
      return {
        title: '回撤保护 · 保护价 ' + fmtMoney(res.protectPrice),
        summary: '锁定利润 ' + fmtMoneySigned(res.lockedPerShare) + '/股（' + fmtPct(res.lockedPct, true) + '）· 盈亏比 ' + fmtRatio(res.rr) + ' · 回撤容忍 ' + fmtPct(res.tolPct) + ' · 最高价 ' + fmtMoney(res.high)
      };
    }
    return { title: '', summary: '' };
  }

  function sanitizeRecord(rec) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
    if (typeof rec.id !== 'string' || !rec.id || rec.id.length > 80) return null;
    if (TOOL_ORDER.indexOf(rec.tool) === -1) return null;
    var inputs = sanitizeInputs(rec.tool, rec.inputs);
    if (!inputs) return null;
    var res = computeForTool(rec.tool, inputs);
    if (!res || !res.ok) return null;
    var desc = describeRecord(rec.tool, inputs, res);
    var title = (typeof rec.title === 'string' && rec.title) ? rec.title.slice(0, 160) : desc.title;
    var summary = (typeof rec.summary === 'string' && rec.summary) ? rec.summary.slice(0, 320) : desc.summary;
    var savedAt = '1970-01-01T00:00:00.000Z';
    if (typeof rec.savedAt === 'string' && !isNaN(Date.parse(rec.savedAt))) savedAt = rec.savedAt.slice(0, 40);
    return { id: rec.id.slice(0, 80), tool: rec.tool, savedAt: savedAt, title: title, summary: summary, inputs: inputs };
  }

  var api = {
    HISTORY_KEY: HISTORY_KEY, HISTORY_LIMIT: HISTORY_LIMIT, PROFILES: PROFILES, PROFILE_ORDER: PROFILE_ORDER,
    RR_PRESETS: RR_PRESETS, TOOL_ORDER: TOOL_ORDER, TOOL_LABELS: TOOL_LABELS,
    parseNumber: parseNumber, floorToLot: floorToLot, trimFixed: trimFixed,
    fmtNumber: fmtNumber, fmtMoney: fmtMoney, fmtMoneySigned: fmtMoneySigned, fmtPct: fmtPct,
    fmtRatio: fmtRatio, fmtShares: fmtShares,
    defaultPosition: defaultPosition, defaultPit: defaultPit, defaultProtect: defaultProtect, defaultInputs: defaultInputs,
    computePosition: computePosition, computePit: computePit, computeProtect: computeProtect, computeForTool: computeForTool,
    sanitizeInputs: sanitizeInputs, describeRecord: describeRecord, sanitizeRecord: sanitizeRecord
  };
  root.SolarCalc = api;

  /* ================= UI（仅在浏览器且页面存在时初始化） ================= */

  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (!document.getElementById('calc-main')) return;

  function $(id) { return document.getElementById(id); }
  function setText(id, text) { var el = $(id); if (el) el.textContent = text; }
  function clearChildren(el) { if (!el) return; while (el.firstChild) el.removeChild(el.firstChild); }
  function copyInputs(obj) {
    var out = {};
    Object.keys(obj).forEach(function (k) { out[k] = obj[k]; });
    return out;
  }

  var state = {
    activeTool: 'position',
    position: defaultPosition(),
    pit: defaultPit(),
    protect: defaultProtect()
  };
  var history = [];

  var POSITION_INPUTS = {
    capital: $('a-capital'), riskPct: $('a-risk-pct'), riskAmount: $('a-risk-amount'), entry: $('a-entry'),
    stopPrice: $('a-stop-price'), stopPct: $('a-stop-pct'), targetPrice: $('a-target-price'), rr: $('a-rr-input')
  };
  var PIT_INPUTS = { rim: $('b-rim'), bottom: $('b-bottom'), current: $('b-current') };
  var PROTECT_INPUTS = {
    buy: $('c-buy'), stop: $('c-stop'), high: $('c-high'), current: $('c-current'),
    customRr: $('c-custom-rr'), tol: $('c-tol')
  };
  var LOT_SELECT = $('a-lot');
  var FIELD_ELEMENTS = {
    position: {
      capital: $('a-capital'), riskPct: $('a-risk-pct'), riskAmount: $('a-risk-amount'), entry: $('a-entry'),
      stopPrice: $('a-stop-price'), stopPct: $('a-stop-pct'), targetPrice: $('a-target-price'), rr: $('a-rr-input')
    },
    pit: { rim: $('b-rim'), bottom: $('b-bottom'), current: $('b-current') },
    protect: {
      buy: $('c-buy'), stop: $('c-stop'), high: $('c-high'), current: $('c-current'),
      customRr: $('c-custom-rr'), tol: $('c-tol')
    }
  };

  function setInputValue(el, v) { if (el && el.value !== v) el.value = v; }

  function writePositionInputs() {
    var s = state.position;
    Object.keys(POSITION_INPUTS).forEach(function (f) { setInputValue(POSITION_INPUTS[f], s[f]); });
    LOT_SELECT.value = String(s.lotSize);
  }
  function writePitInputs() {
    var s = state.pit;
    Object.keys(PIT_INPUTS).forEach(function (f) { setInputValue(PIT_INPUTS[f], s[f]); });
  }
  function writeProtectInputs() {
    var s = state.protect;
    Object.keys(PROTECT_INPUTS).forEach(function (f) { setInputValue(PROTECT_INPUTS[f], s[f]); });
    $('c-custom-wrap').hidden = s.rrPreset !== 'custom';
  }

  function markInvalid(tool, errors) {
    var map = FIELD_ELEMENTS[tool];
    Object.keys(map).forEach(function (f) { if (map[f]) map[f].removeAttribute('aria-invalid'); });
    (errors || []).forEach(function (e) { if (map[e.field]) map[e.field].setAttribute('aria-invalid', 'true'); });
  }

  function renderErrors(id, errors) {
    var el = $(id);
    if (!el) return;
    clearChildren(el);
    if (!errors || !errors.length) { el.hidden = true; return; }
    var strong = document.createElement('strong'); strong.textContent = '请修正以下输入';
    var ul = document.createElement('ul');
    errors.forEach(function (e) { var li = document.createElement('li'); li.textContent = e.message; ul.appendChild(li); });
    el.appendChild(strong); el.appendChild(ul); el.hidden = false;
  }

  function renderNotes(id, warnings) {
    var el = $(id);
    if (!el) return;
    clearChildren(el);
    (warnings || []).forEach(function (w) {
      var li = document.createElement('li');
      li.className = 'note note-' + (w.level || 'info');
      li.textContent = w.text;
      el.appendChild(li);
    });
  }

  function setChip(id, tone, text) {
    var el = $(id);
    if (!el) return;
    el.textContent = text;
    el.className = 'status-chip' + (tone ? ' ' + tone : '');
  }

  function setBar(id, pct) {
    var el = $(id);
    if (!el) return;
    var v = (typeof pct === 'number' && isFinite(pct)) ? Math.max(0, Math.min(100, pct)) : 0;
    el.style.width = v.toFixed(2) + '%';
    var track = el.parentNode;
    if (track && track.getAttribute && track.getAttribute('role') === 'progressbar') track.setAttribute('aria-valuenow', String(Math.round(v * 100) / 100));
  }

  function setSeg(id, pct) {
    var el = $(id);
    if (!el) return;
    var v = (typeof pct === 'number' && isFinite(pct)) ? Math.max(0, Math.min(100, pct)) : 0;
    el.style.width = v.toFixed(2) + '%';
  }

  /* ---------- 联动辅助：只更新“被推导的另一栏”，不覆盖用户正在编辑的栏位 ---------- */

  function calcStopRisk() {
    var s = state.position;
    var e = parseNumber(s.entry);
    if (!e.ok || !(e.value > 0)) return null;
    if (s.stopMode === 'pct') {
      var sp = parseNumber(s.stopPct);
      if (!sp.ok) return null;
      var r = e.value * sp.value / 100;
      return isFinite(r) ? r : null;
    }
    var st = parseNumber(s.stopPrice);
    if (!st.ok) return null;
    var r2 = e.value - st.value;
    return isFinite(r2) ? r2 : null;
  }

  function syncRiskFromPct() {
    var s = state.position;
    var c = parseNumber(s.capital), p = parseNumber(s.riskPct);
    if (!c.ok || !p.ok) return;
    var a = c.value * p.value / 100;
    if (!isFinite(a)) return;
    s.riskAmount = trimFixed(a, 2);
    setInputValue(POSITION_INPUTS.riskAmount, s.riskAmount);
  }
  function syncRiskFromAmount() {
    var s = state.position;
    var c = parseNumber(s.capital), a = parseNumber(s.riskAmount);
    if (!c.ok || !a.ok || c.value === 0) return;
    var p = a.value / c.value * 100;
    if (!isFinite(p)) return;
    s.riskPct = trimFixed(p, 4);
    setInputValue(POSITION_INPUTS.riskPct, s.riskPct);
  }
  function syncStopFromPrice() {
    var s = state.position;
    var e = parseNumber(s.entry), st = parseNumber(s.stopPrice);
    if (!e.ok || !(e.value > 0) || !st.ok) return;
    var p = (e.value - st.value) / e.value * 100;
    if (!isFinite(p)) return;
    s.stopPct = trimFixed(p, 4);
    setInputValue(POSITION_INPUTS.stopPct, s.stopPct);
  }
  function syncStopFromPct() {
    var s = state.position;
    var e = parseNumber(s.entry), sp = parseNumber(s.stopPct);
    if (!e.ok || !sp.ok) return;
    var st = e.value * (1 - sp.value / 100);
    if (!isFinite(st)) return;
    s.stopPrice = trimFixed(st, 4);
    setInputValue(POSITION_INPUTS.stopPrice, s.stopPrice);
  }
  function syncRrFromTarget() {
    var s = state.position;
    var e = parseNumber(s.entry), t = parseNumber(s.targetPrice), r = calcStopRisk();
    if (!e.ok || !t.ok || r === null || r === 0) return;
    var k = (t.value - e.value) / r;
    if (!isFinite(k)) return;
    s.rr = trimFixed(k, 4);
    setInputValue(POSITION_INPUTS.rr, s.rr);
  }
  function syncTargetFromRr() {
    var s = state.position;
    var e = parseNumber(s.entry), r = calcStopRisk(), k = parseNumber(s.rr);
    if (!e.ok || r === null || !k.ok) return;
    var t = e.value + k.value * r;
    if (!isFinite(t)) return;
    s.targetPrice = trimFixed(t, 4);
    setInputValue(POSITION_INPUTS.targetPrice, s.targetPrice);
  }
  function syncTarget() {
    if (state.position.targetMode === 'rr') syncTargetFromRr(); else syncRrFromTarget();
  }

  function onPositionInput(field) {
    var s = state.position;
    s[field] = POSITION_INPUTS[field].value;
    if (field === 'riskPct') { s.riskMode = 'pct'; syncRiskFromPct(); }
    else if (field === 'riskAmount') { s.riskMode = 'amount'; syncRiskFromAmount(); }
    else if (field === 'capital') { if (s.riskMode === 'pct') syncRiskFromPct(); else syncRiskFromAmount(); }
    else if (field === 'stopPct') { s.stopMode = 'pct'; syncStopFromPct(); syncTarget(); }
    else if (field === 'stopPrice') { s.stopMode = 'price'; syncStopFromPrice(); syncTarget(); }
    else if (field === 'entry') {
      if (s.stopMode === 'pct') syncStopFromPct(); else syncStopFromPrice();
      syncTarget();
    }
    else if (field === 'targetPrice') { s.targetMode = 'price'; syncRrFromTarget(); }
    else if (field === 'rr') { s.targetMode = 'rr'; syncTargetFromRr(); }
    renderPosition();
  }

  /* ---------- 渲染：A 开仓 ---------- */

  var POSITION_OUTPUT_IDS = ['a-shares', 'a-lots', 'a-position', 'a-weight', 'a-weight-text', 'a-budget-used-text',
    'a-per-risk', 'a-actual-risk', 'a-actual-risk-pct', 'a-budget', 'a-out-rr', 'a-target-line',
    'a-potential-profit', 'a-position-return', 'a-account-return'];

  function blankPosition() {
    POSITION_OUTPUT_IDS.forEach(function (id) { setText(id, '—'); });
    setChip('a-budget-chip', '', '—');
    setBar('a-weight-bar', 0);
    setBar('a-budget-bar', 0);
    renderNotes('a-notes', []);
  }

  function renderPosition() {
    var s = state.position;
    var res = api.computePosition(s);
    var prof = PROFILES[s.profile] || PROFILES.balanced;
    Array.prototype.forEach.call(document.querySelectorAll('.profile-btn'), function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-profile') === prof.key ? 'true' : 'false');
    });
    var hint = '参考起点：单笔风险 ' + fmtPct(prof.pct) + '。' + prof.note;
    if (res.ok) hint += (res.profileOver ? ' 当前 ' + fmtPct(res.riskPct) + '，已高于该参考起点。' : ' 当前 ' + fmtPct(res.riskPct) + '，未超过该参考起点。');
    setText('a-profile-hint', hint + ' 只是粗略的研究起点，不是对个人风险承受能力的测量。');

    if (!res.ok) {
      markInvalid('position', res.errors);
      renderErrors('a-errors', res.errors);
      blankPosition();
      return;
    }
    markInvalid('position', []);
    renderErrors('a-errors', []);

    setText('a-shares', fmtShares(res.shares));
    setText('a-lots', res.lotSize === 100 ? ('= ' + fmtShares(res.lots) + ' 手 · 每手 100 股') : '= ' + fmtShares(res.shares) + ' 股 · 按 1 股口径');
    setText('a-position', fmtMoney(res.positionAmount));
    setText('a-weight', fmtPct(res.weightPct));
    setText('a-weight-text', fmtPct(res.weightPct));
    setText('a-budget-used-text', fmtPct(res.budgetUsedPct));
    setBar('a-weight-bar', res.weightPct);
    setBar('a-budget-bar', res.budgetUsedPct);
    setText('a-per-risk', fmtMoney(res.perShareRisk));
    setText('a-actual-risk', fmtMoney(res.actualRisk));
    setText('a-actual-risk-pct', fmtPct(res.actualRiskPct));
    setText('a-budget', fmtMoney(res.riskAmount) + '（' + fmtPct(res.riskPct) + '）');
    setText('a-out-rr', fmtRatio(res.rr));
    setText('a-target-line', fmtMoney(res.target) + ' / ' + fmtMoneySigned(res.perShareReward));
    setText('a-potential-profit', fmtMoney(res.potentialProfit));
    setText('a-position-return', fmtPct(res.positionReturnPct, true));
    setText('a-account-return', fmtPct(res.accountReturnPct, true));

    var chipText, chipTone;
    if (res.budgetOver) { chipText = '预算超限'; chipTone = 'danger'; }
    else if (res.shares === 0) { chipText = res.lotSize === 100 ? '不足一手' : '不足 1 股'; chipTone = 'warn'; }
    else if (res.profileOver) { chipText = '高于参考起点'; chipTone = 'warn'; }
    else { chipText = '预算内'; chipTone = 'ok'; }
    setChip('a-budget-chip', chipTone, chipText);
    renderNotes('a-notes', res.warnings);
  }

  /* ---------- 渲染：B 出坑 ---------- */

  var PIT_OUTPUT_IDS = ['b-target', 'b-depth', 'b-depth-pct', 'b-profit-pct', 'b-upside', 'b-rise-rim-pct',
    'b-from-bottom-pct', 'b-strip-bottom', 'b-strip-rim', 'b-strip-target', 'b-zone-text'];

  function renderPit() {
    var res = api.computePit(state.pit);
    if (!res.ok) {
      markInvalid('pit', res.errors);
      renderErrors('b-errors', res.errors);
      PIT_OUTPUT_IDS.forEach(function (id) { setText(id, '—'); });
      renderNotes('b-notes', []);
      return;
    }
    markInvalid('pit', []);
    renderErrors('b-errors', []);
    setText('b-target', fmtMoney(res.target));
    setText('b-depth', fmtMoney(res.pitDepth));
    setText('b-depth-pct', fmtPct(res.pitDepthPct));
    setText('b-profit-pct', fmtPct(res.potentialProfitPct, true));
    setText('b-upside', fmtMoneySigned(res.upsidePerShare));
    setText('b-rise-rim-pct', fmtPct(res.riseToRimPct, true));
    setText('b-from-bottom-pct', fmtPct(res.riseFromBottomToTargetPct, true));
    setText('b-strip-bottom', fmtMoney(res.bottom));
    setText('b-strip-rim', fmtMoney(res.rim));
    setText('b-strip-target', fmtMoney(res.target));
    setText('b-zone-text', res.zoneText);
    renderNotes('b-notes', res.warnings);
  }

  /* ---------- 渲染：C 利润回撤保护 ---------- */

  var PROTECT_OUTPUT_IDS = ['c-protect', 'c-locked', 'c-locked-pct', 'c-locked-100', 'c-r', 'c-target', 'c-peak-gain',
    'c-giveback', 'c-protect-dd', 'c-hold-result', 'c-current-mode', 'c-current-gain', 'c-current-distance',
    'c-current-dd', 'c-target-2', 'c-target-protect', 'c-target-locked', 'c-target-giveback'];

  function blankProtect() {
    PROTECT_OUTPUT_IDS.forEach(function (id) { setText(id, '—'); });
    setChip('c-status', '', '—');
    setSeg('c-seg-risk', 0); setSeg('c-seg-lock', 0); setSeg('c-seg-give', 0);
    renderNotes('c-notes', []);
  }

  function renderProtect() {
    var s = state.protect;
    Array.prototype.forEach.call(document.querySelectorAll('.rr-btn'), function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-rr') === s.rrPreset ? 'true' : 'false');
    });
    $('c-custom-wrap').hidden = s.rrPreset !== 'custom';
    var res = api.computeProtect(s);
    if (!res.ok) {
      markInvalid('protect', res.errors);
      renderErrors('c-errors', res.errors);
      blankProtect();
      return;
    }
    markInvalid('protect', []);
    renderErrors('c-errors', []);

    setText('c-protect', fmtMoney(res.protectPrice));
    setText('c-locked', fmtMoneySigned(res.lockedPerShare));
    setText('c-locked-pct', '锁定收益率 ' + fmtPct(res.lockedPct, true));
    setText('c-locked-100', fmtMoneySigned(res.lockedPer100));
    setText('c-r', fmtMoney(res.riskPerShare));
    setText('c-target', fmtMoney(res.target) + '（' + fmtRatio(res.rr) + '）');
    setText('c-peak-gain', fmtMoneySigned(res.peakGainPerShare) + '（' + fmtPct(res.peakGainPct, true) + '）');
    setText('c-giveback', fmtMoney(res.givebackPerShare) + '（最高浮盈的 ' + fmtPct(res.tolPct) + '）');
    setText('c-protect-dd', fmtPct(res.protectDrawdownPct));
    setText('c-hold-result', fmtMoneySigned(res.lockedPerShare) + ' / 股（' + fmtPct(res.lockedPct, true) + '）');
    setText('c-current-mode', res.assumedAtHigh ? ('未填当前价 · 按最高价 ' + fmtMoney(res.high) + ' 评估') : ('按当前价 ' + fmtMoney(res.current) + ' 评估'));
    setText('c-current-gain', fmtMoneySigned(res.currentGainPerShare) + '（' + fmtPct(res.currentGainPct, true) + '）');
    setText('c-current-distance', res.triggered ? ('已触及/低于保护价（' + fmtMoneySigned(res.distanceToProtectPerShare) + ' / 股）') : ('还有 ' + fmtMoney(res.distanceToProtectPerShare) + '（' + fmtPct(res.distanceToProtectPct) + ' 缓冲）'));
    setText('c-current-dd', fmtPct(res.currentDrawdownPct));
    setText('c-target-2', fmtMoney(res.target) + '（' + fmtRatio(res.rr) + '）');
    setText('c-target-protect', fmtMoney(res.targetProtectPrice));
    setText('c-target-locked', fmtMoneySigned(res.targetLockedPerShare) + '（' + fmtPct(res.targetLockedPct, true) + '）');
    setText('c-target-giveback', fmtMoney(res.targetGivebackPerShare));

    if (res.belowStop) setChip('c-status', 'danger', '已低于初始止损');
    else if (res.triggered) setChip('c-status', 'warn', '保护已触发');
    else setChip('c-status', 'ok', '保护未触发');

    var span = res.high - res.stop;
    var riskW = span > 0 ? (res.buy - res.stop) / span * 100 : 0;
    var lockW = span > 0 ? Math.max(0, res.protectPrice - res.buy) / span * 100 : 0;
    var giveW = span > 0 ? Math.max(0, res.high - res.protectPrice) / span * 100 : 0;
    setSeg('c-seg-risk', riskW); setSeg('c-seg-lock', lockW); setSeg('c-seg-give', giveW);
    renderNotes('c-notes', res.warnings);
  }

  /* ---------- 历史记录：读写与渲染 ---------- */

  function getStore() { try { return window.localStorage; } catch (e) { return null; } }
  function storeWrite(list) {
    var st = getStore();
    if (!st) return false;
    try { st.setItem(HISTORY_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
  }
  function loadHistory() {
    var st = getStore();
    if (!st) return { list: [], status: '' };
    var raw;
    try { raw = st.getItem(HISTORY_KEY); } catch (e) { return { list: [], status: '读取本地历史记录失败，已按空记录继续。' }; }
    if (raw === null) return { list: [], status: '' };
    var arr;
    try { arr = JSON.parse(raw); } catch (e) { storeWrite([]); return { list: [], status: '本地历史记录数据损坏，已重置为空记录。' }; }
    if (!Array.isArray(arr)) { storeWrite([]); return { list: [], status: '本地历史记录格式异常，已重置为空记录。' }; }
    var clean = [], dropped = 0;
    for (var i = 0; i < arr.length; i++) {
      var rec = sanitizeRecord(arr[i]);
      if (!rec) { dropped++; continue; }
      if (clean.length < HISTORY_LIMIT) clean.push(rec); else dropped++;
    }
    if (dropped > 0 || clean.length !== arr.length) storeWrite(clean);
    return { list: clean, status: dropped > 0 ? ('已忽略 ' + dropped + ' 条无效或超限的历史记录。') : '' };
  }

  function formatTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    function pad(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function setHistoryStatus(text) { setText('history-status', text || ''); }

  function renderHistory() {
    var list = $('history-list');
    clearChildren(list);
    $('history-empty').hidden = history.length > 0;
    $('history-count').textContent = history.length + ' / ' + HISTORY_LIMIT;
    $('history-clear').disabled = history.length === 0;
    history.forEach(function (rec) {
      var item = document.createElement('article');
      item.className = 'history-item';
      item.setAttribute('data-id', rec.id);
      var main = document.createElement('div'); main.className = 'history-main';
      var top = document.createElement('div'); top.className = 'history-top';
      var badge = document.createElement('span'); badge.className = 'hist-badge badge-' + rec.tool; badge.textContent = TOOL_LABELS[rec.tool] || rec.tool;
      var time = document.createElement('time'); time.dateTime = rec.savedAt; time.textContent = formatTime(rec.savedAt);
      top.appendChild(badge); top.appendChild(time);
      var h3 = document.createElement('h3'); h3.textContent = rec.title;
      var p = document.createElement('p'); p.className = 'history-summary'; p.textContent = rec.summary;
      main.appendChild(top); main.appendChild(h3); main.appendChild(p);
      var actions = document.createElement('div'); actions.className = 'history-actions';
      var loadBtn = document.createElement('button'); loadBtn.type = 'button'; loadBtn.className = 'btn btn-ghost btn-small'; loadBtn.setAttribute('data-action', 'load'); loadBtn.textContent = '加载'; loadBtn.setAttribute('aria-label', '加载记录：' + rec.title);
      var delBtn = document.createElement('button'); delBtn.type = 'button'; delBtn.className = 'btn btn-ghost btn-small btn-danger-ghost'; delBtn.setAttribute('data-action', 'delete'); delBtn.textContent = '删除'; delBtn.setAttribute('aria-label', '删除记录：' + rec.title);
      actions.appendChild(loadBtn); actions.appendChild(delBtn);
      item.appendChild(main); item.appendChild(actions);
      list.appendChild(item);
    });
  }

  function saveCurrent(tool) {
    var res = api.computeForTool(tool, state[tool]);
    if (!res.ok) { setHistoryStatus('当前输入有误，请先修正错误再保存。'); return; }
    var inputs = api.sanitizeInputs(tool, state[tool]);
    if (!inputs) { setHistoryStatus('当前参数无法保存，请检查输入。'); return; }
    var cleanRes = api.computeForTool(tool, inputs);
    if (!cleanRes.ok) { setHistoryStatus('当前输入有误，请先修正错误再保存。'); return; }
    var desc = api.describeRecord(tool, inputs, cleanRes);
    var rec = {
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      tool: tool, savedAt: new Date().toISOString(), title: desc.title, summary: desc.summary, inputs: inputs
    };
    history.unshift(rec);
    if (history.length > HISTORY_LIMIT) history = history.slice(0, HISTORY_LIMIT);
    var saved = storeWrite(history);
    renderHistory();
    setHistoryStatus(saved ? ('已保存：' + desc.title + '。记录只保存在当前浏览器。') : '浏览器本地存储不可用或写入失败；本次记录仅保留在当前页面，刷新后会丢失。');
  }

  function loadRecord(id) {
    var rec = null;
    for (var i = 0; i < history.length; i++) { if (history[i].id === id) { rec = history[i]; break; } }
    if (!rec) { setHistoryStatus('未找到该记录，可能已被删除。'); return; }
    if (rec.tool === 'position') { state.position = copyInputs(rec.inputs); writePositionInputs(); renderPosition(); }
    else if (rec.tool === 'pit') { state.pit = copyInputs(rec.inputs); writePitInputs(); renderPit(); }
    else if (rec.tool === 'protect') { state.protect = copyInputs(rec.inputs); writeProtectInputs(); renderProtect(); }
    setActiveTool(rec.tool);
    setHistoryStatus('已加载记录：' + rec.title + '。');
  }

  function deleteRecord(id) {
    var before = history.length;
    history = history.filter(function (r) { return r.id !== id; });
    if (history.length === before) return;
    var saved = storeWrite(history);
    renderHistory();
    setHistoryStatus(saved ? '已删除一条本地记录。' : '已从当前页面删除；浏览器本地存储写入失败。');
  }

  function clearHistory() {
    history = [];
    var saved = storeWrite(history);
    renderHistory();
    setHistoryStatus(saved ? '已清空全部本地历史记录。' : '已清空当前页面记录；浏览器本地存储写入失败。');
  }

  /* ---------- 事件绑定 ---------- */

  function setActiveTool(tool, opts) {
    if (TOOL_ORDER.indexOf(tool) === -1) return;
    state.activeTool = tool;
    TOOL_ORDER.forEach(function (t) {
      var tab = $('tab-' + t), panel = $('panel-' + t);
      var on = t === tool;
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
      tab.classList.toggle('is-active', on);
      panel.hidden = !on;
    });
    if (opts && opts.focusTab) $('tab-' + tool).focus();
  }

  function bindTabs() {
    var tabs = $('calc-tabs');
    tabs.addEventListener('click', function (ev) {
      var t = ev.target;
      while (t && t !== tabs && !(t.getAttribute && t.getAttribute('data-tool'))) t = t.parentNode;
      if (!t || t === tabs) return;
      setActiveTool(t.getAttribute('data-tool'));
    });
    tabs.addEventListener('keydown', function (ev) {
      var idx = TOOL_ORDER.indexOf(state.activeTool);
      var next = null;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = (idx + 1) % TOOL_ORDER.length;
      else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = (idx + TOOL_ORDER.length - 1) % TOOL_ORDER.length;
      else if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = TOOL_ORDER.length - 1;
      if (next === null) return;
      ev.preventDefault();
      setActiveTool(TOOL_ORDER[next], { focusTab: true });
    });
  }

  function bindPositionEvents() {
    Object.keys(POSITION_INPUTS).forEach(function (field) {
      POSITION_INPUTS[field].addEventListener('input', function () { onPositionInput(field); });
    });
    LOT_SELECT.addEventListener('change', function () {
      state.position.lotSize = Number(LOT_SELECT.value) === 1 ? 1 : 100;
      renderPosition();
    });
    Array.prototype.forEach.call(document.querySelectorAll('.profile-btn'), function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-profile');
        if (!PROFILES[key]) return;
        var s = state.position;
        s.profile = key; s.riskMode = 'pct'; s.riskPct = String(PROFILES[key].pct);
        POSITION_INPUTS.riskPct.value = s.riskPct;
        syncRiskFromPct();
        renderPosition();
      });
    });
    $('a-save').addEventListener('click', function () { saveCurrent('position'); });
    $('a-reset').addEventListener('click', function () {
      state.position = defaultPosition(); writePositionInputs(); renderPosition();
      setHistoryStatus('');
    });
  }

  function bindPitEvents() {
    Object.keys(PIT_INPUTS).forEach(function (field) {
      PIT_INPUTS[field].addEventListener('input', function () { state.pit[field] = PIT_INPUTS[field].value; renderPit(); });
    });
    $('b-save').addEventListener('click', function () { saveCurrent('pit'); });
    $('b-reset').addEventListener('click', function () {
      state.pit = defaultPit(); writePitInputs(); renderPit();
      setHistoryStatus('');
    });
  }

  function bindProtectEvents() {
    Object.keys(PROTECT_INPUTS).forEach(function (field) {
      PROTECT_INPUTS[field].addEventListener('input', function () {
        state.protect[field] = PROTECT_INPUTS[field].value;
        renderProtect();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.rr-btn'), function (btn) {
      btn.addEventListener('click', function () {
        var preset = btn.getAttribute('data-rr');
        if (!Object.prototype.hasOwnProperty.call(RR_PRESETS, preset)) return;
        state.protect.rrPreset = preset;
        renderProtect();
        if (preset === 'custom') { try { PROTECT_INPUTS.customRr.focus(); } catch (e) {} }
      });
    });
    $('c-save').addEventListener('click', function () { saveCurrent('protect'); });
    $('c-reset').addEventListener('click', function () {
      state.protect = defaultProtect(); writeProtectInputs(); renderProtect();
      setHistoryStatus('');
    });
  }

  function bindHistoryEvents() {
    $('history-list').addEventListener('click', function (ev) {
      var btn = ev.target;
      while (btn && btn !== this && !(btn.getAttribute && btn.getAttribute('data-action'))) btn = btn.parentNode;
      if (!btn || btn === this) return;
      var action = btn.getAttribute('data-action');
      var item = btn;
      while (item && !(item.classList && item.classList.contains('history-item'))) item = item.parentNode;
      if (!item) return;
      var id = item.getAttribute('data-id');
      if (action === 'load') loadRecord(id);
      else if (action === 'delete') deleteRecord(id);
    });
    $('history-clear').addEventListener('click', clearHistory);
  }

  function boot() {
    writePositionInputs();
    writePitInputs();
    writeProtectInputs();
    bindTabs();
    bindPositionEvents();
    bindPitEvents();
    bindProtectEvents();
    bindHistoryEvents();
    var loaded = loadHistory();
    history = loaded.list;
    renderHistory();
    if (loaded.status) setHistoryStatus(loaded.status);
    setActiveTool('position');
    renderPosition();
    renderPit();
    renderProtect();
    document.documentElement.setAttribute('data-calc-ready', '1');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})(typeof window !== 'undefined' ? window : globalThis);
