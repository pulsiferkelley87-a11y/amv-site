# -*- coding: utf-8 -*-
"""tdx_summary.py — 打印 tdx_live.json 摘要（CI 日志用）"""
import io
import json

d = json.load(io.open("tdx_live.json", encoding="utf-8"))
print("updated_at:", d.get("updated_at"), "| indicators:", len(d.get("indicators", [])), "| errors:", len(d.get("errors", [])))
for x in d.get("indicators", [])[:8]:
    print(" ", x.get("sec_name"), x.get("code"), "PE", x.get("pe"), "ROE", x.get("roe"), "股息", x.get("dividend"))
for m in d.get("macro", []):
    print(" ", m.get("key"), len(m.get("rows", [])), "rows", (m.get("rows") or [{}])[0])
for e in d.get("errors", [])[:5]:
    print("  !", e)
