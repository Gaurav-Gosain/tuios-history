#!/usr/bin/env python3
"""Fetch the public tuios.dev blog feed into .cache/blog.json."""
import json, pathlib, subprocess, xml.etree.ElementTree as ET, email.utils

ROOT = pathlib.Path(__file__).resolve().parent.parent
raw = subprocess.run(["curl", "-fsSL", "-A", "tuios-history-builder", "https://tuios.dev/blog/rss.xml"], capture_output=True, check=True).stdout
root = ET.fromstring(raw)
posts = []
for it in root.iter("item"):
    g = lambda t: (it.findtext(t) or "").strip()
    d = g("pubDate")
    iso = email.utils.parsedate_to_datetime(d).strftime("%Y-%m-%dT%H:%M:%SZ") if d else ""
    posts.append({"title": g("title"), "url": g("link"), "date": iso, "summary": g("description")[:300]})
posts.sort(key=lambda p: p["date"])
(ROOT / ".cache" / "blog.json").write_text(json.dumps(posts, indent=1))
print(len(posts), posts[0]["date"] if posts else "", posts[-1]["date"] if posts else "")
