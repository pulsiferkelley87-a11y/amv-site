#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the AMV dashboard's archive from the authenticated live data service."""
from __future__ import annotations

import concurrent.futures as cf
from collections import defaultdict

from upstream import RefreshError, rnd, shanghai_now

PERIODS = ((1, "1", "当日"), (3, "3", "三日"), (5, "5", "五日"))


def unwrap(payload):
    return payload.get("curveFull") or payload


def num(v, default=None):
    if v is None or v == "":
        return default
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def r4(v):
    n = num(v)
    return None if n is None else rnd(n)


def contribution(v):
    """Upstream net contributions are stored as fractions; the dashboard uses percentage points."""
    n = num(v)
    return None if n is None else rnd(n * 10)


def pair_points(rows):
    return [[str(p[0]), r4(p[1])] for p in (rows or []) if isinstance(p, list) and len(p) >= 2 and r4(p[1]) is not None]


def common(status):
    return {
        "view": "live", "version": status["version"], "generation": status["live_generation"],
        "board_quote_revision": status["board_quote_revision"],
    }


def state_rows(client, status, tax, days, start, end):
    params = dict(common(status), start=start, end=end, days=str(days), tax=tax, metric="net",
                  focus="", via="", **{"async": "1"}, cursor="")
    body = unwrap(client.get("/api/state", params))
    if not body.get("rows"):
        raise RefreshError(f"empty {tax} rows for {days} days")
    return body


def entity_maps(meta):
    by_key = {}
    for e in meta.get("entities") or []:
        if isinstance(e, dict) and e.get("key"):
            by_key[str(e["key"])] = e
    return by_key


def row_item(row, prefix, entities):
    if not isinstance(row, list) or len(row) < 2:
        raise RefreshError("malformed leaderboard row")
    key = prefix + str(row[0])
    ent = entities.get(key) or {}
    return {
        "key": key, "name": ent.get("name") or key, "code": ent.get("code") or "",
        "net": contribution(num(row[1], 0.0)), "rank": int(row[8]) if len(row) > 8 and isinstance(row[8], (int, float)) else None,
    }


def normalize_detail(detail, entities):
    if not isinstance(detail, dict):
        raise RefreshError("missing board detail")
    members = []
    for row in detail.get("members") or []:
        key = "s:" + str(row[0])
        ent = entities.get(key) or {}
        members.append({
            "key": key, "name": ent.get("name") or key, "code": ent.get("code") or "",
            "net": contribution(num(row[1], 0.0)), "rank": int(row[8]) if len(row) > 8 and isinstance(row[8], (int, float)) else None,
        })
    members.sort(key=lambda x: (x["rank"] is None, x["rank"] or 10 ** 9))
    return {
        "key": "b:" + str(detail["key"]).split(":")[-1], "v": rnd(detail.get("v") or []),
        "net": contribution(num(detail.get("net"), 0.0)), "score": rnd(num(detail.get("score"), 0.0)),
        "count": int(detail.get("count") or len(members)), "rank": detail.get("rank"),
        "total": detail.get("total"), "relations": detail.get("relations"), "via": detail.get("via"),
        "members": members,
    }


def compact_item(raw, entities, key):
    ent = entities.get(key) or {}
    def get(*names):
        for n in names:
            if n in raw:
                return raw[n]
        return []
    out = {
        "amvPct": num(raw.get("amv_pct")), "pricePct": num(raw.get("price_pct")),
        "amvGap": num(raw.get("amv_ma_gap")),
        "amv": pair_points(get("amv_points")), "ma10": pair_points(get("amv_ma10")),
        "price": pair_points(get("price_points")), "priceMa10": pair_points(get("price_ma10")),
        "priceMa20": pair_points(get("price_ma20")),
    }
    return out


