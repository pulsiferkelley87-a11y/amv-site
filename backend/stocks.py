#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Fetch the complete A-share lazy chart archive from public quote feeds."""
from __future__ import annotations

import concurrent.futures as cf
import json
import math
import random
import re
import threading
import time
import unicodedata
from datetime import date, datetime, timedelta, timezone

import requests
from pypinyin import Style, lazy_pinyin

from upstream import RefreshError, js_object

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"
TENCENT = "https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get"
SINA = "https://quotes.sina.cn/cn/api/jsonp_v2.php/var%20_x=/CN_MarketDataService.getKLineData"
SINA_LIST = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData"
SINA_COUNT = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeStockCount"
THREAD = threading.local()
PARTS = 24


def local():
    if not hasattr(THREAD, "sessions"):
        tx = requests.Session()
        # The workstation proxy cannot forward the quote host's query; the
        # public feeds are reachable directly (as in the previous collectors).
        tx.trust_env = False
        tx.headers.update({"User-Agent": UA, "Referer": "https://gu.qq.com/", "Accept": "application/json,text/plain,*/*"})
        sx = requests.Session()
        sx.trust_env = False
        sx.headers.update({"User-Agent": UA, "Referer": "https://finance.sina.com.cn/", "Accept": "application/json,text/plain,*/*"})
        THREAD.sessions = (tx, sx)
    return THREAD.sessions


def load_existing(assets_dir):
    text = (assets_dir / "stock-kline-data.js").read_text(encoding="utf-8")
    base = js_object(text, "window.__SOLAR_STOCK_KLINES__=")
    universe_text = (assets_dir / "stock-universe-data.js").read_text(encoding="utf-8")
    start = universe_text.index("window.__SOLAR_STOCK_UNIVERSE__")
    start = universe_text.index("{", start)
    universe, _ = json.JSONDecoder().raw_decode(universe_text[start:])
    return base, universe


def pinyin_letters(text, style):
    raw = "".join(lazy_pinyin(text, style=style, errors="default"))
    folded = "".join(unicodedata.normalize("NFKC", raw).split()).lower()
    return re.sub(r"[^a-z0-9]+", "", folded)


def fetch_universe(log=print):
    """Refresh the public沪深京 directory (names, codes and searchable pinyin)."""
    _, sx = local()
    def get_json(url, params, tries=5):
        last = None
        for attempt in range(tries):
            try:
                r = sx.get(url, params=params, timeout=20)
                r.raise_for_status()
                return r.json()
            except Exception as e:
                last = e
                time.sleep(.6 * (attempt + 1))
        raise RefreshError(f"Sina directory: {type(last).__name__}: {last}")
    raw_total = get_json(SINA_COUNT, {"node": "hs_a"})
    total = int(str(raw_total).strip().strip('"'))
    if total < 5000:
        raise RefreshError(f"Sina directory count unexpectedly small: {total}")
    pages = (total + 99) // 100
    def page(n):
        return get_json(SINA_LIST, {"page": n, "num": 100, "sort": "symbol", "asc": 1, "node": "hs_a", "_s_r_a": "page"})
    rows = []
    with cf.ThreadPoolExecutor(max_workers=6) as pool:
        futs = [pool.submit(page, n) for n in range(1, pages + 1)]
        for i, fut in enumerate(cf.as_completed(futs), 1):
            items = fut.result()
            if not isinstance(items, list) or not items:
                raise RefreshError("Sina directory returned an empty or malformed page")
            rows.extend(items)
            if i % 14 == 0 or i == pages:
                log("universe pages", i, "/", pages, "rows", len(rows))
    dedup = {}
    for x in rows:
        symbol, name = str(x.get("symbol", "")).lower(), str(x.get("name", "")).strip()
        m = re.fullmatch(r"(sh|sz|bj)(\d{6})", symbol)
        if not m or not name:
            continue
        code = m.group(2) + "." + m.group(1).upper()
        dedup[code] = re.sub(r"\s+", "", name)
    entries = []
    for code in sorted(dedup):
        name = dedup[code]
        entries.append([code, name, pinyin_letters(name, Style.FIRST_LETTER), pinyin_letters(name, Style.NORMAL)])
    if len(entries) < 5000:
        raise RefreshError(f"Sina directory coverage unexpectedly small: {len(entries)}")
    payload = {
        "schema": 1, "capturedAt": datetime.now(timezone.utc).isoformat(),
        "source": "新浪财经公开沪深京A股证券列表（直接调用，非原站接口）",
        "total": len(entries), "exchanges": {m: sum(1 for e in entries if e[0].endswith("." + m)) for m in ("SH", "SZ", "BJ")},
        "fields": ["code", "name", "initials", "fullPinyin"], "stocks": entries,
    }
    log("universe refreshed", len(entries), payload["exchanges"])
    return payload


