'use strict';
/**
 * amv-kline —— 腾讯云 SCF（Nodejs18.15，Event 函数 + HTTP 触发器）
 *
 *   GET  https://<trigger>/kline?code=600519        （个股：沪 6xxxxx / 深 0、3xxxxx / 北交所 92xxxx 等）
 *   GET  https://<trigger>/kline?code=sh000001      （指数可带 sh/sz 前缀：sh000001 上证指数、sz399001 深证成指、
 *                                                    sz399006 创业板指、sh000688 科创50）
 *   →    { ok, code, name, bars:[[date, open, close, high, low, volume], ...], last, updated_at, cached, source }
 *
 * 数据：通达信 TQLEX 日线（TdxShare.PBFXT，Period=4，最近 700 根），与 CI 全市场扫描 chan_dump_bars.py 同一数据源/同一字段序。
 * 覆盖：沪市 6xxxxx、深市 0/3xxxxx、北交所 92xxxx（setcode=2）。
 * 缓存：函数实例内存。交易时段（北京时间 09:15~15:05 的工作日）2 分钟，其余时间 30 分钟。
 * 无第三方依赖（Node 18 全局 fetch）。
 */
const ENDPOINT = 'http://tdxhub.icfqs.com:7615/TQLEX?Entry=TdxShare.PBFXT';
const WANT = 700;
const CACHE = new Map();

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=60',
};

function setcodeOf(code) {
  if (/^6/.test(code)) return 1;        // 沪市主板 / 科创板
  if (/^[03]/.test(code)) return 0;      // 深市主板 / 创业板
  return 2;                              // 北交所：43/83/87/88/92 开头（现行 920xxx）
}

function parseCode(raw) {
  const s = String(raw == null ? '' : raw).trim().toLowerCase();
  const m = s.match(/^(sh|sz|bj)?(\d{6})$/);
  if (!m) return null;
  const prefix = m[1] || '';
  const code = m[2];
  let setcode;
  if (prefix === 'sh') setcode = 1;
  else if (prefix === 'sz') setcode = 0;
  else if (prefix === 'bj') setcode = 2;
  else setcode = setcodeOf(code);
  return { code, setcode, key: prefix + code };
}

function bjTime(when) {
  const ms = when instanceof Date ? when.getTime() : (when || Date.now());
  const d = new Date(ms + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function ttlMs() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const day = d.getUTCDay();
  const hm = d.getUTCHours() * 100 + d.getUTCMinutes();
  const trading = day >= 1 && day <= 5 && hm >= 915 && hm <= 1505;
  return trading ? 2 * 60 * 1000 : 30 * 60 * 1000;
}

function normalizeItem(r) {
  // Item 实测列序: [date, 0, open, high, low, close, amount, amount, volume, ...]
  if (!r || r.length < 9) return null;
  let d = String(r[0] || '');
  if (/^\d{8}$/.test(d)) d = d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8);
  const o = Number(r[2]), h = Number(r[3]), l = Number(r[4]), c = Number(r[5]), v = Number(r[8]);
  if (![o, h, l, c, v].every(Number.isFinite)) return null;
  // 与 chan_dump_bars.py 输出同序：[日期, 开, 收, 高, 低, 量]
  return [d, o, c, h, l, v];
}

async function fetchOnce(code, setcode) {
  const body = {
    Head: { Target: '0', CharSet: 'UTF8' },
    Code: code,
    Setcode: setcode,
    Period: 4,
    Startxh: 0,
    WantNum: WANT,
    TQFlag: 11,
    MPData: 0,
    HasAttachInfo: 1,
    HasLtgb: 0,
    ForRefresh: 0,
    HasIpoPrice: 0,
  };
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      const text = await r.text();
      if (!r.ok || text.startsWith('E|')) throw new Error('上游 TQLEX 返回异常（HTTP ' + r.status + '）');
      let j;
      try { j = JSON.parse(text); } catch { throw new Error('上游返回非 JSON'); }
      return j;
    } catch (e) {
      lastErr = e;
      if (attempt === 0) await new Promise((res) => setTimeout(res, 300));
    }
  }
  throw new Error('上游请求失败: ' + String((lastErr && lastErr.name) || lastErr));
}

async function build(p) {
  const j = await fetchOnce(p.code, p.setcode);
  const list = Array.isArray(j && j.ListItem) ? j.ListItem : [];
  const bars = [];
  for (const x of list) {
    const b = normalizeItem(x && x.Item);
    if (b) bars.push(b);
  }
  bars.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  if (!bars.length) {
    const err = new Error('没有找到 ' + p.key + ' 的日线数据（代码可能有误）');
    err.status = 404;
    throw err;
  }
  const out = bars.length > WANT ? bars.slice(-WANT) : bars;
  const att = (j && j.AttachInfo) || {};
  return {
    code: p.key,
    name: String(att.Name || ''),
    bars: out,
    last: out[out.length - 1][0],
    count: out.length,
    updated_at: bjTime(),
    source: '通达信 TQLEX 日线',
  };
}

function param(event, name) {
  const e = event || {};
  for (const key of ['queryStringParameters', 'queryString', 'query']) {
    const q = e[key];
    if (q && typeof q === 'object' && q[name] != null) return String(q[name]);
    if (typeof q === 'string') {
      const m = q.match(new RegExp('(?:^|&)' + name + '=([^&]*)'));
      if (m) { try { return decodeURIComponent(m[1]); } catch { return m[1]; } }
    }
  }
  return '';
}

function resp(statusCode, obj) {
  return { statusCode, headers: CORS, body: JSON.stringify(obj), isBase64Encoded: false };
}

exports.main_handler = async (event) => {
  try {
    if (event && String(event.httpMethod || '').toUpperCase() === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
    const raw = param(event, 'code') || '';
    const p = parseCode(raw);
    if (!p) return resp(400, { ok: false, msg: '缺少 code 参数（6 位股票代码，指数可带 sh/sz 前缀）' });

    const hit = CACHE.get(p.key);
    if (hit && Date.now() - hit.ts < ttlMs()) return resp(200, Object.assign({ ok: true, cached: true }, hit.data, { cached: true }));

    const data = await build(p);
    if (CACHE.size > 500) CACHE.clear();
    CACHE.set(p.key, { ts: Date.now(), data });
    return resp(200, Object.assign({ ok: true, cached: false }, data, { cached: false }));
  } catch (e) {
    const status = (e && e.status) || 502;
    const msg = String((e && e.message) || e).slice(0, 160);
    return resp(status, { ok: false, msg });
  }
};
