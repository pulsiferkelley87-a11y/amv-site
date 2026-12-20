#!/usr/bin/env node
/**
 * tdx_pull.cjs —— 通达信 MCP 数据快照（GitHub Actions 定时跑）
 *
 * 依赖：./tdx_client.cjs（取自 dsh-tdx-tools v0.3.1 的 lib/tdx-client.cjs，MIT）
 * 凭证：环境变量 TDX_MCP_TOKEN（仓库 Secret，形如 TDX-xxxx）
 * 输出：tdx_live.json
 *   { updated_at, source, watch, indicators:[{code,name,pe,roe,div,...}], macro:[{key,rows:[{name,date,value}]}], errors:[] }
 */
'use strict';
const fs = require('fs');
const path = require('path');
const client = require('./tdx_client.cjs');

const OUT = process.env.TDX_OUT || path.join(process.cwd(), 'tdx_live.json');

// 观察池：想改就改这里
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

const MACRO = [
  ['CPI', '中国|20240101|20261231||CPI'],
  ['PPI', '中国|20240101|20261231||PPI'],
  ['GDP', '中国|20240101|20261231||GDP'],
  ['M2', '中国|20240101|20261231||M2'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

/** 从文本里截出第一个完整的 JSON 对象（后面可能跟 MCP App 元数据） */
function firstJsonObject(text) {
  const start = text.indexOf('{');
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
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

/** 宏观返回 JSON：{ok, data:[[指标名称,指标完整路径,日期,指标值],...]}，第一列常留空表示沿用上一行 */
function parseMacro(text) {
  const rows = [];
  let table = null;
  const obj = firstJsonObject(text);
  if (obj && Array.isArray(obj.data)) table = obj.data;
  if (!table) {
    table = text.split(/\r?\n/).filter((l) => l.trim().startsWith('|'))
      .map((l) => l.trim().split('|').slice(1, -1).map((s) => s.trim()));
  }
  let last = '';
  for (const cells of table) {
    if (!Array.isArray(cells) || cells.length < 4) continue;
    if (cells[0] === '指标名称') continue;
    const name = cells[0] || last;
    if (cells[0]) last = cells[0];
    const date = String(cells[2] || '').trim();
    const value = String(cells[3] || '').trim();
    if (!name || !/^\d{6,8}$/.test(date) || !value) continue;
    const short = name.replace(/^.*->\s*/, '').replace(/^S0-.*->\s*/, '');
    rows.push({ name: short, date, value });
  }
  return rows;
}

function peOf(row, keys) {
  for (const k of Object.keys(row || {})) {
    if (keys.some((p) => k.includes(p))) return row[k];
  }
  return null;
}

(async () => {
  if (!process.env.TDX_MCP_TOKEN) {
    console.error('缺少环境变量 TDX_MCP_TOKEN');
    process.exit(1);
  }
  const c = await client.getClient();
  const out = {
    updated_at: '',
    source: 'tse MCP https://txmcp.tdx.com.cn:3001/txmcp (dsh-tdx-tools client)',
    watch: STOCKS.map(([n, code]) => ({ name: n, code })),
    indicators: [],
    macro: [],
    errors: [],
  };
  out.source = 'TDX MCP https://txmcp.tdx.com.cn:3001/txmcp (dsh-tdx-tools client)';

  for (const [name, code] of STOCKS) {
    try {
      // 用代码查（带名字会把同名港股排前面，比如 中国平安→02318）；返回后只认代码完全一致的那行
      const r = await c.callTool('tdx_indicator_select', { message: `${code} 市盈率,ROE,股息率,总市值,市净率` });
      const arr = (firstJsonArray(textOf(r)) || []).filter((row) => String(row.code) === String(code));
      if (!arr.length) throw new Error('返回结果里没有 ' + code);
      for (const row of arr) {
        out.indicators.push({
          want: name,
          code: String(row.code || code),
          sec_name: row.sec_name || name,
          market: row.market,
          pe: peOf(row, ['市盈率']),
          roe: peOf(row, ['净资产收益率', 'ROE']),
          dividend: peOf(row, ['股息率']),
          mcap: peOf(row, ['总市值']),
          pb: peOf(row, ['市净率']),
          raw: row,
        });
      }
      console.log('[ok] indicator', name, arr.length);
    } catch (e) {
      out.errors.push(`indicator ${name}: ${e.message}`);
      console.log('[fail] indicator', name, e.message);
    }
    await sleep(200);
  }

  for (const [key, query] of MACRO) {
    try {
      const r = await c.callTool('wenda_macro_query', { query });
      const rows = parseMacro(textOf(r));
      out.macro.push({ key, rows: rows.slice(0, 60) });
      console.log('[ok] macro', key, rows.length);
    } catch (e) {
      out.errors.push(`macro ${key}: ${e.message}`);
      console.log('[fail] macro', key, e.message);
    }
    await sleep(200);
  }

  // 北京时间
  const bj = new Date(Date.now() + 8 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  out.updated_at = bj;
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.log('wrote', OUT, fs.statSync(OUT).size, 'B', 'ok:', out.indicators.length, 'macro:', out.macro.reduce((a, m) => a + m.rows.length, 0), 'errors:', out.errors.length);
  await client.closeClient();
  if (!out.indicators.length && !out.macro.length) process.exit(2);
  process.exit(0);
})().catch((e) => { console.error('FATAL', e && e.stack || e); process.exit(1); });