def insight_axis(insights):
    """Use the freshly observed board chart calendar for the new stock archive."""
    dates = None
    for mode in (insights.get("modes") or {}).values():
        for detail in (mode.get("details") or {}).values():
            chart = detail.get("chart")
            if not isinstance(chart, dict) or not isinstance(chart.get("bars"), list):
                continue
            ds = [str(b[0]) for b in chart["bars"]]
            if dates is None:
                dates = ds
            elif ds != dates:
                raise RefreshError("fresh board charts disagree on their trading calendar")
    if not dates or len(dates) != 250 or len(set(dates)) != len(dates) or dates[-1] != insights.get("asOf"):
        raise RefreshError("fresh board chart calendar is incomplete or inconsistent")
    return dates


def fetch_tencent(code, asof):
    tx, _ = local()
    sym = ("sh" if code.endswith(".SH") else "sz") + code[:6]
    beg = (date.fromisoformat(asof) - timedelta(days=650)).isoformat()
    last_error = None
    for attempt in range(3):
        try:
            r = tx.get(TENCENT, params={"param": f"{sym},day,{beg},{asof},640,qfq"}, timeout=(10, 28))
            r.raise_for_status()
            obj = r.json()
            node = (obj.get("data") or {}).get(sym) or {}
            series = "qfqday"
            rows = node.get(series) or []
            if not rows and node.get("day"):
                series, rows = "day", node["day"]
            if obj.get("code") != 0 or not rows:
                raise ValueError(f"empty Tencent series ({obj.get('code')})")
            if rows[-1][0] != asof:
                raise ValueError(f"stale Tencent series ends {rows[-1][0]}")
            return {"rows": rows, "series": series, "provider": "tencent"}
        except Exception as e:
            last_error = e
            time.sleep(.45 * (2 ** attempt) + random.random() * .3)
    raise RuntimeError(f"{code}: Tencent {type(last_error).__name__}: {last_error}")


def fetch_sina(code, asof):
    _, sx = local()
    symbol = "bj" + code[:6]
    last_error = None
    for attempt in range(3):
        try:
            r = sx.get(SINA, params={"symbol": symbol, "scale": "240", "ma": "no", "datalen": "300"}, timeout=22)
            r.raise_for_status()
            txt = r.text
            left, right = txt.find("(["), txt.rfind("])")
            if left < 0 or right < 0:
                raise ValueError("Sina returned no JSONP array")
            rows = json.loads(txt[left + 1:right + 1])
            if not isinstance(rows, list) or not rows or rows[-1].get("day") != asof:
                raise ValueError("empty or stale Sina daily series")
            return {"rows": rows, "series": "day", "provider": "sina"}
        except Exception as e:
            last_error = e
            time.sleep(.5 * (2 ** attempt) + random.random() * .3)
    raise RuntimeError(f"{code}: Sina {type(last_error).__name__}: {last_error}")


def normalize(code, name, payload, dates, asof):
    idx = {d: i for i, d in enumerate(dates)}
    bars = []
    seen = set()
    if payload["provider"] == "tencent":
        prev = None
        for p in payload["rows"]:
            if len(p) < 6 or not re.match(r"^\d{4}-\d{2}-\d{2}$", str(p[0])):
                continue
            op, close, hi, lo, vol = [float(x) for x in p[1:6]]
            pct = (close / prev - 1) * 100 if prev and prev > 0 else 0.0
            prev = close
            # Tencent gives STAR-market volume in shares, other Shanghai/Shenzhen
            # shares in lots. Convert both to lots, then to the archive's 万股.
            lots = vol / 100.0 if code.startswith("688") else vol
            vals = [op, hi, lo, close, lots / 100.0, pct]
            added = normalize_bar(code, idx, seen, str(p[0]), vals, dates, asof)
            if added:
                bars.append(added)
    else:
        prev = None
        for p in payload["rows"]:
            if not isinstance(p, dict):
                continue
            day = str(p.get("day", ""))
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
                continue
            vals0 = [float(p[k]) for k in ("open", "high", "low", "close", "volume")]
            op, hi, lo, close, shares = vals0
            pct = (close / prev - 1) * 100 if prev and prev > 0 else 0.0
            prev = close
            added = normalize_bar(code, idx, seen, day, [op, hi, lo, close, shares / 10000.0, pct], dates, asof)
            if added:
                bars.append(added)
    bars.sort(key=lambda x: x[0])
    if not bars or bars[-1][0] != len(dates) - 1:
        raise ValueError(f"{code}: series does not cover {asof}")
    out = {"name": name, "bars": bars}
    raw = payload["provider"] == "sina" or payload["series"] == "day"
    if raw:
        out["adjustment"] = "raw"
    return out


def normalize_bar(code, idx, seen, day, vals, dates, asof):
    if day not in idx:
        return None
    op, hi, lo, close, vol_10k, pct = vals
    if not all(math.isfinite(x) for x in [op, hi, lo, close, vol_10k, pct]):
        return None
    if min(op, hi, lo, close) <= 0 or vol_10k < 0 or hi + 1e-6 < max(op, close) or lo - 1e-6 > min(op, close):
        return None
    di = idx[day]
    if di in seen:
        return None
    seen.add(di)
    return [di, round(op, 2), round(hi, 2), round(lo, 2), round(close, 2), round(vol_10k, 2), round(pct, 2)]


