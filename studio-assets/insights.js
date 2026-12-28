/* 小太阳研究台 · 板块洞察
 * Dependency-free renderer for the recorded market board snapshots.
 * Prices, volumes and AMV lines are displayed as captured; nothing is simulated.
 */
(function () {
  'use strict';

  const DATA = window.__SOLAR_INSIGHTS__;
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const FINITE = (v) => typeof v === 'number' && Number.isFinite(v);
  const FONT_SANS = '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif';
  const FONT_NUM = '"Bahnschrift", "DIN Alternate", Consolas, monospace';
  const STORAGE_KEY = 'solar.studio.theme';

  if (!DATA || !DATA.modes || !DATA.market) {
    const empty = $('chart-empty');
    if (empty) {
      empty.hidden = false;
      empty.textContent = '板块数据档案尚未载入。';
    }
    return;
  }

  let toastTimer = 0;
  function toast(message) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { el.hidden = true; }, 2600);
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------- formatting ---------- */
  function cleanZero(v, digits) {
    const n = Number(Number(v).toFixed(digits));
    return Object.is(n, -0) ? 0 : n;
  }
  function plain(value, digits = 2) {
    if (!FINITE(value)) return '—';
    return cleanZero(value, digits).toFixed(digits).replace('-', '−');
  }
  function signed(value, digits = 2) {
    if (!FINITE(value)) return '—';
    const n = cleanZero(value, digits);
    const s = Math.abs(n).toFixed(digits);
    if (n > 0) return '+' + s;
    if (n < 0) return '−' + s;
    return s;
  }
  function tone(value) {
    return FINITE(value) && value > 0 ? 'is-up' : FINITE(value) && value < 0 ? 'is-down' : 'is-flat';
  }
  function setTone(el, value) {
    if (!el) return;
    el.classList.remove('is-up', 'is-down', 'is-flat');
    el.classList.add(tone(value));
  }
  function shortDate(value) {
    return typeof value === 'string' && value.length >= 10 ? value.slice(5, 10) : String(value || '—');
  }
  function clamp(value, lo, hi) {
    return Math.min(hi, Math.max(lo, value));
  }

  /* ---------- state ---------- */
  const state = {
    mode: 'industry',
    filter: 'tracking',
    range: 30,
    factor: 'pricePower',
    factorDir: -1,
    sortKey: 'gain',
    sortDir: -1,
    query: '',
    hover: null,
    boardByMode: {}
  };
  Object.keys(DATA.modes).forEach((name) => { state.boardByMode[name] = DATA.modes[name].defaultKey; });
  if (!DATA.modes[state.mode]) state.mode = Object.keys(DATA.modes)[0];

  const currentMode = () => DATA.modes[state.mode];
  function currentBoard() {
    const mode = currentMode();
    return mode.boards.find((b) => b.key === state.boardByMode[state.mode]) || mode.boards[0];
  }
  function currentDetail() {
    const mode = currentMode();
    return mode.details[state.boardByMode[state.mode]] || null;
  }

  function groupOf(row) {
    if (row.inPool) return 'tracking';
    if (row.membersKnown && row.count < 5) return 'excluded';
    if (row.stateKnown === false) return 'exited';
    return row.status === '已退出' ? 'exited' : 'unselected';
  }
  function statusLabel(row) {
    if (row.inPool) return row.status || '跟踪中';
    const group = groupOf(row);
    if (group === 'excluded') return '样本不足';
    return group === 'exited' ? '已退出' : '落选';
  }

  /* ---------- theme ---------- */
  function isDark() {
    return root.dataset.theme === 'dark';
  }
  function syncThemeButton() {
    const button = $('theme-toggle');
    if (!button) return;
    const label = isDark() ? '切换至日间模式' : '切换至夜间模式';
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  function setTheme(next, persist) {
    if (next !== 'dark' && next !== 'light') return;
    root.dataset.theme = next;
    syncThemeButton();
    if (persist) {
      try { localStorage.setItem(STORAGE_KEY, next); } catch (_) { /* private mode: still switch for this page */ }
    }
    state.hover = null;
    hideTip();
    if (currentDetail()) renderChart();
  }
  if (root.dataset.theme !== 'dark' && root.dataset.theme !== 'light') root.dataset.theme = 'dark';
  syncThemeButton();

  function readVar(name, fallback) {
    const v = getComputedStyle(root).getPropertyValue(name).trim();
    return v || fallback;
  }
  function withAlpha(color, alpha) {
    if (typeof color !== 'string' || color[0] !== '#') return color;
    let h = color.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (h.length !== 6) return color;
    const n = parseInt(h, 16);
    if (!Number.isFinite(n)) return color;
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  function palette() {
    const dark = isDark();
    const up = readVar('--up', dark ? '#f08076' : '#b53241');
    const down = readVar('--down', dark ? '#64c7a5' : '#0d7664');
    return {
      dark: dark,
      up: up,
      down: down,
      heading: readVar('--heading', dark ? '#fbf0d8' : '#15372f'),
      ink: readVar('--ink', dark ? '#e5e3d3' : '#263a33'),
      muted: readVar('--muted', dark ? '#a9bfb0' : '#5c6e64'),
      accent: readVar('--accent', dark ? '#efad6a' : '#b4532b'),
      ma5: readVar('--chart-ma5', dark ? '#efad6a' : '#b4532b'),
      ma10: readVar('--chart-ma10', dark ? '#66c7cf' : '#1f7780'),
      ma20: readVar('--chart-ma20', dark ? '#e4c55c' : '#9b7720'),
      grid: dark ? 'rgba(169, 191, 176, 0.145)' : 'rgba(114, 98, 70, 0.145)',
      cross: dark ? 'rgba(229, 232, 213, 0.5)' : 'rgba(38, 58, 51, 0.43)',
      volUp: withAlpha(up, dark ? 0.4 : 0.31),
      volDown: withAlpha(down, dark ? 0.35 : 0.31),
      amvUp: withAlpha(up, dark ? 0.58 : 0.52),
      amvDown: withAlpha(down, dark ? 0.55 : 0.52)
    };
  }

  /* ---------- small line charts (market overview and AMV trend) ---------- */
  function sparkMarkup(points, ma, opts) {
    const width = opts.width;
    const height = opts.height;
    const padX = opts.compact ? 2 : 4;
    const padY = opts.compact ? 3 : 5;
    const values = points.map((p) => Array.isArray(p) ? p[1] : p);
    const all = values.filter(FINITE).concat(ma.filter(FINITE));
    if (values.length < 2 || all.length < 2) return '';
    let min = Math.min.apply(null, all);
    let max = Math.max.apply(null, all);
    const spread = max - min || Math.abs(max) * 0.01 || 1;
    min -= spread * 0.08;
    max += spread * 0.08;
    const n = values.length;
    const x = (i) => padX + (i / (n - 1)) * (width - padX * 2);
    const y = (v) => padY + ((max - v) / (max - min)) * (height - padY * 2);
    let line = '';
    let started = false;
    let lastX = x(0);
    let lastY = y(values[0]);
    values.forEach((v, i) => {
      if (!FINITE(v)) { started = false; return; }
      const px = x(i);
      const py = y(v);
      line += (started ? ' L' : ' M') + px.toFixed(2) + ' ' + py.toFixed(2);
      started = true;
      lastX = px;
      lastY = py;
    });
    if (!line.trim()) return '';
    const area = line + ` L${lastX.toFixed(2)} ${height - padY} L${x(0).toFixed(2)} ${height - padY} Z`;
    let maLine = '';
    let maStarted = false;
    if (ma.length) {
      for (let i = 0; i < n; i++) {
        const v = i < ma.length ? ma[i] : null;
        if (!FINITE(v)) { maStarted = false; continue; }
        maLine += (maStarted ? ' L' : ' M') + x(i).toFixed(2) + ' ' + y(v).toFixed(2);
        maStarted = true;
      }
    }
    return '<svg viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" role="img" aria-label="' + esc(opts.label) + '">'
      + `<path d="${area}" fill="var(--accent)" opacity="${opts.compact ? '0.075' : '0.10'}"/>`
      + `<path d="${line}" fill="none" stroke="var(--accent)" stroke-width="${opts.compact ? '1.6' : '1.8'}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`
      + (maLine ? `<path d="${maLine}" fill="none" stroke="var(--chart-ma10)" stroke-width="1.15" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" opacity="0.9"/>` : '')
      + `<circle cx="${lastX.toFixed(2)}" cy="${lastY.toFixed(2)}" r="${opts.compact ? '2' : '2.3'}" fill="var(--accent)"/>`
      + '</svg>';
  }

  function renderSummary(mode) {
    const market = DATA.market;
    // The archive date is data, not part of the page template. Keep every
    // visible "as of" label in step with this mode's immutable snapshot.
    const observedOn = mode.asOf || DATA.asOf || '';
    const archiveLabel = document.querySelector('.archive-date strong');
    if (archiveLabel) archiveLabel.textContent = observedOn ? observedOn + ' 收盘' : '数据载入中';
    document.querySelectorAll('.summary-strip .date-value').forEach((el) => { el.textContent = observedOn || '—'; });
    const footerNote = $('snapshot-footer-note');
    if (footerNote && observedOn) footerNote.textContent = '数据为 ' + observedOn + ' 收盘历史快照 · 仅供学习研究，不构成任何投资建议';
    const dchg = market.dailyChange || [];
    const lastChange = dchg.length ? dchg[dchg.length - 1][1] : null;
    const mChange = $('market-change');
    mChange.textContent = FINITE(lastChange) ? signed(lastChange, 2) + '%' : '—';
    mChange.classList.remove('neg');
    if (FINITE(lastChange)) mChange.classList.add(lastChange < 0 ? 'neg' : tone(lastChange));
    const tracked = mode.boards.filter((b) => groupOf(b) === 'tracking').length;
    $('tracking-count').textContent = tracked + ' / ' + mode.boards.length;
    $('tracking-note').textContent = mode.label + ' · 全量 ' + mode.boards.length + ' 个板块';

    const pts = (market.points || []).slice(-120);
    const ma = (market.ma10 || []).slice(-pts.length).map((p) => Array.isArray(p) ? p[1] : p);
    const lastPoint = pts.length ? pts[pts.length - 1] : null;
    $('market-spark').innerHTML = sparkMarkup(pts, ma, {
      width: 260, height: 52, compact: true,
      label: '全市场 AMV 近 ' + pts.length + ' 个交易日走势，最新值 ' + (lastPoint ? plain(lastPoint[1], 2) : '—') + '，日变动 ' + signed(lastChange, 2) + '%'
    });
  }

  /* ---------- board list ---------- */
  const boardList = $('board-list');
  function renderModeButtons() {
    document.querySelectorAll('.mode-switch [data-mode]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
    });
  }
  function renderFilterButtons(mode) {
    const counts = { tracking: 0, unselected: 0, exited: 0, excluded: 0 };
    mode.boards.forEach((b) => { counts[groupOf(b)] += 1; });
    counts.all = mode.boards.length;
    document.querySelectorAll('.filter-tabs [data-filter]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter));
      const badge = button.querySelector('[data-count]');
      if (badge) badge.textContent = String(counts[badge.dataset.count] || 0);
    });
    return counts;
  }
  function renderBoardList() {
    const mode = currentMode();
    const counts = renderFilterButtons(mode);
    const factorDef = FACTORS.find((pair) => pair[0] === state.factor) || FACTORS[0];
    if (!FACTORS.some((pair) => pair[0] === state.factor)) state.factor = 'pricePower';
    const rows = mode.boards
      .map((row, index) => ({ row: row, index: index }))
      .filter((item) => state.filter === 'all' || groupOf(item.row) === state.filter);
    rows.sort((a, b) => {
      const av = a.row.factors && a.row.factors[state.factor];
      const bv = b.row.factors && b.row.factors[state.factor];
      if (!FINITE(av) && !FINITE(bv)) return a.index - b.index;
      if (!FINITE(av)) return 1;
      if (!FINITE(bv)) return -1;
      return (av - bv) * state.factorDir || a.index - b.index;
    });
    $('board-count').textContent = rows.length + ' 个';
    $('board-footnote').textContent = mode.label + '共 ' + mode.boards.length + ' 个。按' + factorDef[1] + '（观察截面排名分位）' + (state.factorDir > 0 ? '从低到高' : '从高到低') + '排列。'
      + (counts.excluded ? '样本不足 5 只的 ' + counts.excluded + ' 个板块仅在「全部」中展示。' : '');
    let html = '<div class="board-cols" aria-hidden="true"><span>名称</span><span>' + factorDef[1] + '</span></div>';
    rows.forEach((item) => {
      const row = item.row;
      const tracked = groupOf(row) === 'tracking';
      const score = row.factors ? row.factors[state.factor] : null;
      const selected = row.key === state.boardByMode[state.mode];
      html += '<button type="button" class="board-row" data-board-key="' + esc(row.key) + '" aria-pressed="' + selected + '">'
        + '<span class="board-top"><span class="board-name">' + esc(row.name) + '</span><span class="status-chip ' + (tracked ? 'is-track' : 'is-exit') + '">' + esc(statusLabel(row)) + '</span></span>'
        + '<span class="board-meta"><span class="board-code">' + esc(row.code) + '</span></span>'
        + '<span class="board-score"><strong' + (FINITE(score) ? '' : ' class="missing"') + '>' + (FINITE(score) ? score.toFixed(1) : '—') + '</strong>'
        + '<span class="score-track" aria-hidden="true"><i style="width:' + (FINITE(score) ? clamp(score, 0, 100) : 0) + '%"></i></span></span>'
        + '</button>';
    });
    if (!rows.length) html += '<p class="list-empty">这个筛选条件下没有板块。</p>';
    boardList.innerHTML = html;
  }

  /* ---------- selected board overview ---------- */
  const FACTORS = [
    ['pricePower', '领先度'],
    ['flow', '资金量'],
    ['flowPower', '资金比'],
    ['breadth', '相对广度'],
    ['size', '权重强弱']
  ];
  function renderFactors(row) {
    const factors = row.factors || {};
    $('factor-bars').innerHTML = FACTORS.map((pair) => {
      const key = pair[0];
      const v = factors[key];
      if (FINITE(v)) {
        const pct = clamp(v, 0, 100);
        return '<div class="factor-row"><span class="factor-label">' + pair[1] + '</span>'
          + '<span class="factor-track" role="progressbar" aria-label="' + pair[1] + '分位" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></span>'
          + '<span class="factor-value">' + v.toFixed(1) + '</span></div>';
      }
      return '<div class="factor-row"><span class="factor-label">' + pair[1] + '</span><span class="factor-track" aria-label="' + pair[1] + '暂无数据"></span><span class="factor-value">—</span></div>';
    }).join('');
  }
  function renderTrend(row, detail) {
    const trend = detail && detail.trend;
    const ptsAll = trend && Array.isArray(trend.points) ? trend.points : [];
    if (ptsAll.length < 2) {
      $('trend-latest').textContent = '—';
      $('trend-change').textContent = '未收录';
      $('trend-change').className = '';
      $('trend-start').textContent = '—';
      $('trend-end').textContent = '—';
      $('trend-spark').innerHTML = '<div class="spark-empty">本次只读档案仅收录在榜板块的 AMV 走势。</div>';
      return;
    }
    const pts = ptsAll.slice(-120);
    const ma = (trend.ma10 || []).slice(-pts.length).map((p) => Array.isArray(p) ? p[1] : p);
    const last = pts[pts.length - 1];
    const dchg = trend.dailyChange || [];
    const lastChange = dchg.length ? dchg[dchg.length - 1][1] : null;
    $('trend-latest').textContent = plain(last[1], 2);
    const changeEl = $('trend-change');
    changeEl.textContent = FINITE(lastChange) ? signed(lastChange, 2) + '%' : '—';
    changeEl.className = FINITE(lastChange) ? tone(lastChange) : '';
    $('trend-start').textContent = shortDate(pts[0][0]);
    $('trend-end').textContent = shortDate(last[0]);
    $('trend-spark').innerHTML = sparkMarkup(pts, ma, {
      width: 260, height: 118, compact: false,
      label: row.name + ' AMV 活跃总值近 ' + pts.length + ' 个交易日走势，最新 ' + plain(last[1], 2) + '，日变动 ' + signed(lastChange, 2) + '%，琥珀色为 AMV 总值，青色为 10 日均线'
    });
  }

  function renderOverview() {
    const mode = currentMode();
    const row = currentBoard();
    const detail = currentDetail();
    const tracked = groupOf(row) === 'tracking';
    $('board-name').textContent = row.name;
    $('board-code').textContent = row.code;
    const badge = $('board-status');
    badge.textContent = statusLabel(row);
    badge.classList.toggle('is-quiet', !tracked);
    if (tracked) {
      $('board-subtitle').textContent = mode.label + ' · 本轮跟踪第 ' + (FINITE(row.listDays) ? row.listDays : '—') + ' 个交易日 · 成分 ' + (FINITE(row.count) ? row.count : '—') + ' 只';
    } else {
      $('board-subtitle').textContent = mode.label + ' · 成分 ' + (FINITE(row.count) ? row.count : '—') + ' 只 · ' + (groupOf(row) === 'excluded' ? '样本数不足 5 只，不纳入跟踪池' : '当前不在跟踪池');
    }

    const vals = row.values || {};
    $('kpi-gain').textContent = FINITE(vals.gain) ? signed(vals.gain, 2) + '%' : '—';
    setTone($('kpi-gain'), vals.gain);
    $('kpi-contribution').textContent = FINITE(vals.contribution) ? signed(vals.contribution, 2) + '‰' : '—';
    setTone($('kpi-contribution'), vals.contribution);
    $('kpi-amv').textContent = FINITE(vals.amv) ? signed(vals.amv, 2) + '%' : '—';
    setTone($('kpi-amv'), vals.amv);
    $('kpi-streak').textContent = tracked && FINITE(row.listDays) ? row.listDays + ' 日' : '—';
    $('kpi-streak-note').textContent = tracked ? '连续在榜交易日' : '当前未在跟踪池';

    $('chart-sub').textContent = row.name + ' · 日 K · 前复权板块指数 · 近 ' + state.range + ' 个交易日';
    renderFactors(row);
    renderTrend(row, detail);

    const nStocks = detail && detail.stocks && Array.isArray(detail.stocks.stocks) ? detail.stocks.stocks.length : 0;
    $('members-sub').textContent = detail && nStocks
      ? row.name + ' · 共 ' + nStocks + ' 只 · 观察日收盘截面'
      : row.name + ' · 本次只读档案未收录成分明细';
    $('member-search').disabled = !detail || !nStocks;
    state.hover = null;
    hideTip();
    if (detail && detail.chart) {
      $('chart-empty').hidden = true;
      $('main-chart').hidden = false;
      renderChart();
    } else {
      $('main-chart').hidden = true;
      $('chart-empty').hidden = false;
      $('chart-empty').textContent = '本次只读档案只收录了在榜板块的日 K、成交量与 AMV 明细。上方保留了 ' + row.name + ' 的排名分位与观察日指标，可切换到「跟踪中」查看完整图表。';
      $('main-chart').setAttribute('aria-label', row.name + ' 的走势明细未收录在这份只读档案中。');
      chartGeo = null;
    }
    renderMemberRows();
  }

  /* ---------- member table ---------- */
  const SORT_MARKS = { none: '↕', ascending: '↑', descending: '↓' };
  function renderSortState() {
    document.querySelectorAll('#member-table thead [data-sort]').forEach((button) => {
      const key = button.dataset.sort;
      const th = button.closest('th');
      const dir = key === state.sortKey ? (state.sortDir > 0 ? 'ascending' : 'descending') : 'none';
      if (th) th.setAttribute('aria-sort', dir);
      const mark = button.querySelector('.sort-mark');
      if (mark) mark.textContent = SORT_MARKS[dir];
    });
  }
  function renderMemberRows() {
    const tbody = $('member-rows');
    const detail = currentDetail();
    const stocks = detail && detail.stocks && Array.isArray(detail.stocks.stocks) ? detail.stocks.stocks : [];
    renderSortState();
    if (!stocks.length) {
      tbody.innerHTML = '<tr><td class="empty-row" colspan="6">本次只读档案未收录该板块的股票明细。</td></tr>';
      $('members-foot').textContent = '仅对在榜跟踪板块保存了成分股、资金与分位数据；未收录的板块保留榜单指标。';
      return;
    }
    const query = state.query.trim().toLowerCase();
    const searchDigits = query.replace(/\s+/g, '');
    let filtered = stocks.filter((s) => {
      if (!query) return true;
      return String(s.name || '').toLowerCase().includes(query) || String(s.code || '').toLowerCase().includes(searchDigits);
    });
    const key = state.sortKey;
    const dir = state.sortDir;
    filtered = filtered.slice().sort((a, b) => {
      if (key === 'name') {
        return String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN') * dir;
      }
      let av;
      let bv;
      if (key === 'flow') {
        av = a.values ? a.values.flow : null;
        bv = b.values ? b.values.flow : null;
      } else {
        av = a.values ? a.values[key] : null;
        bv = b.values ? b.values[key] : null;
      }
      av = FINITE(av) ? av : null;
      bv = FINITE(bv) ? bv : null;
      if (av === null && bv === null) return String(a.code).localeCompare(String(b.code));
      if (av === null) return 1;
      if (bv === null) return -1;
      return (av - bv) * dir || String(a.code).localeCompare(String(b.code));
    });
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td class="empty-row" colspan="6">没有匹配「' + esc(state.query.trim()) + '」的成分股，换个名称或代码试试。</td></tr>';
      $('members-foot').textContent = '当前筛选 0 / ' + stocks.length + ' 只。清空搜索框可恢复完整名单。';
      return;
    }
    tbody.innerHTML = filtered.map((s) => {
      const v = s.values || {};
      const gain = FINITE(v.gain) ? signed(v.gain, 2) + '%' : '—';
      const contribution = FINITE(v.contribution) ? signed(v.contribution, 2) + '‰' : '—';
      const amv = FINITE(v.amv) ? signed(v.amv, 2) + '%' : '—';
      const flow = FINITE(v.flow) ? signed(v.flow / 10000, 2) + ' 亿' : '—';
      const flowPower = FINITE(v.flowPower) ? signed(v.flowPower, 2) + '%' : '—';
      return '<tr><td class="name-cell"><span class="stock-name">' + esc(s.name) + '</span><span class="stock-code">' + esc(s.code) + '</span></td>'
        + '<td class="' + tone(v.gain) + '">' + gain + '</td>'
        + '<td class="' + tone(v.contribution) + '">' + contribution + '</td>'
        + '<td class="' + tone(v.amv) + '">' + amv + '</td>'
        + '<td class="' + tone(v.flow) + '">' + flow + '</td>'
        + '<td class="' + tone(v.flowPower) + '">' + flowPower + '</td></tr>';
    }).join('');
    const labelMap = { name: '名称', gain: '涨幅', contribution: 'AMV 贡献', amv: 'AMV 涨跌', flow: '主动资金', flowPower: '资金强度' };
    const order = state.sortDir > 0 ? '从低到高' : '从高到低';
    $('members-foot').textContent = query
      ? '筛选到 ' + filtered.length + ' / ' + stocks.length + ' 只成分股 · 按' + labelMap[key] + order + '排序。'
      : '共 ' + stocks.length + ' 只成分股 · 按' + labelMap[key] + order + '排序。主动资金 = 净买入额（亿元）；点击表头可切换排序。';
  }

  /* ---------- the main canvas: candlesticks + volume + AMV ---------- */
  const canvas = $('main-chart');
  const tip = $('chart-tip');
  let chartGeo = null;

  function hideTip() {
    if (tip) tip.hidden = true;
  }

  function slicedChart() {
    const detail = currentDetail();
    if (!detail || !detail.chart) return null;
    const chart = detail.chart;
    const sourceBars = Array.isArray(chart.bars) ? chart.bars : [];
    if (!sourceBars.length) return null;
    const start = Math.max(0, sourceBars.length - state.range);
    const bars = sourceBars.slice(start);
    const lines = {};
    Object.keys(chart.lines || {}).forEach((key) => {
      const a = chart.lines[key];
      lines[key] = Array.isArray(a) ? a.slice(start) : [];
    });
    return { chart: chart, bars: bars, lines: lines, start: start, total: sourceBars.length };
  }

  function makeScale(min, max, count) {
    if (!FINITE(min) || !FINITE(max)) return null;
    if (max - min < 1e-10) {
      const pad = Math.abs(max) * 0.01 || 1;
      min -= pad;
      max += pad;
    }
    const rough = (max - min) / count;
    const pow = Math.pow(10, Math.floor(Math.log10(rough)));
    const f = rough / pow;
    const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    const step = nice * pow;
    const lo = Math.floor(min / step + 1e-9) * step;
    const hi = Math.ceil(max / step - 1e-9) * step;
    const ticks = [];
    const steps = Math.round((hi - lo) / step);
    for (let i = 0; i <= steps; i++) ticks.push(lo + i * step);
    return { lo: lo, hi: hi, ticks: ticks };
  }

  function drawSeries(ctx, values, formula, pxPerIndex, mapY, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (!FINITE(v)) { started = false; continue; }
      const px = pxPerIndex(i);
      const py = mapY(v);
      if (!started) { ctx.moveTo(px, py); started = true; } else { ctx.lineTo(px, py); }
    }
    if (started) ctx.stroke();
  }

  function renderChart() {
    const view = slicedChart();
    if (!view) { chartGeo = null; return; }
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const bw = Math.round(rect.width * dpr);
    const bh = Math.round(rect.height * dpr);
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    const W = rect.width;
    const H = rect.height;
    const pal = palette();
    const bars = view.bars;
    const lines = view.lines;
    const n = bars.length;
    if (!n) return;
    const left = W < 420 ? 42 : 50;
    const right = W < 420 ? 8 : 12;
    const top = 8;
    const bottom = 23;
    const plotW = W - left - right;
    const step = plotW / n;
    const xs = (i) => left + (i + 0.5) * step;
    const gap1 = 14;
    const gap2 = 20;
    const usable = H - top - bottom - gap1 - gap2;
    const priceH = usable * 0.58;
    const volH = usable * 0.14;
    const amvH = usable * 0.28;
    const priceTop = top;
    const priceBottom = priceTop + priceH;
    const volTop = priceBottom + gap1;
    const volBottom = volTop + volH;
    const amvTop = volBottom + gap2;
    const amvBottom = amvTop + amvH;

    /* Price scale includes candles and the three moving averages. */
    let pMin = Infinity;
    let pMax = -Infinity;
    bars.forEach((b) => {
      if (FINITE(b[2]) && FINITE(b[3])) { pMin = Math.min(pMin, b[3]); pMax = Math.max(pMax, b[2]); }
    });
    ['MA5', 'MA10', 'MA20'].forEach((key) => {
      (lines[key] || []).forEach((v) => {
        if (FINITE(v)) { pMin = Math.min(pMin, v); pMax = Math.max(pMax, v); }
      });
    });
    const ps = makeScale(pMin, pMax, 4);
    if (!ps) return;
    const py = (v) => priceTop + ((ps.hi - v) / (ps.hi - ps.lo)) * priceH;

    /* Quiet horizontal grid, labels in the left gutter. */
    ctx.font = '10px ' + FONT_NUM;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1;
    ps.ticks.forEach((tick) => {
      const y = Math.round(py(tick)) + 0.5;
      ctx.strokeStyle = pal.grid;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + plotW, y);
      ctx.stroke();
      ctx.fillStyle = pal.muted;
      ctx.fillText(String(Math.round(tick)), left - 6, y);
    });

    const candleW = Math.max(1.15, Math.min(10, step * 0.58));
    const volW = Math.max(1.05, Math.min(8, step * 0.54));
    bars.forEach((b, i) => {
      const o = b[1]; const high = b[2]; const low = b[3]; const close = b[4];
      if (![o, high, low, close].every(FINITE)) return;
      const up = close >= o;
      const color = up ? pal.up : pal.down;
      const x = xs(i);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, Math.min(1.35, step * 0.14));
      ctx.beginPath();
      ctx.moveTo(x, py(high));
      ctx.lineTo(x, py(low));
      ctx.stroke();
      const topY = Math.min(py(o), py(close));
      const bodyH = Math.max(1.05, Math.abs(py(close) - py(o)));
      ctx.fillStyle = color;
      ctx.fillRect(x - candleW / 2, topY, candleW, bodyH);
    });
    drawSeries(ctx, lines.MA5 || [], xs, (i) => i * step, py, pal.ma5, 1.34);
    drawSeries(ctx, lines.MA10 || [], xs, (i) => i * step, py, pal.ma10, 1.38);
    drawSeries(ctx, lines.MA20 || [], xs, (i) => i * step, py, pal.ma20, 1.38);

    /* Volume pane, coloured like the corresponding candle. */
    let maxVol = 0;
    bars.forEach((b) => { if (FINITE(b[6])) maxVol = Math.max(maxVol, b[6]); });
    if (maxVol > 0) {
      bars.forEach((b, i) => {
        const v = b[6];
        if (!FINITE(v) || v < 0) return;
        const h = (v / maxVol) * volH * 0.92;
        const up = FINITE(b[4]) && FINITE(b[1]) ? b[4] >= b[1] : true;
        ctx.fillStyle = up ? pal.volUp : pal.volDown;
        const x = xs(i);
        ctx.fillRect(x - volW / 2, volBottom - h, volW, Math.max(1, h));
      });
    }
    ctx.strokeStyle = pal.grid;
    ctx.beginPath();
    ctx.moveTo(left, Math.round(volBottom) + 0.5);
    ctx.lineTo(left + plotW, Math.round(volBottom) + 0.5);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.font = '10px ' + FONT_SANS;
    ctx.fillStyle = pal.muted;
    ctx.fillText('成交量', left + 4, volTop + Math.min(11, volH * 0.28));

    /* AMV pane: bars use the signed AMV change; two real moving averages overlay. */
    const amvValues = lines.AMV || [];
    const amv10 = lines.AMV_LINE10 || [];
    const amv20 = lines.AMV_LINE20 || [];
    let aMin = Infinity;
    let aMax = -Infinity;
    [amvValues, amv10, amv20].forEach((arr) => arr.forEach((v) => {
      if (FINITE(v)) { aMin = Math.min(aMin, v); aMax = Math.max(aMax, v); }
    }));
    const as = makeScale(aMin, aMax, 3);
    let ay = null;
    if (as) {
      ay = (v) => amvTop + ((as.hi - v) / (as.hi - as.lo)) * amvH;
      ctx.font = '10px ' + FONT_NUM;
      ctx.textAlign = 'right';
      as.ticks.forEach((tick) => {
        const y = Math.round(ay(tick)) + 0.5;
        ctx.strokeStyle = pal.grid;
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(left + plotW, y);
        ctx.stroke();
        ctx.fillStyle = pal.muted;
        ctx.fillText(as.hi - as.lo < 30 ? tick.toFixed(1) : String(Math.round(tick)), left - 6, y);
      });
      const changes = lines.AMV_CHANGE || [];
      for (let i = 0; i < n; i++) {
        const v = amvValues[i];
        if (!FINITE(v)) continue;
        const ch = changes[i];
        const barTone = FINITE(ch) ? ch : (FINITE(bars[i][5]) ? bars[i][5] : 0);
        ctx.fillStyle = barTone >= 0 ? pal.amvUp : pal.amvDown;
        const y = ay(v);
        const x = xs(i);
        ctx.fillRect(x - volW / 2, y, volW, Math.max(1, amvBottom - y));
      }
      drawSeries(ctx, amv10, xs, (i) => i * step, ay, pal.accent, 1.38);
      drawSeries(ctx, amv20, xs, (i) => i * step, ay, pal.ma10, 1.34);
      let lastAmv = null;
      for (let i = amvValues.length - 1; i >= 0; i--) { if (FINITE(amvValues[i])) { lastAmv = amvValues[i]; break; } }
      ctx.textAlign = 'left';
      ctx.font = '600 10px ' + FONT_SANS;
      ctx.fillStyle = pal.ink;
      ctx.fillText('AMV ' + plain(lastAmv, 2), left + 4, amvTop + 11);
    }

    /* Date ticks along the bottom. */
    const xCount = Math.max(2, Math.min(6, Math.floor(plotW / 86)));
    const seen = new Set();
    ctx.font = '10px ' + FONT_NUM;
    ctx.fillStyle = pal.muted;
    ctx.textAlign = 'center';
    for (let j = 0; j < xCount; j++) {
      const idx = Math.round(j * (n - 1) / (xCount - 1));
      if (seen.has(idx)) continue;
      seen.add(idx);
      ctx.fillText(shortDate(bars[idx][0]), xs(idx), H - 5);
    }

    chartGeo = { left: left, right: right, top: top, plotW: plotW, step: step, n: n, x0: left + 0.5 * step, W: W, H: H };

    if (state.hover != null && state.hover >= 0 && state.hover < n) {
      const idx = state.hover;
      const hx = xs(idx);
      ctx.save();
      ctx.strokeStyle = pal.cross;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, top);
      ctx.lineTo(hx, H - bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      const close = bars[idx][4];
      if (FINITE(close)) {
        ctx.beginPath();
        ctx.arc(hx, py(close), 3.1, 0, Math.PI * 2);
        ctx.fillStyle = pal.accent;
        ctx.fill();
        ctx.strokeStyle = pal.heading;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
      showTip(view, idx);
    } else {
      hideTip();
    }

    const firstDate = bars[0][0];
    const lastBar = bars[n - 1];
    canvas.setAttribute('aria-label', currentBoard().name + '，近 ' + n + ' 个交易日日 K、成交量与 AMV 活跃度走势。'
      + '从 ' + firstDate + ' 到 ' + lastBar[0] + '，收盘 ' + plain(lastBar[4], 2) + '，日涨跌 ' + signed(lastBar[5], 2) + '%。'
      + '图例：MA5、MA10、MA20；成交量；AMV 总值、10 日均线与 20 日均线。按左右方向键逐日查看。');
  }

  function tipHtml(view, idx) {
    const b = view.bars[idx];
    const line = (label, value, cls) => '<div class="tip-row"><span>' + label + '</span><span' + (cls ? ' class="' + cls + '"' : '') + '>' + value + '</span></div>';
    const unit = view.chart.volumeUnit || '万股';
    const volume = FINITE(b[6]) ? Number(b[6]).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' ' + esc(unit) : '—';
    const amv = view.lines.AMV ? view.lines.AMV[idx] : null;
    const achg = view.lines.AMV_CHANGE ? view.lines.AMV_CHANGE[idx] : null;
    return '<strong>' + esc(b[0]) + '</strong>'
      + line('开盘', plain(b[1], 2))
      + line('最高', plain(b[2], 2))
      + line('最低', plain(b[3], 2))
      + line('收盘 / 涨跌', plain(b[4], 2) + ' · ' + signed(b[5], 2) + '%', tone(b[5]))
      + line('成交量', volume)
      + line('AMV / 日变动', plain(amv, 2) + ' · ' + signed(achg, 2) + '%', tone(achg));
  }

  function showTip(view, idx) {
    if (!chartGeo || !tip) return;
    tip.innerHTML = tipHtml(view, idx);
    tip.hidden = false;
    const tw = tip.offsetWidth;
    const x = chartGeo.xs ? chartGeo.xs(idx) : chartGeo.x0 + idx * chartGeo.step;
    let left = x >= chartGeo.W / 2 ? x - tw - 14 : x + 14;
    left = clamp(left, 4, Math.max(4, chartGeo.W - tw - 4));
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = '8px';
  }

  function pickHover(clientX, clientY) {
    if (!chartGeo) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < chartGeo.left || x > chartGeo.left + chartGeo.plotW || y < chartGeo.top || y > chartGeo.H - 23) {
      if (state.hover !== null) { state.hover = null; renderChart(); }
      return;
    }
    const idx = clamp(Math.round((x - chartGeo.x0) / chartGeo.step), 0, chartGeo.n - 1);
    if (state.hover !== idx) { state.hover = idx; renderChart(); }
  }

  /* ---------- wiring ---------- */
  $('theme-toggle').addEventListener('click', () => {
    setTheme(isDark() ? 'light' : 'dark', true);
  });
  document.querySelectorAll('.mode-switch [data-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      const next = button.dataset.mode;
      if (!DATA.modes[next] || next === state.mode) return;
      state.mode = next;
      state.query = '';
      state.sortKey = 'gain';
      state.sortDir = -1;
      $('member-search').value = '';
      renderModeButtons();
      renderSummary(currentMode());
      renderBoardList();
      renderOverview();
    });
  });
  document.querySelectorAll('.filter-tabs [data-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      state.filter = button.dataset.filter;
      renderBoardList();
    });
  });
  boardList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-board-key]');
    if (!button) return;
    const key = button.dataset.boardKey;
    if (key === state.boardByMode[state.mode]) return;
    state.boardByMode[state.mode] = key;
    state.query = '';
    state.sortKey = 'gain';
    state.sortDir = -1;
    $('member-search').value = '';
    boardList.querySelectorAll('[data-board-key]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.boardKey === key)));
    renderOverview();
  });
  document.querySelectorAll('.range-switch [data-range]').forEach((button) => {
    button.addEventListener('click', () => {
      const next = Number(button.dataset.range);
      if (!FINITE(next)) return;
      state.range = next;
      state.hover = null;
      hideTip();
      document.querySelectorAll('.range-switch [data-range]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.range) === next)));
      $('chart-sub').textContent = currentBoard().name + ' · 日 K · 前复权板块指数 · 近 ' + state.range + ' 个交易日';
      if (currentDetail()) renderChart();
    });
  });
  document.querySelectorAll('#member-table thead [data-sort]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.sort;
      if (state.sortKey === key) state.sortDir *= -1;
      else { state.sortKey = key; state.sortDir = key === 'name' ? 1 : -1; }
      renderMemberRows();
    });
  });
  $('member-search').addEventListener('input', (event) => {
    state.query = event.currentTarget.value || '';
    renderMemberRows();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    pickHover(event.clientX, event.clientY);
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch') {
      try { canvas.focus({ preventScroll: true }); } catch (_) { canvas.focus(); }
    } else {
      pickHover(event.clientX, event.clientY);
    }
  });
  canvas.addEventListener('pointerleave', () => {
    if (state.hover !== null) { state.hover = null; renderChart(); }
  });
  canvas.addEventListener('focus', () => {
    if (state.hover === null && chartGeo) { state.hover = chartGeo.n - 1; renderChart(); }
  });
  canvas.addEventListener('blur', () => {
    if (state.hover !== null) { state.hover = null; renderChart(); }
  });
  canvas.addEventListener('keydown', (event) => {
    if (!chartGeo) return;
    const n = chartGeo.n;
    let next = state.hover == null ? n - 1 : state.hover;
    if (event.key === 'ArrowLeft') next = Math.max(0, next - 1);
    else if (event.key === 'ArrowRight') next = Math.min(n - 1, next + 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = n - 1;
    else if (event.key === 'Escape') next = null;
    else return;
    event.preventDefault();
    state.hover = next;
    renderChart();
  });
  if ('ResizeObserver' in window) {
    let resizeFrame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        if (currentDetail()) renderChart();
      });
    });
    observer.observe($('chart-stage'));
  }
  window.addEventListener('resize', () => {
    if (currentDetail()) renderChart();
  });

  /* ---------- first paint ---------- */
  window.__SOLAR_INSIGHTS_STATE__ = state;
  renderModeButtons();
  renderSummary(currentMode());
  renderBoardList();
  renderOverview();
})();
