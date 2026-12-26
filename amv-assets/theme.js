'use strict';
// Shared display preference only. No application records, data requests or authentication.
function initializeOneChartThemeMemory(storageKey, fallback) {
  const valid = value => value === 'light' || value === 'dark';
  const root = document.documentElement;
  const shared = location.protocol === 'https:' && (location.hostname === 'onechartlab.com' || location.hostname.endsWith('.onechartlab.com'));
  function cookie() {
    if (!shared) return null;
    try {
      const item = document.cookie.split(';').map(part => part.trim()).find(part => part.startsWith('onechart-theme='));
      const value = item ? decodeURIComponent(item.slice('onechart-theme='.length)) : null;
      return valid(value) ? value : null;
    } catch { return null; }
  }
  function local() {
    try { const value = localStorage.getItem(storageKey); return valid(value) ? value : null; } catch { return null; }
  }
  function store(theme) { try { localStorage.setItem(storageKey, theme); } catch {} }
  let current = fallback;
  function read() { return cookie() || local() || current; }
  current = read();
  function paint(theme) { root.dataset.theme = theme; root.style.colorScheme = theme; }
  function remember(theme) {
    if (!valid(theme)) return;
    current = theme; store(theme);
    if (shared) {
      try { document.cookie = `onechart-theme=${theme}; Domain=.onechartlab.com; Path=/; Max-Age=31536000; SameSite=Lax; Secure`; } catch {}
    }
  }
  function sync() {
    const theme = read();
    if (theme === current) return;
    current = theme; store(theme); paint(theme);
    dispatchEvent(new CustomEvent('onechart-shared-theme-change', { detail:{theme} }));
  }
  window.OneChartThemeMemory = { read, remember, sync };
  // The first visited page seeds the common preference from its incumbent choice/default.
  remember(current); paint(current);
  addEventListener('focus', sync);
  addEventListener('pageshow', sync);
  addEventListener('storage', event => { if (event.key === storageKey || event.key === null) sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}

initializeOneChartThemeMemory('onechart.amv.theme', 'dark');
// Visual preference only. Never reads or writes financial/application data.
(() => {
  const storageKey = 'onechart.amv.theme';
  let mode = 'dark';
  try { const saved = localStorage.getItem(storageKey); if (saved === 'dark' || saved === 'light') mode = saved; } catch {}
  document.documentElement.dataset.theme = mode;
  const dayInk = {
    '#f27980':'#b53241', '#66c3a3':'#0d7664',
    '#f0bf73':'#b45309', '#d4b477':'#a9651a',
    // Drawing roles follow Neutral A; financial and series identities stay separate.
    '#ffffff':'#6b5e4b', '#96a3b0':'#636363', '#a1afbe':'#5b5b5b',
    '#222d37':'#d6d6d6', '#536273':'#858585', '#617080':'#858585',
    '#475564':'#c7c7c7', '#718296':'#a3a3a3', '#91a5b7':'#858585',
    // Same identity hues, deepened only enough for small labels on the day plot.
    '#9dc3f0':'#3e6a97',
    '#a7a0f1':'#6d5aa9', '#6ec7d4':'#20707f', '#dc98c6':'#a0487a',
    '#a3bc81':'#51702d', '#dbab78':'#85602f', '#90aed8':'#446898',
    '#d1c66e':'#776618', '#72b79a':'#22745a', '#bb9b85':'#835f46',
    '#7ba8bc':'#366d87', '#c193a7':'#98506d', '#a4b3cf':'#576787',
    '#b8b37d':'#6c692d', '#a18fbe':'#775c97', '#d4a58b':'#8e5a40', '#88c0be':'#2d7171',
    '#bc94e8':'#7e54a7', '#61c8c0':'#14736d', '#e387ac':'#a24870',
    '#74a8ed':'#3469a5', '#a6ce72':'#4f7024', '#e88174':'#a64b3f'
  };
  function ink(value, role = 'graphic') {
    if (mode !== 'light' || typeof value !== 'string') return value;
    let key = value.toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(key)) key = '#' + [...key.slice(1)].map(c => c + c).join('');
    const base = key.slice(0,7), mapped = dayInk[base];
    // Bright yellow is a graphic identity, not small text on a light surface.
    if (role === 'text' && (base === '#f0bf73' || base === '#d4b477')) return '#363636' + key.slice(7);
    return mapped ? mapped + key.slice(7) : value;
  }
  function svg(markup) {
    return mode === 'light' ? markup.replace(/\b(fill|stroke)="(#[0-9a-f]{3,8})"/gi, (_,attribute,color) => `${attribute}="${ink(color)}"`) : markup;
  }
  function syncControl(displayMode = mode) {
    const button = document.getElementById('theme-toggle');
    if (!button) return;
    const target = displayMode === 'light' ? '夜间' : '日间';
    button.title = `切换至${target}模式`;
    button.setAttribute('aria-label', button.title);
  }
  function set(next, persist = true) {
    if (next !== 'light' && next !== 'dark') return;
    const changed = mode !== next;
    mode = next;
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    if (persist) { try { localStorage.setItem(storageKey, mode); } catch {} window.OneChartThemeMemory.remember(mode); }
    syncControl();
    if (changed) dispatchEvent(new CustomEvent('onechart-theme-change', {detail:{mode}}));
  }
  const root = document.documentElement;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let transition = null;
  function saveDesired(next) { try { localStorage.setItem(storageKey, next); } catch {} window.OneChartThemeMemory.remember(next); }
  function directSwitch(next) {
    root.setAttribute('data-theme-switching', '');
    set(next);
    // Commit all target colors together; do not leave old highlight transitions running.
    void root.offsetWidth;
    requestAnimationFrame(() => { if (!transition) root.removeAttribute('data-theme-switching'); });
  }
  function alignDirection(record) {
    const animation = record.animation;
    if (!animation) return;
    const forward = record.wanted === record.to;
    // updatePlaybackRate preserves the current frame and replaces any pending rate.
    animation.updatePlaybackRate(forward ? 1 : -1);
    if (animation.playState === 'paused' || animation.playState === 'finished') animation.play();
  }
  function switchTheme() {
    const next = (transition?.wanted || mode) === 'light' ? 'dark' : 'light';
    saveDesired(next);
    if (transition) {
      transition.wanted = next;
      syncControl(next);
      alignDirection(transition);
      return;
    }
    if (reducedMotion.matches || document.hidden || !document.startViewTransition) {
      directSwitch(next);
      return;
    }
    // Finish only local finite effects, then capture one coherent old/new scene.
    for (const animation of document.getAnimations()) {
      if (animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity) animation.finish();
    }
    root.setAttribute('data-theme-switching', '');
    const record = {to:next, wanted:next, animation:null, view:null};
    transition = record;
    record.view = document.startViewTransition(() => set(record.to, false));
    record.view.ready.then(() => {
      if (transition !== record) return;
      record.animation = document.getAnimations().find(animation => animation.animationName === 'onechart-theme-blend');
      if (!record.animation) { record.view.skipTransition(); return; }
      // The new view is live. Keep its palette fixed while reversing the visual blend;
      // apply the final requested mode at the endpoint before the snapshots disappear.
      record.animation.finished.then(() => {
        if (transition === record) set(record.wanted, false);
      }, () => {});
      syncControl(record.wanted);
      alignDirection(record);
    }).catch(() => { if (transition === record) set(record.wanted, false); });
    const cleanUp = () => {
      if (transition !== record) return;
      set(record.wanted, false);
      transition = null;
      root.removeAttribute('data-theme-switching');
    };
    record.view.finished.then(cleanUp, cleanUp);
  }
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches && transition) transition.view.skipTransition();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && transition) transition.view.skipTransition();
  });
  addEventListener('onechart-shared-theme-change', event => {
    const next = event.detail.theme;
    if (transition) { transition.wanted = next; transition.view.skipTransition(); }
    set(next, false);
  });
  window.OneChartTheme = { get mode() { return mode; }, ink, svg, set };
  addEventListener('DOMContentLoaded', () => {
    syncControl();
    document.getElementById('theme-toggle').addEventListener('click', switchTheme);
  }, {once:true});
})();
function themeInk(value) { return window.OneChartTheme.ink(value); }
function themeTextInk(value) { return window.OneChartTheme.ink(value, 'text'); }
