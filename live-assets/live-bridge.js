/* Solar OneChart live transport. Official upstream client scripts remain untouched.
 * Read-only requests use a server-side credential bridge; the recorded local
 * archive is used automatically when the bridge or session is unavailable.
 * No cookies, tokens or account identifiers live in this file.
 */
(() => {
  'use strict';
  const snapshot = window.__AMV_SNAPSHOT__ || { entries: {} };
  const entries = Object.assign(Object.create(null), snapshot.entries || {});
  const BRIDGE = 'https://1500351250-5ol1dsti9d.ap-guangzhou.tencentscf.com';
  const originalFetch = window.fetch.bind(window);
  const state = { transport: 'bridge', mode: 'pending', requests: 0, live: 0, fallback: 0, failures: 0, misses: [], lastStatus: null, startedAt: Date.now() };
  let notice = null;

  // Pool real per-key sparkline records from the coherent recorded generation.
  const pool = Object.create(null);
  let envelope = null;
  for (const [key, rec] of Object.entries(entries)) {
    if (!key.startsWith('/api/rank-insights?') || rec.s !== 200) continue;
    try {
      const body = JSON.parse(rec.t);
      if (!body || !body.items || Array.isArray(body.items)) continue;
      Object.assign(pool, body.items);
      if (!envelope) envelope = body;
    } catch (_) {}
  }

  function canonical(input) {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, document.baseURI);
    const params = new URLSearchParams(url.search);
    params.delete('catalog_token');
    params.sort();
    return url.pathname + (params.toString() ? '?' + params.toString() : '');
  }

  function jsonResponse(text, status, headers) {
    return new Response(text, { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'X-Solar-Transport': 'archive' }, headers || {}) });
  }

  // The insights view has a different API shape from the AMV dashboard.
  // Its own archive contains real recorded responses for the landing pages
  // and every tracked board available when this build was captured.
  function insightsArchive(url, pathname) {
    const archive = window.__SOLAR_INSIGHTS_ARCHIVE__;
    if (!archive) return null;
    let text = null;
    if (pathname === '/insights/api/landing' || pathname === '/insights/api/update-status') {
      const mode = url.searchParams.get('mode') === 'concept' ? 'concept' : 'industry';
      text = pathname.endsWith('/landing') ? archive.landing[mode] : archive.updateStatus[mode];
    } else if (pathname === '/insights/api/trend' || pathname === '/insights/api/chart' || pathname === '/insights/api/stocks') {
      const board = archive.boards[url.searchParams.get('key') || ''];
      if (board) text = board[pathname.split('/').pop()];
    }
    if (!text) return null;
    state.fallback += 1; state.mode = 'fallback'; showFallbackNotice();
    return jsonResponse(text, 200, { 'X-Solar-Transport': 'insights-archive' });
  }

  function showFallbackNotice() {
    if (notice || !document.body) return;
    notice = document.createElement('div');
    notice.id = 'solar-bridge-notice';
    notice.setAttribute('role', 'status');
    notice.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:min(92vw,420px);box-sizing:border-box;padding:9px 13px;border:1px solid #53616f;border-radius:8px;background:#18222c;color:#e8edf2;font:12px/1.6 system-ui,sans-serif;box-shadow:0 6px 24px #0008';
    const text = document.createElement('span');
    text.textContent = state.misses.length ? '实时数据未连接：已保留可用的历史视图，部分操作暂不可用。' : '实时数据暂不可用，正在显示最近一次安全快照。';
    const retry = document.createElement('button');
    retry.type = 'button'; retry.textContent = '重试'; retry.style.cssText = 'margin-left:10px;padding:2px 9px;border:1px solid #7a8a98;border-radius:5px;background:#263543;color:#e8edf2;font:inherit;cursor:pointer';
    retry.addEventListener('click', () => location.reload());
    notice.append(text, retry); document.body.appendChild(notice);
  }

  function archiveFallback(url, pathname, key) {
    const recordedInsights = insightsArchive(url, pathname);
    if (recordedInsights) return recordedInsights;
    const hit = entries[key];
    if (hit) {
      state.fallback += 1; state.mode = 'fallback'; showFallbackNotice();
      return jsonResponse(hit.t, hit.s, { 'X-Solar-Transport': 'archive', 'X-AMV-Snapshot-Key': key });
    }
    if (pathname === '/api/rank-insights' && envelope) {
      const wanted = (url.searchParams.get('keys') || '').split(',').filter(Boolean);
      const items = Object.create(null);
      for (const k of wanted) if (Object.prototype.hasOwnProperty.call(pool, k)) items[k] = pool[k];
      if (Object.keys(items).length) {
        state.fallback += 1; state.mode = 'fallback'; showFallbackNotice();
        return jsonResponse(JSON.stringify(Object.assign({}, envelope, { items })), 200, { 'X-Solar-Transport': 'archive-pool', 'X-Solar-Item-Coverage': Object.keys(items).length + '/' + wanted.length });
      }
    }
    state.mode = 'fallback';
    state.misses.push({ key, at: Date.now(), status: state.lastStatus });
    state.misses = state.misses.slice(-30);
    showFallbackNotice();
    return jsonResponse(JSON.stringify({ error: '这项动态查询暂时未连上数据服务，请稍后重试。', solarFallback: true }), 503);
  }

  window.fetch = async function solarBridgeFetch(input, init) {
    let url;
    try { url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, document.baseURI); }
    catch (_) { return originalFetch(input, init); }
    if (url.origin !== location.origin) return originalFetch(input, init);
    const pathname = url.pathname;
    if (pathname === '/account/menu/' || pathname === '/account/menu') {
      // Optional local cache namespace only; never relay the official account menu.
      return jsonResponse(JSON.stringify({ uid: '1', email_bound: false, email_enabled: false }), 200, { 'X-Solar-Transport': 'local-cache-namespace' });
    }
    if (!pathname.startsWith('/api/') && !pathname.startsWith('/insights/api/')) return originalFetch(input, init);
    const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    const exportPost = method === 'POST' && pathname === '/insights/api/stock-list-export';
    if (method !== 'GET' && method !== 'HEAD' && !exportPost) return jsonResponse(JSON.stringify({ error: '当前为只读市场数据视图。' }), 405);
    if (init && init.signal && init.signal.aborted) throw init.signal.reason || new DOMException('Aborted', 'AbortError');
    state.requests += 1;
    const headers = new Headers({ 'Accept': 'application/json' });
    try {
      const incoming = new Headers((init && init.headers) || (input instanceof Request ? input.headers : undefined));
      const tag = incoming.get('X-AMV-Page');
      if (tag && /^[a-f0-9]{12,64}$/i.test(tag)) headers.set('X-AMV-Page', tag);
    } catch (_) {}
    const key = canonical(input);
    try {
      if (exportPost) headers.set('Content-Type', 'application/json; charset=utf-8');
      const response = await originalFetch(BRIDGE + pathname + url.search, {
        method: exportPost ? 'POST' : 'GET', headers, signal: init && init.signal,
        body: exportPost ? init.body : undefined, cache: 'no-store', credentials: 'omit'
      });
      state.lastStatus = response.status;
      if (response.status === 200) {
        state.mode = 'live'; state.live += 1;
        return response;
      }
      if ([401, 403, 408, 425, 429].includes(response.status) || response.status >= 500) {
        state.failures += 1;
        try { await response.body?.cancel(); } catch (_) {}
        if (init && init.signal && init.signal.aborted) throw init.signal.reason || new DOMException('Aborted', 'AbortError');
        return archiveFallback(url, pathname, key);
      }
      // A genuine 4xx from the official API is a user/input response, not a transport failure.
      state.mode = 'live';
      return response;
    } catch (error) {
      if (error && (error.name === 'AbortError' || (init && init.signal && init.signal.aborted))) throw error;
      state.failures += 1; state.lastStatus = 'network';
      return archiveFallback(url, pathname, key);
    }
  };

  window.__AMV_BRIDGE__ = state;
  window.__AMV_SNAPSHOT_STATUS__ = { live: state, entries: Object.keys(entries).length };
})();
