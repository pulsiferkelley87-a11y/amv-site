/* One-AMV snapshot transport for 小太阳研究台.
 * Fuses the recorded archive with a fresh, public-data-only cloud overlay.
 * Only same-origin official GET queries are served. No credentials are stored here.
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
  const HEARTBEAT_URL = 'https://amv-live-1500351250.cos.ap-guangzhou.myqcloud.com/amv-live/status.json';
  const CLOUD_KIND = 'solar.amv.cloud-status.v1';
  const OVERLAY_KIND = 'solar.amv.live.v1';
  const liveState = { used: false, fingerprint: null, generatedAt: null, heartbeat: null, connection: 'archive', error: null };

  // The cloud collector publishes one atomic data script with the same canonical keys.
  // Overlapping records override the archive; a missing or broken overlay keeps the archive.
  const overlayKeys = new Set();
  try {
    const initial = window.__AMV_LIVE__;
    if (initial && initial.kind === OVERLAY_KIND && initial.status && initial.status.ok && initial.entries) {
      let accepted = 0;
      for (const [key, rec] of Object.entries(initial.entries)) {
        if (String(key).startsWith('/api/') && rec && rec.s === 200 && typeof rec.t === 'string') {
          entries[key] = rec;
          overlayKeys.add(key);
          accepted += 1;
        }
      }
      if (accepted) {
        liveState.used = true;
        liveState.connection = 'loading';
        liveState.fingerprint = initial.fingerprint || null;
        liveState.generatedAt = initial.generatedAt || null;
      }
    }
  } catch (error) {
    liveState.error = String(error && error.message || error);
    console.warn('[AMV cloud] overlay rejected; retaining recorded archive');
  }

  // The server returns sparkline points in batches, grouped by what is visible.
  // Pool real per-key items from one coherent generation so viewport regrouping works.
  const archivePool = Object.create(null);
  const cloudPool = Object.create(null);
  let archiveEnvelope = null;
  let cloudEnvelope = null;
  for (const [recordedKey, recorded] of Object.entries(entries)) {
    if (!recordedKey.startsWith('/api/rank-insights?') || recorded.s !== 200) continue;
    try {
      const body = JSON.parse(recorded.t);
      if (!body || !body.items || Array.isArray(body.items)) continue;
      if (overlayKeys.has(recordedKey)) {
        Object.assign(cloudPool, body.items);
        cloudEnvelope = body;
      } else {
        Object.assign(archivePool, body.items);
        if (!archiveEnvelope) archiveEnvelope = body;
      }
    } catch (_) { /* a non-JSON record stays on the generic miss path */ }
  }
  const rankPool = cloudEnvelope ? cloudPool : archivePool;
  const rankEnvelope = cloudEnvelope || archiveEnvelope;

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
        'X-AMV-Snapshot': liveState.used ? 'cloud+archive' : '1'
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
    notice.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483647;max-width:min(92vw,560px);box-sizing:border-box;display:flex;align-items:center;gap:12px;padding:10px 14px;border:1px solid var(--sol-accent,#6b5428);border-radius:10px;background:var(--sol-card,#1b2028);color:var(--sol-ink,#f2e2bd);font:13px/1.6 system-ui,sans-serif;box-shadow:0 8px 28px #0004';
    const text = document.createElement('span');
    text.textContent = liveState.used
      ? '这项交互暂未包含在云端同步数据中，当前保留最近一次已收录的市场视图。'
      : '这项交互需要实时行情；当前为 2026-12-25 收盘只读快照，部分日期、分类和刷新操作未收录。';
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = '刷新复位';
    reset.style.cssText = 'flex:none;padding:4px 10px;border:1px solid var(--sol-accent,#9e7b33);border-radius:6px;background:var(--sol-card-deep,#2a2112);color:var(--sol-accent-ink,#f4d58d);font:inherit;cursor:pointer';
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
      return Promise.resolve(jsonResponse(JSON.stringify({ error: '只读行情视图未执行写操作。' }), 405));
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
      error: liveState.used ? '该查询未包含在本次云端同步数据中，保留已收录行情。' : '该查询未收录于本次只读档案快照',
      snapshotMiss: true,
      route: pathname
    }), 404));
  };

  // A quiet, truthful status in our own masthead. The heartbeat is public metadata only.
  function clock(iso, withDate) {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    const parts = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(d);
    const n = Object.fromEntries(parts.map(x => [x.type, x.value]));
    return (withDate ? n.month + '-' + n.day + ' ' : '') + n.hour + ':' + n.minute;
  }

  function renderSyncStatus(kind) {
    if (!liveState.used) return;
    const cap = document.querySelector('.sol-edition-cap');
    if (!cap) return;
    const title = cap.querySelector('strong');
    const detail = cap.querySelector('span');
    const success = liveState.heartbeat && liveState.heartbeat.ok ? liveState.heartbeat : null;
    const generated = liveState.generatedAt;
    if (title) title.textContent = '2026 · 云端快照';
    if (detail) {
      detail.dataset.syncState = kind;
      if (kind === 'ok') detail.textContent = '云端已连接 · 校验 ' + clock(success && success.checkedAt || new Date().toISOString(), false);
      else if (kind === 'expired') detail.textContent = '云端登录待续期 · 缓存 ' + clock(success && success.lastSuccessAt || generated, true);
      else detail.textContent = '云端状态待确认 · 缓存 ' + clock(generated, true);
    }
    const footerNote = document.querySelector('.research-disclaimer');
    if (footerNote) footerNote.textContent = '数据为 2026-12-25 收盘市场快照 · 云端定时校验 · 仅供学习研究，不构成任何投资建议';
    const sourceNote = document.getElementById('source-note');
    if (sourceNote) sourceNote.textContent = '公共行情快照 · 不保存登录凭据';
  }

  let heartbeatBusy = false;
  let heartbeatTimer = null;
  async function checkHeartbeat() {
    if (heartbeatBusy) return;
    heartbeatBusy = true;
    try {
      const response = await originalFetch(HEARTBEAT_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!response.ok) throw new Error('heartbeat HTTP ' + response.status);
      const hb = await response.json();
      if (!hb || hb.kind !== CLOUD_KIND) throw new Error('unexpected heartbeat');
      liveState.heartbeat = hb;
      if (liveState.used && hb.ok && hb.fingerprint && liveState.fingerprint && hb.fingerprint !== liveState.fingerprint) {
        const target = String(hb.fingerprint);
        let attempted = null;
        try { attempted = sessionStorage.getItem('solar.amv.reloadTarget'); } catch (_) { /* storage optional */ }
        if (attempted !== target) {
          try { sessionStorage.setItem('solar.amv.reloadTarget', target); } catch (_) { /* storage optional */ }
          const next = new URL(location.href);
          next.searchParams.set('_sync', target);
          location.replace(next.href);
          return;
        }
        liveState.connection = 'unknown';
        renderSyncStatus('unknown');
        return;
      }
      if (hb.ok) {
        liveState.connection = 'ok';
        renderSyncStatus('ok');
      } else {
        liveState.connection = hb.error === 'auth_expired' ? 'expired' : 'error';
        renderSyncStatus(liveState.connection === 'expired' ? 'expired' : 'unknown');
      }
    } catch (error) {
      liveState.connection = 'unknown';
      liveState.error = String(error && error.message || error);
      renderSyncStatus('unknown');
    } finally {
      heartbeatBusy = false;
    }
  }

  function startCloudHeartbeat() {
    renderSyncStatus('unknown');
    if (!heartbeatTimer) heartbeatTimer = setInterval(checkHeartbeat, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkHeartbeat(); });
    window.addEventListener('online', checkHeartbeat);
    const refresh = document.getElementById('refresh-data');
    if (refresh) refresh.addEventListener('click', () => setTimeout(checkHeartbeat, 1200));
    checkHeartbeat();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startCloudHeartbeat, { once: true });
  else startCloudHeartbeat();

  window.__AMV_SNAPSHOT_STATUS__ = {
    schema: snapshot.schema,
    capturedOn: snapshot.capturedOn,
    asOf: snapshot.asOf,
    sessionDate: snapshot.sessionDate,
    hits, misses,
    availableKeys: Object.keys(entries),
    live: liveState,
    overlayKeys: Array.from(overlayKeys),
    checkHeartbeat
  };
})();
