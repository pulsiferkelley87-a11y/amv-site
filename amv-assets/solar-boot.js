/* 小太阳研究台 · 独立显示偏好。只决定纸面/夜读两套配色，不触碰页面数据。 */
(() => {
  'use strict';
  const KEY = 'solar.amv.theme';
  let preferred = 'light';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') preferred = saved;
  } catch (_) { /* storage unavailable: daylight remains the default */ }

  // Start in the editorial daylight palette regardless of the upstream default.
  if (window.OneChartTheme && window.OneChartTheme.mode !== preferred) {
    // Paint the preferred palette without overwriting the archive's old key.
    window.OneChartTheme.set(preferred, false);
  }
  window.addEventListener('onechart-theme-change', event => {
    const next = event.detail && event.detail.mode;
    if (next !== 'light' && next !== 'dark') return;
    preferred = next;
    try { localStorage.setItem(KEY, next); } catch (_) { /* preference only */ }
  });
})();
