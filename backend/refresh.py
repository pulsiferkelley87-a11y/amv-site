#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""One daily refresh: read upstream, validate, stage a versioned data release.

Run from the repository root (or via the scheduled GitHub Actions workflow):
    python backend/refresh.py
Local debugging may point --cookie-file outside the repository. Cookies, API
responses, and credentials are never written into the release or the manifest.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import shutil
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from amv import fetch_amv
from insights import fetch_insights
from stocks import fetch_stocks, pack_stock_scripts
from upstream import RefreshError, Upstream, shanghai_now


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def js_file(path, prefix, value):
    path.write_text(prefix + json.dumps(value, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def read_js_payload(path, prefix):
    text = path.read_text(encoding="utf-8")
    if not text.startswith(prefix):
        raise RefreshError(f"unexpected data wrapper in {path.name}")
    return json.loads(text[len(prefix):].strip().rstrip(";"))


def section_fingerprint(section):
    # Capture time is provenance, not market content. In particular, an
    # unchanged sector snapshot can be recaptured on a later calendar day.
    return hashlib.sha256(canonical({k: v for k, v in section.items() if k != "capturedOn"})).hexdigest()


def stock_section_fingerprint(directory):
    digest = hashlib.sha256()
    stock_files = ["stock-kline-data.js", "stock-universe-data.js"] + [f"stock-kline-part-{i:02d}.js" for i in range(24)]
    for name in stock_files:
        path = directory / name
        if not path.is_file():
            raise RefreshError(f"archived release is missing {name}")
        digest.update(name.encode("ascii") + b"\0" + bytes.fromhex(sha256(path)) + b"\n")
    return digest.hexdigest()


def verify_release_files(directory, manifest):
    listed = manifest.get("files") or {}
    actual = sorted(p.name for p in directory.iterdir() if p.is_file())
    if sorted(listed) != actual:
        raise RefreshError("archived release file list differs from manifest")
    for name in actual:
        entry = listed[name]
        path = directory / name
        if path.stat().st_size != entry.get("bytes") or sha256(path) != entry.get("sha256"):
            raise RefreshError(f"archived release validation failed: {name}")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    ap.add_argument("--assets-dir", type=Path)
    ap.add_argument("--data-dir", type=Path)
    ap.add_argument("--cookie-file", type=Path)
    ap.add_argument("--raw-dir", type=Path, help="optional local-only normalized cache; never put inside the release")
    ap.add_argument("--from-raw", action="store_true", help="build from the local normalized cache for reproducibility")
    ap.add_argument("--skip-stocks", action="store_true", help="local diagnostics only; does not publish")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--retain", type=int, default=2)
    args = ap.parse_args(argv)
    root = args.root.resolve()
    assets = (args.assets_dir or (root / "studio-assets" if (root / "studio-assets").is_dir() else root / "build" / "studio-assets")).resolve()
    data_dir = (args.data_dir or root / "studio-data").resolve()
    raw_dir = args.raw_dir.resolve() if args.raw_dir else None
    if raw_dir:
        raw_dir.mkdir(parents=True, exist_ok=True)
    log = lambda *a: print(*a, flush=True)
    stocks = None
    if args.from_raw:
        if not raw_dir:
            raise RefreshError("--from-raw requires --raw-dir")
        with gzip.open(raw_dir / "amv.json.gz", "rt", encoding="utf-8") as f:
            amv = json.load(f)
        with gzip.open(raw_dir / "insights.json.gz", "rt", encoding="utf-8") as f:
            insights = json.load(f)
        stocks_raw_path = raw_dir / "stocks.json.gz"
        if stocks_raw_path.exists():
            with gzip.open(stocks_raw_path, "rt", encoding="utf-8") as f:
                stocks = json.load(f)
    else:
        cookie = None
        if args.cookie_file:
            cookie = json.loads(args.cookie_file.read_text(encoding="utf-8")).get("value")
            if not cookie:
                raise RefreshError("local cookie file has no session value")
        if not cookie:
            cookie = os.environ.get("ONECHART_SESSION", "").strip()
        if not cookie and os.environ.get("ONECHART_COOKIE_FILE"):
            raw_cookie = Path(os.environ["ONECHART_COOKIE_FILE"]).read_text(encoding="utf-8").strip()
            cookie = json.loads(raw_cookie)["value"] if raw_cookie.startswith("{") else raw_cookie
        username = os.environ.get("ONECHART_USERNAME", "").strip()
        password = os.environ.get("ONECHART_PASSWORD", "")
        if not cookie and not (username and password):
            raise RefreshError("ONECHART_SESSION / ONECHART_COOKIE_FILE or ONECHART_USERNAME+PASSWORD is not configured")
        client = None
        if username and password:
            fresh = Upstream()
            try:
                fresh.login(username, password)
                client = fresh
                log("upstream authenticated with configured account")
            except (RefreshError, Exception) as e:
                # Never echo login details. A still-valid saved session may be used
                # while account-based renewal is being configured.
                if not cookie:
                    raise RefreshError("automatic upstream login failed; update the account secrets or saved session") from None
                log("account login unavailable; trying configured session")
        if client is None:
            client = Upstream(cookie)
        amv = fetch_amv(client, log)
        if raw_dir:
            with gzip.open(raw_dir / "amv.json.gz", "wt", encoding="utf-8", compresslevel=5) as f:
                json.dump(amv, f, ensure_ascii=False, separators=(",", ":"))
        insights = fetch_insights(client, log)
        if raw_dir:
            with gzip.open(raw_dir / "insights.json.gz", "wt", encoding="utf-8", compresslevel=5) as f:
                json.dump(insights, f, ensure_ascii=False, separators=(",", ":"))
        if args.skip_stocks:
            log("local diagnostics complete; stock archive refresh skipped")
            return 0
    manifest_path = data_dir / "manifest.json"
    old = None
    old_dir = None
    if manifest_path.exists():
        try:
            old = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            old = None
    old_amv = old_insights = None
    old_fps = old_dates = None
    if old and old.get("release"):
        old_dir = data_dir / "releases" / old["release"]
        if old_dir.is_dir():
            verify_release_files(old_dir, old)
            old_amv = read_js_payload(old_dir / "amv-data.js", "window.__SOLAR_AMV__=")
            old_insights = read_js_payload(old_dir / "insights-data.js", "window.__SOLAR_INSIGHTS__=")
            old_dates = old.get("asOfBySection") or {"amv": old_amv["asOfDate"], "insights": old_insights["asOf"], "stocks": old.get("asOf")}
            old_fps = old.get("sectionFingerprints") or {
                "amv": section_fingerprint(old_amv), "insights": section_fingerprint(old_insights),
                "stocks": stock_section_fingerprint(old_dir),
            }
        else:
            old = None
    # AMV and sector insight are published by upstream independently. Update a
    # fresher section without regressing the other one. Never replace a newer
    # archived section with a stale or older upstream response.
    amv_fp, insights_fp = section_fingerprint(amv), section_fingerprint(insights)
    amv_changed = old is None or (amv["asOfDate"] >= old_dates["amv"] and amv_fp != old_fps["amv"])
    insights_changed = old is None or (insights["asOf"] >= old_dates["insights"] and insights_fp != old_fps["insights"])
    if old is not None:
        if amv["asOfDate"] < old_dates["amv"]:
            log("preserving newer archived AMV", old_dates["amv"], "instead of upstream", amv["asOfDate"])
        if insights["asOf"] < old_dates["insights"]:
            log("preserving newer archived insights", old_dates["insights"], "instead of upstream", insights["asOf"])
        stock_behind = old_dates["stocks"] < old_dates["insights"]
        if not amv_changed and not insights_changed and not stock_behind:
            log("unchanged", old["release"], "AMV", old_dates["amv"], "insights", old_dates["insights"])
            return 0
    else:
        stock_behind = False
    validate_stocks = False
    if stocks is not None:
        if stocks["base"].get("asOf") != insights["asOf"]:
            log("discarding stock cache whose date differs from the sector snapshot")
            stocks = None
        else:
            validate_stocks = True
    if old is None and stocks is None:
        raise RefreshError("initial stock archive is unavailable; refusing a partial first release")
    need_stock_retry = insights_changed or stock_behind
    if need_stock_retry and stocks is None and not args.from_raw:
        try:
            base, universe, stock_data = fetch_stocks(assets, insights, log, args.workers)
            stocks = {"base": base, "universe": universe, "results": stock_data}
            validate_stocks = True
            if raw_dir:
                with gzip.open(raw_dir / "stocks.json.gz", "wt", encoding="utf-8", compresslevel=5) as f:
                    json.dump(stocks, f, ensure_ascii=False, separators=(",", ":"))
        except Exception as exc:
            # The sector/AMV research views do not depend on this optional
            # public daily-K archive. Keep the prior verified files instead of
            # blocking both dashboards on a slow public quote provider.
            log("stock archive refresh unavailable; preserving prior stock files:", str(exc)[:160])
    stock_refresh = need_stock_retry and stocks is not None
    if old is not None and not amv_changed and not insights_changed and not stock_refresh:
        log("unchanged", old["release"], "AMV", old_dates["amv"], "insights", old_dates["insights"],
            "stock archive retry pending")
        return 0
    if old is None and (amv_changed != insights_changed):
        raise RefreshError("initial release requires both AMV and insights snapshots")
    if insights_changed and old is None and stocks is not None and stocks["base"].get("asOf") != insights["asOf"]:
        raise RefreshError("stock archive date does not match the sector snapshot")
    if validate_stocks and stocks["base"].get("asOf") != insights["asOf"]:
        raise RefreshError("stock archive date does not match the sector snapshot")
    now = datetime.now(timezone.utc)
    stage_parent = data_dir / "releases"
    stage_parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=".stage-", dir=stage_parent))
    try:
        selected_amv = amv if amv_changed else old_amv
        selected_insights = insights if insights_changed else old_insights
        if old is not None:
            shutil.copytree(old_dir, stage, dirs_exist_ok=True)
        if old is None or amv_changed:
            js_file(stage / "amv-data.js", "window.__SOLAR_AMV__=", selected_amv)
        if old is None or insights_changed:
            js_file(stage / "insights-data.js", "window.__SOLAR_INSIGHTS__=", selected_insights)
        stock_stats = None
        if (old is None or stock_refresh) and stocks is not None:
            stock_stats = pack_stock_scripts(stage, stocks["base"], stocks["universe"], stocks["results"], assets)
        stock_date = stocks["base"]["asOf"] if stock_stats is not None else (
            old_dates["stocks"] if old is not None else insights["asOf"])
        section_fps = {"amv": section_fingerprint(selected_amv), "insights": section_fingerprint(selected_insights),
                       "stocks": stock_section_fingerprint(stage)}
        fingerprint = hashlib.sha256(canonical(section_fps)).hexdigest()
        release = now.strftime("%Y%m%dT%H%M%SZ") + "-" + fingerprint[:8]
        files = {}
        for p in sorted(stage.iterdir()):
            if p.is_file():
                files[p.name] = {"bytes": p.stat().st_size, "sha256": sha256(p)}
        target = stage_parent / release
        if target.exists():
            raise RefreshError("release directory already exists")
        os.replace(stage, target)
    except Exception:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    history = [release]
    if old and old.get("release"):
        history.append(old["release"])
        for prev in old.get("history") or []:
            if prev not in history:
                history.append(prev)
    updated = [name for name, changed in (("amv", amv_changed), ("insights", insights_changed)) if changed]
    if stock_refresh:
        updated.append("stocks")
    stock_total = stock_stats["included"] if stock_stats is not None else old["stats"]["stockTotal"]
    stock_bars = stock_stats["bars"] if stock_stats is not None else old["stats"]["stockBars"]
    dates_by_section = {"amv": selected_amv["asOfDate"], "insights": selected_insights["asOf"], "stocks": stock_date}
    manifest = {
        "schema": 1, "asOf": max(dates_by_section.values()), "asOfBySection": dates_by_section,
        "fingerprint": fingerprint, "sectionFingerprints": section_fps,
        "release": release, "generatedAt": now.isoformat().replace("+00:00", "Z"),
        "capturedOn": shanghai_now().date().isoformat(),
        "updatedSections": updated,
        "sources": ["authenticated OneChart AMV live API", "authenticated OneChart insights API",
                    "Sina public A-share directory", "Tencent public daily K", "Sina public daily K for BSE"],
        "stats": {"amvBoards": {k: len(v["boards"]) for k, v in selected_amv["periods"].items()},
                  "amvStocks": {k: len(v["stocks"]) for k, v in selected_amv["periods"].items()},
                  "amvDetails": {k: len(v) for k, v in selected_amv["boardDetails"].items()},
                  "amvCompacts": len(selected_amv["compacts"]), "stockTotal": stock_total, "stockBars": stock_bars},
        "files": files, "history": history[:max(1, args.retain)],
    }
    tmp_manifest = manifest_path.with_suffix(".json.tmp")
    tmp_manifest.write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    os.replace(tmp_manifest, manifest_path)
    keep = set(manifest["history"])
    for p in list(stage_parent.iterdir()):
        if p.is_dir() and not p.name.startswith(".") and p.name not in keep:
            shutil.rmtree(p, ignore_errors=True)
    log("published", release, "updated", ",".join(updated), "dates", dates_by_section, "fingerprint", fingerprint[:12],
        "files", len(files), "bytes", sum(x["bytes"] for x in files.values()), "stocks", stock_total, "bars", stock_bars)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RefreshError as e:
        print("refresh failed:", str(e)[:500], file=sys.stderr, flush=True)
        raise SystemExit(1)
