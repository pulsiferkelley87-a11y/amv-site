#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the self-calculated research snapshot from independently sourced bars.

Input is the local Tushare Pro daily response cache created by formula-re's
research session. No OneChart response is read here. The output is deliberately
labelled a stock-level research calculation: the verified formula arithmetic
was validated on sector series; a stock-level aggregate is not an upstream
official score and is never presented as one.
"""
from __future__ import annotations

import argparse
import json
import math
import statistics
from collections import defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE_VERSION = "solar-engine-v1"


def clip(x, lo, hi):
    return max(lo, min(hi, x))


def r6(x):
    if x is None or not math.isfinite(x):
        return None
    z = round(float(x), 6)
    return 0 if z == 0 else z


def mean_or_none(values):
    return sum(values) / len(values) if values else None


def load_universe(path):
    names = {}
    if not path.exists():
        return names
    text = path.read_text(encoding="utf-8")
    value, _ = json.JSONDecoder().raw_decode(text[text.index("=") + 1:].lstrip())
    for code, name, *_ in value.get("stocks", []):
        names[code] = name
    return names


def read_cache(cache_dir):
    days = {}
    for path in sorted(Path(cache_dir).glob("daily_*.json")):
        payload = json.loads(path.read_text(encoding="utf-8"))
        if payload.get("api") != "daily":
            continue
        date = str(payload["params"]["trade_date"])
        columns = payload["columns"]
        required = ("ts_code", "trade_date", "high", "low", "close", "pct_chg", "vol")
        index = {name: columns.index(name) for name in required}
        rows = []
        for item in payload["items"]:
            code = str(item[index["ts_code"]])
            if code.endswith((".SH", ".SZ", ".BJ")):
                rows.append((code, item[index["high"]], item[index["low"]],
                             item[index["close"]], item[index["pct_chg"]], item[index["vol"]]))
        days[date] = rows
    return days


def calculate(days, names):
    states = {}
    history = {
        "dates": [], "avgBuff": [], "avgZpen": [], "avgJpen": [], "avgRpen": [],
        "avgKnown": [], "buffCount": [], "zpenCount": [], "jpenCount": [], "rpenCount": [], "riskCount": [],
        "eligibleKnown": [], "rawRows": [],
    }
    dates = sorted(days)
    for date in dates:
        accum = defaultdict(list)
        for code, hi, lo, close, pct, vol in days[date]:
            if not all(isinstance(x, (int, float)) and math.isfinite(x) for x in (hi, lo, close, pct, vol)):
                continue
            st = states.get(code)
            if st is None:
                st = {"nine": deque(maxlen=9), "returns": deque(maxlen=45), "k": 50.0, "d": 50.0,
                      "prevJ": None, "prevRsi": None, "prevClose": None, "prevVol": None}
                states[code] = st
            st["nine"].append((hi, lo, close))
            h9 = max(x[0] for x in st["nine"])
            l9 = min(x[1] for x in st["nine"])
            rsv = 50.0 if h9 == l9 else (close - l9) / (h9 - l9) * 100.0
            st["k"] = st["k"] * 2.0 / 3.0 + rsv / 3.0
            st["d"] = st["d"] * 2.0 / 3.0 + st["k"] / 3.0
            j = 3.0 * st["k"] - 2.0 * st["d"]
            rsi3 = None
            if st["prevClose"] is not None:
                # Wilder-style smoothing in the same form as the studio chart.
                st.setdefault("au", 0.0)
                st.setdefault("ad", 0.0)
                delta = close - st["prevClose"]
                st["au"] = (st["au"] * 2.0 + max(delta, 0.0)) / 3.0
                st["ad"] = (st["ad"] * 2.0 + max(-delta, 0.0)) / 3.0
                rsi3 = st["au"] / (st["au"] + st["ad"]) * 100.0 if (st["au"] + st["ad"]) else 50.0

            buff = None
            pv = st["prevVol"]
            if pv is not None and pv > 0 and vol >= 0:
                buff = clip(3.0 * (vol / pv - 5.0), 0.0, 10.0)
            st["returns"].append(float(pct))
            zpen = None
            if len(st["returns"]) == 45:
                sd = statistics.stdev(st["returns"])
                if sd > 0:
                    mean = statistics.fmean(st["returns"])
                    zpen = -10.0 * clip(((pct - mean) / sd - 2.5) / 0.7, 0.0, 1.0)
            jpen = None if st["prevJ"] is None else -20.0 * clip((st["prevJ"] - 19.0) / 11.0, 0.0, 1.0)
            rpen = None if st["prevRsi"] is None else -30.0 * clip((st["prevRsi"] - 29.0) / 11.0, 0.0, 1.0)
            known = None
            if None not in (buff, zpen, jpen, rpen):
                known = buff + zpen + jpen + rpen
            st["prevJ"] = j
            st["prevRsi"] = rsi3
            st["prevClose"] = close
            st["prevVol"] = vol
            st["latest"] = {
                "code": code, "name": names.get(code, code), "date": date,
                "close": r6(close), "pct": r6(pct), "volRatio": r6(vol / pv) if pv else None,
                "buff": r6(buff), "zpen": r6(zpen), "jpen": r6(jpen), "rpen": r6(rpen),
                "known": r6(known),
            }
            for key, value in (("buff", buff), ("zpen", zpen), ("jpen", jpen), ("rpen", rpen), ("known", known)):
                if value is not None:
                    accum[key].append(value)
            if any(v is not None and v < -1e-12 for v in (zpen, jpen, rpen)):
                accum["risk"].append(1)
        history["dates"].append(f"{date[:4]}-{date[4:6]}-{date[6:]}")
        history["rawRows"].append(len(days[date]))
        for key, field in (("buff", "avgBuff"), ("zpen", "avgZpen"), ("jpen", "avgJpen"), ("rpen", "avgRpen"), ("known", "avgKnown")):
            history[field].append(r6(mean_or_none(accum[key])))
        history["eligibleKnown"].append(len(accum["known"]))
        history["buffCount"].append(sum(v > 1e-12 for v in accum["buff"]))
        history["zpenCount"].append(sum(v < -1e-12 for v in accum["zpen"]))
        history["jpenCount"].append(sum(v < -1e-12 for v in accum["jpen"]))
        history["rpenCount"].append(sum(v < -1e-12 for v in accum["rpen"]))
        history["riskCount"].append(len(accum["risk"]))
    rows = [s["latest"] for c, s in sorted(states.items()) if s.get("latest", {}).get("date") == dates[-1]]
    return rows, history


def build(cache_dir, universe_file):
    days = read_cache(cache_dir)
    if not days:
        raise SystemExit("no independent daily snapshots found")
    names = load_universe(Path(universe_file))
    rows, history = calculate(days, names)
    latest = sorted(days)[-1]
    asof = f"{latest[:4]}-{latest[4:6]}-{latest[6:]}"
    return {
        "schema": 1, "kind": "solar.selfcalc.research.v1", "asOf": asof,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "engine": ENGINE_VERSION,
        "source": "Tushare Pro 日线公开行情（本地归档；不读取原站响应）",
        "validationDomain": "公式在板块级日线核验；本页为个股级独立试算，属于应用外推，不代表原站正式输出。",
        "coverage": {"tradingDays": len(history["dates"]), "from": history["dates"][0], "to": asof,
                     "snapshots": len(days), "rawRows": sum(history["rawRows"]),
                     "latestRows": len(rows), "namedRows": sum(r["name"] != r["code"] for r in rows)},
        "fields": ["code", "name", "date", "close", "pct", "volRatio", "buff", "zpen", "jpen", "rpen", "known"],
        "method": {
            "buff": "clip(3*(V_t/V_(t-1)-5),0,10)",
            "zpen": "-10*clip((z45-2.5)/0.7,0,1); inclusive rolling 45 observations, sample sd",
            "jpen": "-20*clip((J_(t-1)-19)/11,0,1); KDJ(9,3,3) seeded at K=D=50",
            "rpen": "-30*clip((RSI3_(t-1)-29)/11,0,1); Wilder-style smoothing seeded at zero",
            "known": "sum of the four fields above when all are finite; NOT the full upstream momentum score",
            "aggregation": "equal-weighted mean/count across stocks with finite factors; a research breadth proxy, not an official index",
        },
        "history": history, "stocks": rows,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default="F:/deepseek会话/formula-re/tushare_cache")
    ap.add_argument("--universe", default=str(ROOT / "build" / "studio-assets" / "stock-universe-data.js"))
    ap.add_argument("--out", default=str(ROOT / "build" / "studio-assets" / "selfcalc-data.js"))
    args = ap.parse_args()
    payload = build(args.cache, args.universe)
    out = Path(args.out)
    out.write_text("/* 小太阳自算引擎 · 独立公开行情试算，非原站输出 */\nwindow.__SOLAR_SELFCALC__=" +
                   json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    (ROOT / "capture" / "selfcalc-manifest.json").write_text(
        json.dumps({"asOf": payload["asOf"], "engine": payload["engine"], "coverage": payload["coverage"],
                    "bytes": out.stat().st_size}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"asOf": payload["asOf"], "engine": payload["engine"], "coverage": payload["coverage"],
                      "bytes": out.stat().st_size}, ensure_ascii=False))


if __name__ == "__main__":
    main()
