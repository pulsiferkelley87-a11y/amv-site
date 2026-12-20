'use strict';
/**
 * amv-tdxfund —— 腾讯云 SCF（Nodejs18.15，Event 函数 + HTTP 触发器）
 *
 *   GET  https://<trigger>/fund?code=600519
 *   →    { ok, code, name, pe, roe, dividend, mcap, pb, updated_at, cached }
 *
 * 环境变量：TDX_MCP_TOKEN（通达信 MCP 令牌，只存在函数配置里，不会下发到浏览器）
 * 依赖：./tdx_client.cjs（dsh-tdx-tools v0.3.1 的 lib/tdx-client.cjs，MIT）
 * 缓存：函数实例内存 30 分钟（同一个代码重复查不会重复打 TDX）
 */
const client = require('./tdx_client.cjs');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=300',
};
const TTL_MS = 30 * 60 * 1000;
const CACHE = new Map();

function textOf(r) {
  const parts = (r && r.result && Array.isArray(r.result.content)) ? r.result.content : [];
  return parts.map((x) => (x && typeof x.text === 'string' ? x.text : '')).join('\n');
}

/** 从文本里截出第一个完整的 JSON 数组（后面常跟一段 MCP App 元数据，不能一起 parse） */
function firstJsonArray(text) {
  const start = text.indexOf('[');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

function peOf(row, keys) {
  for (const k of Object.keys(row || {})) {
    if (keys.some((p) => k.includes(p))) return row[k];
  }
  return null;
}

function bjNow() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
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

exports.main_handler = async (event, context) => {
  try {
    if (event && String(event.httpMethod || '').toUpperCase() === 'OPTIONS') {
      return { statusCode: 204, headers: CORS, body: '' };
    }
    const raw = param(event, 'code') || '';
    const m = String(raw).match(/(\d{6})/);
    const code = m ? m[1] : '';
    if (!code) return resp(400, { ok: false, msg: '缺少 code 参数（6 位股票代码）' });

    const hit = CACHE.get(code);
    if (hit && Date.now() - hit.ts < TTL_MS) {
      return resp(200, Object.assign({ ok: true, cached: true }, hit.data));
    }

    const c = await client.getClient();
    // 用代码查（带名字会把同名港股排前面）；返回里只认代码完全一致的那行
    const r = await c.callTool('tdx_indicator_select', { message: `${code} 市盈率,ROE,股息率,总市值,市净率` });
    const arr = (firstJsonArray(textOf(r)) || []).filter((row) => String(row.code) === String(code));
    if (!arr.length) return resp(404, { ok: false, msg: '通达信没有返回 ' + code + ' 的指标' });
    const row = arr[0];
    const data = {
      code,
      name: row.sec_name || '',
      pe: peOf(row, ['市盈率']),
      roe: peOf(row, ['净资产收益率', 'ROE']),
      dividend: peOf(row, ['股息率']),
      mcap: peOf(row, ['总市值']),
      pb: peOf(row, ['市净率']),
      updated_at: bjNow(),
    };
    if (CACHE.size > 500) CACHE.clear();
    CACHE.set(code, { ts: Date.now(), data });
    return resp(200, Object.assign({ ok: true, cached: false }, data));
  } catch (e) {
    return resp(502, { ok: false, msg: String((e && e.message) || e).slice(0, 200) });
  }
};