def fetch_amv(client, log=print):
    status = client.get("/api/live/status")
    for k in ("version", "live_generation", "board_quote_revision"):
        if not status.get(k):
            raise RefreshError("live service did not publish " + k)
    date = status.get("session_date")
    if not date:
        raise RefreshError("live service did not publish a session date")
    meta_params = dict(common(status), startup_pin="1", cache_context="1")
    meta = client.get("/api/meta", meta_params)
    dates = meta.get("dates") or []
    if not dates or dates[-1] != date or len(meta.get("entities") or []) < 1000:
        raise RefreshError("incomplete live catalog")
    entities = entity_maps(meta)
    log("AMV catalog", date, "dates", len(dates), "entities", len(entities))
    per = {}
    for days, code, label in PERIODS:
        start = dates[-days]
        ev_params = dict(common(status), start=start, end=date, days=str(days), period="D", adjust="qfq", metric="net",
                         sample=str(days), intraday="1", tax="sw2", auto="1", direction="both", keys="", prices="",
                         **{"async": "1"}, cursor="")
        evolution = unwrap(client.get("/api/evolution", ev_params))
        price_one = evolution.get("prices", {}).get("one") or {}
        if not evolution.get("series") or not price_one.get("points"):
            raise RefreshError(f"empty AMV intraday series for {days} days")
        stats = price_one.get("stats") or {}
        recent = []
        curve_points = []
        for t, level in price_one["points"]:
            cp = num((stats.get(t) or {}).get("changePct"))
            if cp is not None:
                recent.append(cp)
                if len(recent) > 10:
                    recent.pop(0)
            # The upstream stat.ma10 is an index level. The dashboard's MA10
            # is a running mean of percentage changes, normalized here.
            ma = sum(recent) / len(recent) if recent else None
            curve_points.append([str(t), None if cp is None else round(cp, 4), None if ma is None else round(ma, 4)])
        if not any(p[1] is not None for p in curve_points):
            raise RefreshError("AMV curve has no percentage points")
        raw_anchor = price_one.get("anchor")
        if not (isinstance(raw_anchor, list) and len(raw_anchor) >= 2):
            raise RefreshError("AMV curve anchor is missing")
        curve = {"anchor": [str(raw_anchor[0]), float(raw_anchor[1])], "points": curve_points}
        contributors = []
        for series in evolution["series"]:
            key = str(series.get("key") or "")
            ent = entities.get(key) or {}
            pts = [[str(t), contribution(y)] for t, y in series.get("points") or [] if contribution(y) is not None]
            contributors.append({"key": key, "name": ent.get("name") or key, "points": pts})
        if not contributors:
            raise RefreshError("no board AMV contributors")
        boards_body = state_rows(client, status, "sw2", days, start, date)
        stocks_body = state_rows(client, status, "stocks", days, start, date)
        for body in (boards_body, stocks_body):
            period = body.get("period") or {}
            if period.get("start") != start or period.get("end") != date:
                raise RefreshError("state returned a different observation window")
        boards = [row_item(r, "b:", entities) for r in boards_body["rows"]]
        stocks = [row_item(r, "s:", entities) for r in stocks_body["rows"]]
        boards.sort(key=lambda x: x["net"], reverse=True)
        stocks.sort(key=lambda x: x["net"], reverse=True)
        for i, row in enumerate(boards, 1):
            row["rank"] = i
        for i, row in enumerate(stocks, 1):
            row["rank"] = i
        per[code] = {"label": label, "days": days, "start": start, "end": date,
                     "marketChange": rnd(num((boards_body.get("market") or {}).get("change"), 0.0)),
                     "curve": curve, "contributors": contributors, "boards": boards, "stocks": stocks,
                     "stockTotal": len(stocks), "selectionNote": str(evolution.get("selection") or "")}
        log("AMV state", code, "boards", len(boards), "stocks", len(stocks),
            "curve", len(curve["points"]), "last", curve_points[-1][1], "stateChange", per[code]["marketChange"])

    # All board details for each period. A failed member can never yield a partial release.
    jobs = [(days, code, row["key"]) for days, code, _ in PERIODS for row in per[code]["boards"]]
    def detail_job(item):
        d, code, key = item
        c = client.clone()
        p = dict(common(status), start=dates[-d], end=date, tax="sw2", metric="net", focus=key, via="",
                 **{"async": "1"}, cursor="", detail_only="1")
        raw = c.get("/api/state", p)
        dd = raw.get("detail") or unwrap(raw).get("detail")
        return code, key, normalize_detail(dd, entities)

    details = defaultdict(dict)
    detail_objects = defaultdict(dict)
    with cf.ThreadPoolExecutor(max_workers=6) as pool:
        futs = [pool.submit(detail_job, item) for item in jobs]
        for i, fut in enumerate(cf.as_completed(futs), 1):
            try:
                code, key, normalized = fut.result()
            except Exception:
                for pending in futs:
                    pending.cancel()
                raise
            detail_objects[code][key] = normalized
            # The UI contract is a plain member array for each sector; the top
            # dashboard's featured detail carries the richer object separately.
            details[code][key] = normalized["members"]
            if i % 40 == 0 or i == len(futs):
                log("AMV board details", i, "/", len(futs))
    for _, code, _ in PERIODS:
        if len(details[code]) != len(per[code]["boards"]):
            raise RefreshError("board detail coverage is incomplete")
        per[code]["boards"].sort(key=lambda x: (-x["net"], x["rank"]))
        for row in per[code]["boards"]:
            ds = details[code].get(row["key"])
            if not isinstance(ds, list) or not ds or len(ds) != len(detail_objects[code][row["key"]]["members"]):
                raise RefreshError("board detail missing")

    # Rank insights: every sector for each period, and the two tails of each stock ranking.
    wanted = set()
    for _, code, _ in PERIODS:
        wanted.update(row["key"] for row in per[code]["boards"])
        stocks = per[code]["stocks"]
        wanted.update(row["key"] for row in stocks[:15])
        wanted.update(row["key"] for row in stocks[-15:])
        wanted.update(row["key"] for row in per[code]["contributors"])
    wanted = sorted(wanted)
    def rank_job(batch):
        c = client.clone()
        p = dict(common(status), start=date, end=date, snapshot_only="1", wait_detail="1", keys=",".join(batch))
        obj = c.get("/api/rank-insights", p)
        if not isinstance(obj.get("items"), dict):
            raise RefreshError("rank-insights returned no items")
        return obj["items"]
    raw_items = {}
    batches = [wanted[i:i + 12] for i in range(0, len(wanted), 12)]
    with cf.ThreadPoolExecutor(max_workers=5) as pool:
        futs = [pool.submit(rank_job, batch) for batch in batches]
        for i, fut in enumerate(cf.as_completed(futs), 1):
            try:
                raw_items.update(fut.result())
            except Exception:
                for pending in futs:
                    pending.cancel()
                raise
            if i % 10 == 0 or i == len(futs):
                log("AMV sparkline batches", i, "/", len(futs), "items", len(raw_items))
    compacts = {}
    for key in wanted:
        raw = raw_items.get(key)
        if raw is not None:
            compacts[key] = compact_item(raw, entities, key)
    log("AMV compacts", len(compacts), "/", len(wanted))
    if len(compacts) < len(wanted) * .98:
        raise RefreshError("sparkline coverage is incomplete")

    detail_key = per["1"]["boards"][0]["key"]
    raw_detail = detail_objects["1"][detail_key]
    detail = {k: raw_detail[k] for k in ("key", "net", "rank", "count", "total", "members")}
    detail["name"] = next((x["name"] for x in per["1"]["boards"] if x["key"] == detail_key), detail_key)
    detail["members"] = list(raw_detail["members"])
    arch = {"phase": status.get("phase"), "stale": bool(status.get("stale")), "poolSize": int(status.get("pool_size") or 0)}
    captured = shanghai_now().date().isoformat()
    return {
        "schema": 1, "title": "AMV · 小太阳研究台", "asOf": status.get("market_asof_at") or date + "T15:00:00+08:00",
        "asOfDate": date, "capturedOn": captured, "archive": arch, "periods": per,
        "detailKey": detail_key, "detail": detail, "compacts": compacts, "boardDetails": dict(details),
    }
