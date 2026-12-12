#!/usr/bin/env python3
"""Measure the uncompressed size of the tuios binary in each release.

Streams the linux x86_64 archive of each GitHub release through tar -tv,
which lists the member sizes without writing the files to disk. Results are
cached in .cache/binary_sizes.json; build reads them into growth.json.
"""
import json, pathlib, re, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
GH = ROOT / ".cache" / "gh"
OUT = ROOT / ".cache" / "binary_sizes.json"

have = json.loads(OUT.read_text()) if OUT.exists() else {}
for r in sorted(json.loads((GH / "releases.json").read_text()), key=lambda r: r["published_at"]):
    tag = r["tag_name"]
    if tag in have:
        continue
    asset = next((a for a in r["assets"] if re.match(r"^tuios_[^_]+_linux_(x86_64|amd64)\.tar\.gz$", a["name"], re.I)), None)
    if not asset:
        continue
    cmd = f"curl -fsSL {asset['browser_download_url']!r} | tar -tvzf -"
    p = subprocess.run(["sh", "-c", cmd], capture_output=True, text=True)
    if p.returncode != 0:
        sys.stderr.write(f"{tag}: failed {p.stderr[:200]}\n")
        continue
    size = None
    for line in p.stdout.splitlines():
        parts = line.split()
        if parts and (parts[-1] == "tuios" or parts[-1].endswith("/tuios")):
            size = int(parts[2])
    have[tag] = {"asset": asset["name"], "binary_bytes": size}
    sys.stderr.write(f"{tag}: {size}\n")
    OUT.write_text(json.dumps(have, indent=1))
OUT.write_text(json.dumps(have, indent=1))
