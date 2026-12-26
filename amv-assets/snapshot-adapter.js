/* One-AMV static snapshot adapter.
 * Intercepts only same-origin API calls made by the official front-end.
 * All other requests keep the browser's normal fetch behaviour.
 * No credentials, cookies, tokens or write operations are embedded here.
 */
(() => {
  'use strict';
  const snapshot = window.__AMV_SNAPSHOT__;
  if (!snapshot || !snapshot.entries) throw new Error('One-AMV snapshot data missing');
  const entries = Object.assign(Object.create(null), snapshot.entries);
  const misses = [];
  const hits = Object.create(null);
  const warned = new Set();
  const originalFetch = window.fetch.bind(window);
  // The server returns sparkline points in batches, grouped by what is visible
  // in each table. A different viewport asks for different batch boundaries.
  // Pool the real per-key items from all recorded batches so any grouping of
  // those same keys can be answered without inventing or interpolating data.
  const rankPool = Object.create(null);
  let rankEnvelope = null;
  for (const [recordedKey, recorded] of Object.entries(entries)) {
    if (!recordedKey.startsWith('/api/rank-insights?') || recorded.s !== 200) continue;
    try {
      const body = JSON.parse(recorded.t);
      if (!body || !body.items || Array.isArray(body.items)) continue;
      Object.assign(rankPool, body.items);
      if (!rankEnvelope) rankEnvelope = body;
    } catch (_) { /* a non-JSON record stays on the generic miss path */ }
  }

  function canonical(input) {
    const raw = typeof input === 'string'
      ? input
      : input instanceof URL ? input.href : input && input.url;
    const url = new URL(raw, document.baseURI);
    const params = new URLSearchParams(url.search);
    params.delete('catalog_token'); // the catalog is already in the full response
    params.sort();
    const query = params.toString();
    return url.pathname + (query ? '?' + query : '');
  }

  function jsonResponse(text, status, extraHeaders) {
    return new Response(text, {
      status: status || 200,
      headers: Object.assign({
        'Content-Type': 'application/json; charset=utf-8',
        'X-AMV-Snapshot': '1'
      }, extraHeaders || {})
    });
  }

  let notice = null;
  function showArchiveNotice() {
    if (notice || !document.body) return;
    notice = document.createElement('div');
    notice.id = 'amv-archive-notice';
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    notice.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483647;max-width:min(92vw,560px);box-sizing:border-box;display:flex;align-items:center;gap:12px;padding:10px 14px;border:1px solid #6b5428;border-radius:10px;background:#1b2028;color:#f2e2bd;font:13px/1.6 system-ui,sans-serif;box-shadow:0 8px 28px #000a';
    const text = document.createElement('span');
    text.textContent = '这项交互需要实时行情；当前为 2026-12-25 收盘只读快照，部分日期、分类和刷新操作未收录。';
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = '刷新复位';
    reset.style.cssText = 'flex:none;padding:4px 10px;border:1px solid #9e7b33;border-radius:6px;background:#2a2112;color:#f4d58d;font:inherit;cursor:pointer';
    reset.addEventListener('click', () => location.reload());
    notice.append(text, reset);
    document.body.appendChild(notice);
  }

  function recordMiss(kind, key) {
    misses.push({ kind, key, at: Date.now() });
    if (!warned.has(key)) {
      warned.add(key);
      console.warn('[AMV snapshot] 未收录的只读查询（返回空占位）:', key);
    }
    if (kind !== 'non-read') showArchiveNotice();
  }

  window.fetch = function amvSnapshotFetch(input, init) {
    let url;
    try { url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, document.baseURI); }
    catch (_) { return originalFetch(input, init); }
    if (url.origin !== location.origin) return originalFetch(input, init);
    const pathname = url.pathname;
    if (pathname === '/account/menu/' || pathname === '/account/menu') {
      // The official scripts probe this endpoint when IndexedDB is available.
      // A non-OK response cleanly disables that optional display cache.
      return Promise.resolve(jsonResponse('{}', 404, { 'X-AMV-Optional-Cache': 'disabled-in-snapshot' }));
    }
    if (!pathname.startsWith('/api/')) return originalFetch(input, init);
    const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      recordMiss('non-read', pathname);
      return Promise.resolve(jsonResponse(JSON.stringify({ error: '档案快照仅包含只读查询，未执行写操作。' }), 405));
    }
    const key = canonical(input);
    const hit = entries[key];
    if (hit) {
      hits[key] = (hits[key] || 0) + 1;
      return Promise.resolve(jsonResponse(hit.t, hit.s, { 'X-AMV-Snapshot-Key': key }));
    }
    if (pathname === '/api/rank-insights' && rankEnvelope) {
      const wanted = (url.searchParams.get('keys') || '').split(',').filter(Boolean);
      const items = Object.create(null);
      for (const itemKey of wanted) {
        if (Object.prototype.hasOwnProperty.call(rankPool, itemKey)) items[itemKey] = rankPool[itemKey];
      }
      if (Object.keys(items).length) {
        hits[key + ' [pooled]'] = (hits[key + ' [pooled]'] || 0) + 1;
        const merged = Object.assign({}, rankEnvelope, { items });
        return Promise.resolve(jsonResponse(JSON.stringify(merged), 200, {
          'X-AMV-Snapshot-Key': key + ' [pooled]',
          'X-AMV-Snapshot-Recorded-Items': String(Object.keys(items).length) + '/' + String(wanted.length)
        }));
      }
    }
    recordMiss('api', key);
    return Promise.resolve(jsonResponse(JSON.stringify({
      error: '该查询未收录于本次只读档案快照',
      snapshotMiss: true,
      route: pathname
    }), 404));
  };

  window.__AMV_SNAPSHOT_STATUS__ = {
    schema: snapshot.schema,
    capturedOn: snapshot.capturedOn,
    asOf: snapshot.asOf,
    sessionDate: snapshot.sessionDate,
    hits, misses,
    availableKeys: Object.keys(entries)
  };
})();
