// Cross-language verification: rebuild bars only from independent Tushare daily
// caches, run the browser engine, and compare every latest factor with the
// published stock snapshot produced by backend/selfcalc.py.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const require = createRequire(import.meta.url);
const Engine = require('../src/solar-engine.js');
const cache = path.resolve(process.argv[2] || 'F:/deepseek会话/formula-re/tushare_cache');
const output = path.resolve(process.argv[3] || path.join(root, 'build/studio-assets/selfcalc-data.js'));
const text = fs.readFileSync(output, 'utf8');
const start = text.indexOf('window.__SOLAR_SELFCALC__=') + 'window.__SOLAR_SELFCALC__='.length;
const published = JSON.parse(text.slice(start).trim().replace(/;$/, ''));
const byCode = new Map();
const days = [];
for (const name of fs.readdirSync(cache).filter(n => /^daily_.*\.json$/.test(n)).sort()) {
  const payload = JSON.parse(fs.readFileSync(path.join(cache, name), 'utf8'));
  if (payload.api === 'daily') days.push({ date: String(payload.params.trade_date), payload });
}
days.sort((a, b) => a.date.localeCompare(b.date));
let rawRows = 0;
for (let dayIndex = 0; dayIndex < days.length; dayIndex++) {
  const payload = days[dayIndex].payload;
  const ix = Object.fromEntries(['ts_code', 'high', 'low', 'close', 'pct_chg', 'vol'].map(k => [k, payload.columns.indexOf(k)]));
  for (const row of payload.items) {
    const code = String(row[ix.ts_code]);
    if (!/\.(SH|SZ|BJ)$/.test(code)) continue;
    rawRows++;
    const nums = [row[ix.high], row[ix.low], row[ix.close], row[ix.pct_chg], row[ix.vol]];
    if (!nums.every(v => typeof v === 'number' && Number.isFinite(v))) continue;
    if (!byCode.has(code)) byCode.set(code, []);
    // stockFactorLines reads indices 2..6: high, low, close, pct, volume.
    byCode.get(code).push([dayIndex, row[1] || 0, nums[0], nums[1], nums[2], nums[3], nums[4], 1]);
  }
}
if (rawRows !== published.coverage.rawRows || days.length !== published.coverage.snapshots || days[0].date !== published.coverage.from.replaceAll('-', '') || days.at(-1).date !== published.coverage.to.replaceAll('-', '')) {
  throw new Error('cache coverage differs from published coverage');
}
const expected = new Map(published.stocks.map(x => [x.code, x]));
const fields = [['buff', 'BUFF'], ['zpen', 'ZPEN'], ['jpen', 'JPEN'], ['rpen', 'RPEN'], ['known', 'KNOWN_SUM']];
let compared = 0, mismatches = 0, maxAbsDiff = 0, nullDisagreements = 0, notLatest = 0;
const examples = [];
for (const [code, bars] of byCode) {
  const got = Engine.stockFactorLines(bars);
  const want = expected.get(code);
  if (!want) continue;
  if (got.KNOWN_SUM.length !== bars.length) throw new Error('row count mismatch ' + code);
  for (const [pyKey, jsKey] of fields) {
    const a = got[jsKey].at(-1), b = want[pyKey];
    compared++;
    if ((a == null) !== (b == null)) {
      nullDisagreements++;
      if (examples.length < 8) examples.push({ code, field: pyKey, js: a, py: b, kind: 'null' });
      continue;
    }
    if (a == null) continue;
    const err = Math.abs(Engine.round(a, 6) - b);
    if (err > maxAbsDiff) maxAbsDiff = err;
    if (err > 1.1e-6) {
      mismatches++;
      if (examples.length < 8) examples.push({ code, field: pyKey, js: a, py: b, err });
    }
  }
}
const result = { engine: Engine.version, snapshots: days.length, first: days[0].date, last: days.at(-1).date, independentRows: rawRows, stocksCompared: byCode.size, fieldsCompared: compared, mismatchedBeyondRounding: mismatches, nullDisagreements, maxAbsDiff, examples };
console.log(JSON.stringify(result));
const report = path.resolve(process.argv[4] || path.join(root, 'capture/selfcalc-engine-crosscheck.json'));
fs.writeFileSync(report, JSON.stringify(result, null, 2));
if (mismatches || nullDisagreements || examples.length) process.exit(1);