def fetch_stocks(assets_dir, insights, log=print, workers=8):
    base, _ = load_existing(assets_dir)
    dates = insight_axis(insights)
    asof = insights["asOf"]
    base = dict(base, dates=dates, asOf=asof)
    universe = fetch_universe(log)
    names = {code: meta[1] for code, meta in base.get("index", {}).items()}
    for row in universe.get("stocks") or []:
        if isinstance(row, list) and len(row) >= 2:
            names[str(row[0])] = str(row[1])
    # Newly added constituents outside a previously packed index join the fetch set.
    wanted = set(base.get("index") or {})
    for m in (insights.get("modes") or {}).values():
        for detail in (m.get("details") or {}).values():
            for s in (detail.get("stocks") or {}).get("stocks") or []:
                code = str(s.get("code") or "")
                if re.fullmatch(r"\d{6}\.(SZ|SH|BJ)", code):
                    wanted.add(code)
                    names.setdefault(code, str(s.get("name") or code))
    wanted = sorted(wanted)
    log("stocks requested", len(wanted), "dates", dates[0], dates[-1], "universe", len(names))
    results, failures = {}, []
    def work(code):
        try:
            payload = fetch_sina(code, asof) if code.endswith(".BJ") else fetch_tencent(code, asof)
            return code, normalize(code, names.get(code) or code, payload, dates, asof), None
        except Exception as e:
            return code, None, f"{type(e).__name__}: {e}"
    started = time.time()
    with cf.ThreadPoolExecutor(max_workers=workers) as pool:
        futs = [pool.submit(work, code) for code in wanted]
        for i, fut in enumerate(cf.as_completed(futs), 1):
            code, entry, error = fut.result()
            if error:
                failures.append((code, error))
            else:
                results[code] = entry
            if i % 150 == 0 or i == len(futs):
                log("stocks", i, "/", len(futs), "ok", len(results), "errors", len(failures), "elapsed", round(time.time() - started, 1))
    if failures:
        log("retrying failed stock quotes", len(failures))
        retry = failures[:]
        failures = []
        for code, _ in retry:
            _, entry, error = work(code)
            if error:
                failures.append((code, error))
            else:
                results[code] = entry
            time.sleep(.12)
    if failures:
        raise RefreshError("stock quote failures: " + "; ".join(f"{c}: {e}" for c, e in failures[:8]))
    log("stocks complete", len(results), "bars", sum(len(x["bars"]) for x in results.values()), "elapsed", round(time.time() - started, 1))
    return base, universe, results


def pack_stock_scripts(out_dir, base, universe, results, assets_dir=None):
    codes = sorted(results)
    parts = [[] for _ in range(PARTS)]
    for i, code in enumerate(codes):
        parts[i % PARTS].append(code)
    index = {}
    for i, group in enumerate(parts):
        entries = {}
        for code in group:
            item = results[code]
            raw = item.get("adjustment") == "raw"
            index[code] = [i, item["name"], 1 if raw else 0]
            entries[code] = item["bars"]
        payload = "window.__SOLAR_STOCK_KLINES__.addChunk(" + str(i) + "," + json.dumps(entries, ensure_ascii=False, separators=(",", ":")) + ");\n"
        (out_dir / f"stock-kline-part-{i:02d}.js").write_text(payload, encoding="utf-8")
    meta = {
        "schema": 1, "asOf": base["asOf"],
        "source": "公开日K接口（腾讯、新浪；直接调用，非原站接口）",
        "adjustment": "前复权；标记 raw 的证券为公开未复权序列（新股、无复权事件或北交所）",
        "units": {"price": "元", "volume": "万股", "pct": "%"}, "dates": base["dates"],
        "parts": PARTS, "index": index, "loadedParts": {}, "stocks": {},
    }
    loader = ("window.__SOLAR_STOCK_KLINES__=" + json.dumps(meta, ensure_ascii=False, separators=(",", ":")) + ";\n"
              "(function(D){D.addChunk=function(i,entries){let n=0;for(const code in entries){const meta=D.index[code];if(!meta||meta[0]!==i)continue;const item={name:meta[1],bars:entries[code]};if(meta[2])item.adjustment='raw';D.stocks[code]=item;n++;}D.loadedParts[i]=n;};})(window.__SOLAR_STOCK_KLINES__);\n")
    (out_dir / "stock-kline-data.js").write_text(loader, encoding="utf-8")
    (out_dir / "stock-universe-data.js").write_text(
        "window.__SOLAR_STOCK_UNIVERSE__=" + json.dumps(universe, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    return {"included": len(codes), "bars": sum(len(results[c]["bars"]) for c in codes),
            "parts": PARTS, "raw": sum(1 for c in codes if results[c].get("adjustment") == "raw")}
