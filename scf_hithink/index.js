'use strict';
/**
 * amv-hithink —— 腾讯云 SCF（Nodejs18.15，Event 函数 + HTTP 触发器）
 *
 *   GET  https://<trigger>/hithink?code=600519
 *   →    { ok, code, thscode, latest:{...}, income:[...], notices:[...], news:[...], updated_at, cached }
 *
 * 环境变量：HITHINK_API_KEY（同花顺金融数据 API Key，只存在函数配置里，不会下发到浏览器）
 * 数据：直连同花顺 fuyao 开放接口（与 @hithink-tech/hithink-finance-cli 同一套端点，X-api-key 认证）
 *   - /api/a-share/financials/income-statements  利润表（季度，累计）
 *   - /api/a-share/financials/indicators        财务指标（最近报告期）
 *   - /api/news/notice/list                     公告
 *   - /api/news/stock/timeline-list             个股新闻
 * 缓存：函数实例内存 30 分钟（同一代码重复查不重复打上游）
 */
const API = 'https://fuyao.aicubes.cn';
const KEY = process.env.HITHINK_API_KEY || '';
const TTL_MS = 30 * 60 * 1000;
const CACHE = new Map();
const LIMIT_INCOME = 8;
const LIMIT_NOTICES = 10;
const LIMIT_NEWS = 8;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=300',
};

function thsCode(code) {
  if (/^6/.test(code)) return code + '.SH';
  if (/^[03]/.test(code)) return code + '.SZ';
  if (/^[489]/.test(code)) return code + '.BJ';
  return code + '.SH';
}

function bjTime(when) {
  const ms = when instanceof Date ? when.getTime() : (when || Date.now());
  const d = new Date(ms + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null;
}

function indicatorsMap(data) {
  const out = {};
  for (const ab of (data && data.abilities) || []) {
    for (const it of ab.indicators || []) out[it.index_id] = num(it.value);
  }
  return out;
}

async function fy(path, params) {
  const url = new URL(path, API);
  for (const k of Object.keys(params || {})) {
    if (params[k] !== undefined && params[k] !== null) url.searchParams.set(k, String(params[k]));
  }
  let resp;
  try {
    resp = await fetch(url, {
      headers: { 'X-api-key': KEY, 'X-THS-Skill-Id': 'Hithink-Finance-CLI', accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new Error('上游请求超时/网络失败: ' + String((e && e.name) || e));
  }
  const text = await resp.text();
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('上游返回非 JSON（HTTP ' + resp.status + '）'); }
  if (!j || j.code !== 0) {
    const code = j && j.code;
    const msg = String((j && j.message) || '').slice(0, 80);
    if (code === 4001 && /daily_limited/i.test(msg)) throw new Error('同花顺今日调用额度已达上限');
    if (code >= 2000 && code < 3000) throw new Error('同花顺 API Key 鉴权失败（' + code + '）');
    throw new Error('同花顺返回错误 ' + code + ' ' + msg);
  }
  return j.data || {};
}

async function build(code) {
  const tc = thsCode(code);
  const [inc, nt, nw] = await Promise.all([
    fy('/api/a-share/financials/income-statements', { thscode: tc, period: 'quarterly', limit: LIMIT_INCOME }),
    fy('/api/news/notice/list', { thscode: tc, ctime: '0', limit: LIMIT_NOTICES, classify: 'all' }),
    fy('/api/news/stock/timeline-list', { thscode: tc, offset: 'first', size: LIMIT_NEWS }),
  ]);

  const income = [];
  let latestQuarter = null;
  for (const row of (inc.item || [])) {
    const qn = Number(String(row.fiscal_period || '').replace(/[^0-9]/g, '')) || 0;
    if (!row.fiscal_year || !qn) continue;
    if (!latestQuarter) latestQuarter = { year: row.fiscal_year, q: qn };
    income.push({
      period: row.fiscal_year + 'Q' + qn,
      revenue: num(row.operating_income),
      net_profit: num(row.parent_holder_net_profit),
      eps: num(row.basic_eps),
    });
  }
  if (!latestQuarter) throw new Error('同花顺没有 ' + code + ' 的财务数据');

  const ind = await fy('/api/a-share/financials/indicators', { thscode: tc, report: latestQuarter.year + '-' + latestQuarter.q });
  const m = indicatorsMap(ind);
  const period = latestQuarter.year + 'Q' + latestQuarter.q;
  const rev = income.find((x) => x.period === period);
  const latest = {
    period,
    revenue: rev ? rev.revenue : null,
    net_profit: rev ? rev.net_profit : null,
    eps: rev ? rev.eps : null,
    roe: m['index_weighted_avg_roe'] ?? null,
    gross_margin: m['sale_gross_margin'] ?? null,
    net_margin: m['sale_net_interest_ratio'] ?? null,
    rev_yoy: m['calculate_operating_income_yoy_growth_ratio'] ?? null,
    np_yoy: m['calculate_parent_holder_net_profit_yoy_growth_ratio'] ?? null,
  };
  const notices = (nt.items || []).map((x) => ({ date: x.date || '', title: x.title || '', url: x.pc_url || '' }));
  const news = (nw.items || []).map((x) => ({
    time: x.publish_time_ms ? bjTime(new Date(x.publish_time_ms)) : '',
    title: x.title || '',
    source: x.source || '',
    summary: String(x.summary || '').replace(/\s+/g, ' ').slice(0, 110),
    url: x.jump_url || '',
  }));
  return { code, thscode: tc, latest, income, notices, news, updated_at: bjTime() };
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
    if (!KEY) return resp(500, { ok: false, msg: '函数未配置 HITHINK_API_KEY' });
    const raw = param(event, 'code') || '';
    const m = String(raw).match(/(\d{6})/);
    const code = m ? m[1] : '';
    if (!code) return resp(400, { ok: false, msg: '缺少 code 参数（6 位股票代码）' });

    const hit = CACHE.get(code);
    if (hit && Date.now() - hit.ts < TTL_MS) return resp(200, Object.assign({ ok: true, cached: true }, hit.data));

    const data = await build(code);
    if (CACHE.size > 200) CACHE.clear();
    CACHE.set(code, { ts: Date.now(), data });
    return resp(200, Object.assign({ ok: true, cached: false }, data));
  } catch (e) {
    return resp(502, { ok: false, msg: String((e && e.message) || e).slice(0, 120) });
  }
};
