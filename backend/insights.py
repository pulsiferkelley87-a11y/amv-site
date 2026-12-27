#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Refresh the sector-insight archive from its authenticated per-board endpoints."""
from __future__ import annotations

import concurrent.futures as cf

from upstream import RefreshError, rnd, shanghai_now

LINE_KEYS = (
    "MA5", "MA10", "MA20", "EMA12", "EMA50", "BBI", "J", "RSI3", "DIF", "DEA", "MACD",
    "AMV", "AMV_LINE10", "AMV_LINE20", "AMV_CHANGE", "BOLL_MID", "BOLL_UP", "BOLL_DOWN",
    "DUAL_WHITE", "DUAL_YELLOW", "VWMA20", "VOL_MA5", "VOL_MA10", "K", "D", "RSI6", "RSI12", "RSI24",
)


def compact_trend(x):
    if not isinstance(x, dict):
        raise RefreshError("missing trend payload")
    return rnd({k: x.get(k) for k in ("key", "points", "ma10", "dailyChange") if k in x})


def compact_chart(x):
    if not isinstance(x, dict) or not x.get("bars"):
        raise RefreshError("missing chart payload")
    raw_lines = x.get("lines") or {}
    lines = {}
    for k in LINE_KEYS:
        if k in raw_lines:
            lines[k] = rnd(raw_lines[k])
    out = {k: rnd(x.get(k)) for k in ("asof", "basis", "volumeUnit", "bars")}
    out["lines"] = lines
    if "emaFirstChange" in x:
        out["emaFirstChange"] = rnd(x["emaFirstChange"])
    return out


def compact_stocks(x):
    if not isinstance(x, dict) or not isinstance(x.get("stocks"), list):
        raise RefreshError("missing constituent payload")
    out = {k: rnd(x.get(k)) for k in ("key", "start", "end", "membersKnown", "stocks")}
    return out


def compact_board(row):
    return {k: rnd(row.get(k)) for k in ("key", "code", "name", "status", "inPool", "membersKnown", "count", "listDays", "factors", "values", "tie") if k in row}


def fetch_insights(client, log=print):
    modes = {}
    for mode, label in (("industry", "申万行业"), ("concept", "概念板块")):
        status = client.get("/insights/api/status", {"mode": mode})
        if not status.get("ready"):
            raise RefreshError(f"insights {mode} is not ready")
        landing = client.get("/insights/api/landing", {"mode": mode})
        meta = landing.get("meta") or {}
        snapshot = meta.get("snapshotId") or status.get("snapshot_id")
        asof = meta.get("asof")
        if not (snapshot and asof and landing.get("boards", {}).get("boards")):
            raise RefreshError(f"insights {mode} catalog is incomplete")
        boards = [compact_board(x) for x in landing["boards"]["boards"]]
        selected = [x for x in boards if x.get("inPool")]
        if not selected:
            raise RefreshError(f"insights {mode} has no in-pool boards")
        log("insights", mode, asof, "boards", len(boards), "selected", len(selected), "snapshot", snapshot)

        def one(row):
            key = row["key"]
            c = client.clone()
            base = {"mode": mode, "key": key, "snapshot": snapshot}
            tr = c.get("/insights/api/trend", base)
            ch = c.get("/insights/api/chart", base)
            st = c.get("/insights/api/stocks", dict(base, start=asof, end=asof))
            if tr.get("key") != key or ch.get("asof") != asof or not ch.get("bars"):
                raise RefreshError("insights detail identity/date mismatch")
            return key, {"trend": compact_trend(tr), "chart": compact_chart(ch), "stocks": compact_stocks(st)}

        details = {}
        with cf.ThreadPoolExecutor(max_workers=4) as pool:
            futs = {pool.submit(one, row): row["key"] for row in selected}
            for i, fut in enumerate(cf.as_completed(futs), 1):
                try:
                    key, d = fut.result()
                except Exception:
                    for pending in futs:
                        pending.cancel()
                    raise
                details[key] = d
                if i % 4 == 0 or i == len(futs):
                    log("insights details", mode, i, "/", len(futs))
        if len(details) != len(selected):
            raise RefreshError("insight board details are incomplete")
        # Preserve the ranked order in details so Object.keys(order) matches the UI's ranking.
        ordered = {k: details[k] for k in (x["key"] for x in boards if x["key"] in details)}
        default_key = landing.get("priceKey")
        if default_key not in ordered:
            default_key = next(iter(ordered))
        modes[mode] = {
            "label": label, "snapshotId": snapshot, "asOf": asof, "defaultKey": default_key,
            "rankedIndustries": rnd(landing["boards"].get("rankedIndustries") or []),
            "boards": boards, "details": ordered,
        }
        if "market" not in modes:
            modes["market"] = compact_trend(landing.get("market"))
        elif mode == "industry":
            modes["market"] = compact_trend(landing.get("market"))
    market = modes.pop("market")
    first = modes["industry"]
    return {"schema": 1, "asOf": first["asOf"], "capturedOn": shanghai_now().date().isoformat(),
            "modes": modes, "market": market}
