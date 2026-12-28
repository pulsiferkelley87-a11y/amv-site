/*
 * Solar data boot: load the latest immutable data release, then the page's
 * self-authored application scripts. If the manifest or release is unavailable
 * (for example on a fresh checkout before its first refresh), fall back to the
 * checked-in static archive in studio-assets. No credentials or upstream URLs.
 */
(function () {
  'use strict';
  var page = /\/amv\.html$/i.test(location.pathname) ? 'amv' : 'insights';
  var isAmv = page === 'amv';
  var marker = isAmv ? 'amv' : 'insights';
  var staticData = 'studio-assets/' + (isAmv ? 'amv-data.js' : 'insights-data.js');
  var staticUniverse = 'studio-assets/stock-universe-data.js';
  var manifestUrl = new URL('studio-data/manifest.json', document.baseURI).href;
  var staticBase = new URL('studio-assets/', document.baseURI).href;
  var appScripts = Array.prototype.map.call(
    document.querySelectorAll('script[data-solar-app]'),
    function (s) { return s.getAttribute('data-src'); }
  ).filter(Boolean);

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = function () { resolve(); };
      s.onerror = function () { s.remove(); reject(new Error('加载脚本失败: ' + src)); };
      (document.head || document.documentElement).appendChild(s);
    });
  }

  function waitForGlobal(key) {
    return function () { return !!window[key]; };
  }

  function trace(step, detail) {
    var log = window.__SOLAR_DATA_TRACE__ || (window.__SOLAR_DATA_TRACE__ = []);
    log.push(step + (detail ? ': ' + String(detail).slice(0, 160) : ''));
  }

  function readManifest() {
    if (!window.fetch) return Promise.resolve(null);
    return window.fetch(manifestUrl, { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('manifest HTTP ' + r.status); return r.json(); })
      .then(function (m) {
        if (!m || m.schema !== 1 || !/^[A-Za-z0-9_-]+$/.test(String(m.release || '')) || !m.files) throw new Error('manifest 无效');
        var wanted = isAmv ? 'amv-data.js' : 'insights-data.js';
        if (!m.files[wanted]) throw new Error('manifest 缺少数据入口');
        return m;
      })
      .catch(function (err) { trace('manifest-error', err && err.message); return null; });
  }

  function releaseScript(name, release) {
    if (!/^[A-Za-z0-9_.-]+$/.test(String(name || ''))) throw new Error('数据文件名无效');
    return new URL('releases/' + encodeURIComponent(release) + '/' + name, manifestUrl).href;
  }

  function boot() {
    var manifest = null;
    trace('start', location.pathname);
    return readManifest().then(function (m) {
      manifest = m;
      trace(m ? 'manifest-ok' : 'manifest-null', m && m.release);
      if (!m) {
        return loadScript(staticData).then(function () {
          return isAmv ? null : loadScript(staticUniverse).then(function () {
            if (!window.__SOLAR_STOCK_UNIVERSE__) throw new Error('静态股票目录未初始化');
          });
        });
      }
      var fileName = isAmv ? 'amv-data.js' : 'insights-data.js';
      return loadScript(releaseScript(fileName, m.release)).then(function () {
        var globalName = isAmv ? '__SOLAR_AMV__' : '__SOLAR_INSIGHTS__';
        if (!window[globalName]) throw new Error('版本化数据未初始化');
        if (!isAmv) {
          return loadScript(releaseScript('stock-universe-data.js', m.release)).then(function () {
            if (!window.__SOLAR_STOCK_UNIVERSE__) throw new Error('版本化股票目录未初始化');
          });
        }
      }).then(function () {
        var sections = m.asOfBySection || {};
        window.__SOLAR_DATA_RUNTIME__ = {
          source: 'release', manifest: m, asOf: sections[page] || m.asOf, asOfBySection: m.asOfBySection || null,
          release: m.release,
          stockBase: new URL('releases/' + encodeURIComponent(m.release) + '/', manifestUrl).href
        };
      }).catch(function (err) {
        trace('release-error', err && err.message);
        // A partially loaded/failed release must not leak a half-initialized global.
        try { delete window[isAmv ? '__SOLAR_AMV__' : '__SOLAR_INSIGHTS__']; } catch (_) {}
        try { delete window.__SOLAR_STOCK_UNIVERSE__; } catch (_) {}
        window.__SOLAR_DATA_RUNTIME__ = { source: 'static-fallback', stockBase: staticBase };
        return loadScript(staticData).then(function () {
          return isAmv ? null : loadScript(staticUniverse).then(function () {
            if (!window.__SOLAR_STOCK_UNIVERSE__) throw new Error('静态股票目录未初始化');
          });
        });
      });
    }).catch(function (err) {
      trace('fallback-error', err && err.message);
      window.__SOLAR_DATA_RUNTIME__ = { source: 'static-fallback', stockBase: staticBase };
      return loadScript(staticData);
    }).then(function () {
      if (!window.__SOLAR_DATA_RUNTIME__) window.__SOLAR_DATA_RUNTIME__ = { source: 'static-fallback', stockBase: staticBase };
      var key = isAmv ? '__SOLAR_AMV__' : '__SOLAR_INSIGHTS__';
      if (!window[key]) throw new Error('归档数据为空');
      return appScripts.reduce(function (chain, src) {
        return chain.then(function () { return loadScript(src); });
      }, Promise.resolve());
    }).then(function () {
      window.__SOLAR_DATA_BOOT__ = { ok: true, source: window.__SOLAR_DATA_RUNTIME__.source, asOf: window.__SOLAR_DATA_RUNTIME__.asOf || null };
      try { document.dispatchEvent(new CustomEvent('solar:data-ready', { detail: window.__SOLAR_DATA_BOOT__ })); } catch (_) {}
    }).catch(function (err) {
      window.__SOLAR_DATA_BOOT__ = { ok: false, error: String(err && err.message || err) };
      if (window.console && console.error) console.error('研究台数据启动失败', err);
    });
  }

  boot();
})();
