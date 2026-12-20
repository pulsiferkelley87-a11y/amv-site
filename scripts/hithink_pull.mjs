#!/usr/bin/env node
/**
 * hithink_pull.mjs —— 同花顺金融数据快照（GitHub Actions / 本机都能跑）
 *
 * 数据来自 @hithink-tech/hithink-finance-cli（同 DSH 插件 dsh-finance 用的同一个 CLI）。
 * 认证：环境变量 HITHINK_FINANCE_API_KEY（或 CI 里先 `auth login --method api-key --api-key-stdin`）。
 * 本机调试：设 HITHINK_MAIN 指向 dist/cli/main.js，则用 node 直接跑它。
 *
 * 输出 hithink_live.json：
 *   { updated_at, source, watch:[{code, name, thscode, latest:{period, revenue, net_profit, eps, roe, gross_margin, net_margin, rev_yoy, np_yoy}, income:[...], notices:[...], news:[...]}], errors:[] }
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.env.HITHINK_OUT || path.join(process.cwd(), 'hithink_live.json');
const MAIN = process.env.HITHINK_MAIN || '';
const NODE_BIN = process.execPath;

// 观察池：与 scripts/tdx_pull.cjs 的 STOCKS 保持一致
const STOCKS = [
  ['贵州茅台', '600519'],
  ['宁德时代', '300750'],
  ['中国平安', '601318'],
  ['招商银行', '600036'],
  ['比亚迪', '002594'],
  ['长江电力', '600900'],
  ['五粮液', '000858'],
  ['美的集团', '000333'],
  ['恒瑞医药', '600276'],
  ['中芯国际', '688981'],
];

const LIMIT_INCOME = Number(process.env.HITHINK_INCOME_LIMIT || 8);
const LIMIT_NOTICES = Number(process.env.HITHINK_NOTICE_LIMIT || 10);
const LIMIT_NEWS = Number(process.env.HITHINK_NEWS_LIMIT || 8);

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

function runCli(args, timeoutMs = 60000) {
  const argv = MAIN ? [MAIN, ...args] : args;
  const cmd = MAIN ? NODE_BIN : (process.env.HITHINK_BIN || 'hithink-finance');
  const r = spawnSync(cmd, argv, {
    encoding: 'utf8',
    timeout: timeoutMs,
    env: { ...process.env, HITHINK_FINANCE_NO_WORKER: '1' },
    maxBuffer: 32 * 1024 * 1024,
  });
  const raw = (r.stdout || '').trim();
  if (r.error) return { ok: false, error: String(r.error.message || r.error) };
  try {
    const j = JSON.parse(raw.slice(raw.indexOf('{')));
    return j;
  } catch {
    return { ok: false, error: 'bad json: ' + raw.slice(0, 200) + ' | ' + String(r.stderr || '').slice(0, 200) };
  }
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

const errors = [];
const watch = [];

for (const [name, code] of STOCKS) {
  const tc = thsCode(code);
  const item = { code, name, thscode: tc, latest: null, income: [], notices: [], news: [] };

  // 1) 利润表（季度，累计口径）：最近 8 个报告期
  const inc = runCli(['financials', 'income', '--thscode', tc, '--period', 'quarterly', '--limit', String(LIMIT_INCOME), '--format', 'json']);
  let latestQuarter = null; // {year, q}
  if (inc.ok && inc.data && Array.isArray(inc.data.item)) {
    for (const row of inc.data.item) {
      const qn = Number(String(row.fiscal_period || '').replace(/[^0-9]/g, '')) || 0;
      const label = `${row.fiscal_year}Q${qn}`;
      item.income.push({
        period: label,
        revenue: num(row.operating_income),
        net_profit: num(row.parent_holder_net_profit),
        eps: num(row.basic_eps),
      });
      if (!latestQuarter && row.fiscal_year && qn) latestQuarter = { year: row.fiscal_year, q: qn };
    }
  } else {
    errors.push({ code, step: 'income', error: (inc.error && (inc.error.message || inc.error.code)) || 'failed' });
  }

  // 2) 财务指标（最近报告期）：成长 / 盈利
  if (latestQuarter) {
    const ind = runCli(['financials', 'indicators', '--thscode', tc, '--report', `${latestQuarter.year}-${latestQuarter.q}`, '--format', 'json']);
    if (ind.ok && ind.data) {
      const m = indicatorsMap(ind.data);
      const rev = item.income.find((x) => x.period === `${latestQuarter.year}Q${latestQuarter.q}`);
      item.latest = {
        period: `${latestQuarter.year}Q${latestQuarter.q}`,
        revenue: rev ? rev.revenue : null,
        net_profit: rev ? rev.net_profit : null,
        eps: rev ? rev.eps : null,
        roe: m['index_weighted_avg_roe'] ?? null,
        gross_margin: m['sale_gross_margin'] ?? null,
        net_margin: m['sale_net_interest_ratio'] ?? null,
        rev_yoy: m['calculate_operating_income_yoy_growth_ratio'] ?? null,
        np_yoy: m['calculate_parent_holder_net_profit_yoy_growth_ratio'] ?? null,
      };
    } else {
      errors.push({ code, step: 'indicators', error: (ind.error && (ind.error.message || ind.error.code)) || 'failed' });
    }
  }

  // 3) 公告
  const nt = runCli(['news', 'notice-list', '--thscode', tc, '--ctime', '0', '--limit', String(LIMIT_NOTICES), '--format', 'json']);
  if (nt.ok && nt.data && Array.isArray(nt.data.items)) {
    item.notices = nt.data.items.map((x) => ({ date: x.date || '', title: x.title || '', url: x.pc_url || '' }));
  } else {
    errors.push({ code, step: 'notice-list', error: (nt.error && (nt.error.message || nt.error.code)) || 'failed' });
  }

  // 4) 个股新闻（时间线）
  const nw = runCli(['news', 'stock-timeline-list', '--thscode', tc, '--offset', 'first', '--size', String(LIMIT_NEWS), '--format', 'json']);
  if (nw.ok && nw.data && Array.isArray(nw.data.items)) {
    item.news = nw.data.items.map((x) => ({
      time: x.publish_time_ms ? bjTime(new Date(x.publish_time_ms)) : '',
      title: x.title || '',
      source: x.source || '',
      summary: String(x.summary || '').replace(/\s+/g, ' ').slice(0, 110),
      url: x.jump_url || '',
    }));
  } else {
    errors.push({ code, step: 'stock-timeline-list', error: (nw.error && (nw.error.message || nw.error.code)) || 'failed' });
  }

  watch.push(item);
  console.log(`[OK] ${code} ${name}: income=${item.income.length} notices=${item.notices.length} news=${item.news.length} latest=${item.latest ? item.latest.period : '-'}`);
}

const out = {
  updated_at: bjTime(),
  source: '同花顺金融数据（hithink-finance-cli）',
  watch,
  errors,
};
fs.writeFileSync(OUT, JSON.stringify(out), 'utf8');
console.log(`wrote ${OUT} ${fs.statSync(OUT).size} B, errors=${errors.length}`);
if (errors.length && errors.length >= watch.length * 2) {
  console.error('too many errors, fail the job');
  process.exit(1);
}
