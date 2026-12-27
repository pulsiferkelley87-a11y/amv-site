#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Authenticated, read-only adapters for the daily upstream refresh."""
from __future__ import annotations

import json
import os
import re
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests

BASE = "https://amv.onechartlab.com"
COOKIE_NAME = os.environ.get("ONECHART_COOKIE_NAME", "onechart_member_session")
TZ = timezone(timedelta(hours=8))


class RefreshError(RuntimeError):
    pass


def shanghai_now() -> datetime:
    return datetime.now(TZ)


def rnd(x: Any) -> Any:
    """Match the existing front-end contract: four decimal places, no -0.0."""
    if isinstance(x, bool) or x is None:
        return x
    if isinstance(x, (int, float)):
        v = round(float(x), 4)
        return 0.0 if v == 0 else v
    if isinstance(x, list):
        return [rnd(v) for v in x]
    if isinstance(x, dict):
        return {k: rnd(v) for k, v in x.items()}
    return x


def js_object(text: str, marker: str) -> dict:
    start = text.index(marker) + len(marker)
    obj, _ = json.JSONDecoder().raw_decode(text[start:].lstrip())
    return obj


def load_cookie(explicit: str | None = None) -> str:
    if explicit:
        return explicit.strip()
    # CI uses a repository secret; local runs can point at an external private file.
    env = os.environ.get("ONECHART_SESSION", "").strip()
    if env:
        return env
    path = os.environ.get("ONECHART_COOKIE_FILE", "").strip()
    if path:
        raw = Path(path).read_text(encoding="utf-8").strip()
        if raw.startswith("{"):
            return str(json.loads(raw)["value"])
        return raw
    raise RefreshError("ONECHART session is not configured")


class Upstream:
    def __init__(self, cookie: str = "", base: str = BASE):
        self.base = base.rstrip("/")
        self.s = requests.Session()
        self.s.headers.update({
            "User-Agent": "Mozilla/5.0 (compatible; SolarResearchDaily/1.0; read-only archive)",
            "Accept": "application/json,text/plain,*/*",
        })
        if cookie:
            self.s.headers["Cookie"] = f"{COOKIE_NAME}={cookie}"

    def login(self, username: str, password: str) -> None:
        """Obtain a fresh member session. Values stay in memory and are never logged."""
        page = self.s.get(self.base + "/login/", timeout=(12, 30))
        page.raise_for_status()
        match = re.search(r'<input\b[^>]*name=["\']csrfmiddlewaretoken["\'][^>]*>', page.text)
        if not match:
            raise RefreshError("automatic upstream login: CSRF field missing")
        tag = match.group(0)
        value = re.search(r'value=["\']([^"\']+)["\']', tag)
        if not value:
            raise RefreshError("automatic upstream login: CSRF value missing")
        self.s.headers.update({"Accept": "text/html,application/xhtml+xml,*/*", "Referer": self.base + "/login/", "Origin": self.base})
        answer = self.s.post(self.base + "/login/", data={
            "csrfmiddlewaretoken": value.group(1), "username": username, "password": password,
        }, timeout=(12, 30), allow_redirects=True)
        if answer.status_code >= 400 or "/login" in answer.url and 'name="password"' in answer.text:
            raise RefreshError("automatic upstream login was not accepted")
        self.s.headers.update({"Accept": "application/json,text/plain,*/*"})
        self.s.headers.pop("Referer", None)
        self.s.headers.pop("Origin", None)
        try:
            status = self.get("/api/live/status")
        except RefreshError:
            raise RefreshError("automatic upstream login could not establish a member session") from None
        if not isinstance(status, dict) or not status.get("version"):
            raise RefreshError("automatic upstream login returned no live model")

    def clone(self) -> "Upstream":
        c = Upstream.__new__(Upstream)
        c.base = self.base
        c.s = requests.Session()
        c.s.headers.update(self.s.headers)
        c.s.cookies.update(self.s.cookies)
        return c

    def get(self, path: str, params: dict[str, Any] | None = None) -> Any:
        last = None
        for attempt in range(4):
            try:
                r = self.s.get(self.base + path, params=params or {}, timeout=(12, 90))
                if r.status_code == 401:
                    raise RefreshError("upstream session expired or not authorised")
                if r.status_code in (429, 500, 502, 503, 504):
                    last = f"HTTP {r.status_code}"
                    if attempt < 3:
                        time.sleep(1.0 * (2 ** attempt))
                        continue
                    raise RefreshError(f"{path}: {last}")
                r.raise_for_status()
                payload = r.json()
                if isinstance(payload, dict) and payload.get("error"):
                    raise RefreshError(f"{path}: {payload['error']}")
                return payload
            except RefreshError:
                raise
            except (requests.RequestException, ValueError) as e:
                if isinstance(e, requests.HTTPError) and e.response is not None and e.response.status_code == 400:
                    raise RefreshError(f"{path}: bad upstream request") from e
                last = f"{type(e).__name__}: {e}"
                if attempt < 3:
                    time.sleep(1.0 * (2 ** attempt))
        raise RefreshError(f"{path}: {last}")
