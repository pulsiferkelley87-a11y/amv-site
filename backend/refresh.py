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
    if args.from_raw:
        if not raw_dir:
            raise RefreshError("--from-raw requires --raw-dir")
        with gzip.open(raw_dir / "amv.json.gz", "rt", encoding="utf-8") as f:
            amv = json.load(f)
        with gzip.open(raw_dir / "insights.json.gz", "rt", encoding="utf-8") as f:
            insights = json.load(f)
        stocks_raw_path = raw_dir / "stocks.json.gz"
        stocks = None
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
        base, universe, stock_data = fetch_stocks(assets, insights, log, args.workers)
        if raw_dir:
            with gzip.open(raw_dir / "stocks.json.gz", "wt", encoding="utf-8", compresslevel=5) as f:
                json.dump({"base": base, "universe": universe, "results": stock_data}, f, ensure_ascii=False, separators=(",", ":"))
        stocks = {"base": base, "universe": universe, "results": stock_data}
    if not stocks:
        raise RefreshError("stock archive is unavailable; refusing a partial release")
    if amv["asOfDate"] != insights["asOf"]:
        raise RefreshError(f"upstream dates disagree: AMV {amv['asOfDate']} vs insights {insights['asOf']}")
    if stocks["base"].get("asOf") != insights["asOf"]:
        raise RefreshError("stock archive date does not match the sector snapshot")
    # A semantic fingerprint excludes capture timestamps so unchanged data creates no new commit.
    fingerprint = hashlib.sha256(canonical({
        "asOf": insights["asOf"],
        "amv": {k: v for k, v in amv.items() if k != "capturedOn"},
        "insights": {k: v for k, v in insights.items() if k != "capturedOn"},
        "stocks": stocks["results"],
        "universe": {k: v for k, v in stocks["universe"].items() if k != "capturedAt"},
    })).hexdigest()
    manifest_path = data_dir / "manifest.json"
    old = None
    if manifest_path.exists():
        try:
            old = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            old = None
    if old and old.get("fingerprint") == fingerprint and (stage_parent := data_dir / "releases" / old.get("release", "")).is_dir():
        log("unchanged", fingerprint[:12], old["release"], old["asOf"])
        return 0
    now = datetime.now(timezone.utc)
    release = now.strftime("%Y%m%dT%H%M%SZ") + "-" + fingerprint[:8]
    stage_parent = data_dir / "releases"
    stage_parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=".stage-", dir=stage_parent))
    try:
        js_file(stage / "amv-data.js", "window.__SOLAR_AMV__=", amv)
        js_file(stage / "insights-data.js", "window.__SOLAR_INSIGHTS__=", insights)
        stats = pack_stock_scripts(stage, stocks["base"], stocks["universe"], stocks["results"], assets)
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
    manifest = {
        "schema": 1, "asOf": insights["asOf"], "fingerprint": fingerprint,
        "release": release, "generatedAt": now.isoformat().replace("+00:00", "Z"),
        "capturedOn": shanghai_now().date().isoformat(),
        "sources": ["authenticated OneChart AMV live API", "authenticated OneChart insights API",
                    "Sina public A-share directory", "Tencent public daily K", "Sina public daily K for BSE"],
        "stats": {"amvBoards": {k: len(v["boards"]) for k, v in amv["periods"].items()},
                  "amvStocks": {k: len(v["stocks"]) for k, v in amv["periods"].items()},
                  "amvDetails": {k: len(v) for k, v in amv["boardDetails"].items()},
                  "amvCompacts": len(amv["compacts"]), "stockTotal": stats["included"], "stockBars": stats["bars"]},
        "files": files, "history": history[:max(1, args.retain)],
    }
    tmp_manifest = manifest_path.with_suffix(".json.tmp")
    tmp_manifest.write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    os.replace(tmp_manifest, manifest_path)
    keep = set(manifest["history"])
    for p in list(stage_parent.iterdir()):
        if p.is_dir() and not p.name.startswith(".") and p.name not in keep:
            shutil.rmtree(p, ignore_errors=True)
    log("published", release, "asOf", manifest["asOf"], "fingerprint", fingerprint[:12], "files", len(files),
        "bytes", sum(x["bytes"] for x in files.values()), "stocks", stats["included"], "bars", stats["bars"])
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RefreshError as e:
        print("refresh failed:", str(e)[:500], file=sys.stderr, flush=True)
        raise SystemExit(1)
