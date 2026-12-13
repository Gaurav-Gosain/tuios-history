#!/usr/bin/env python3
"""Build data/protocols.json and data/speed.json from the hand-written YAML in
scripts/curated. Every code reference is checked against the tuios source at
the commit data/internals.json names, and gets its line number. Every "since"
commit must exist in data/commits.json, and gets its date and the first app
release after it. Exit 1 on any problem.

TUIOS_SRC points at a clone of tuios (default ~/dev/tuios).
"""
import json, os, pathlib, re, subprocess, sys

import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CUR = ROOT / "scripts" / "curated"
SRC = os.environ.get("TUIOS_SRC", str(pathlib.Path.home() / "dev" / "tuios"))
COMMIT = json.loads((DATA / "internals.json").read_text())["source"]["commit"]
bad = []


def git(*a):
    return subprocess.run(["git", "-C", SRC, *a], capture_output=True, text=True)


_files = {}


def source(path):
    if path not in _files:
        r = git("show", f"{COMMIT}:{path}")
        _files[path] = r.stdout if r.returncode == 0 else None
    return _files[path]


def is_dir(path):
    r = git("ls-tree", "-d", COMMIT, path.rstrip("/"))
    return r.returncode == 0 and r.stdout.strip() != ""


def resolve(ref, where):
    path, _, sym = ref.partition("#")
    if not sym:
        if source(path) is not None:
            return {"path": path}
        if is_dir(path):
            return {"path": path, "dir": True}
        bad.append(f"{where}: no file or folder {path} at {COMMIT[:9]}")
        return {"path": path}
    text = source(path)
    if text is None:
        bad.append(f"{where}: no file {path} at {COMMIT[:9]}")
        return {"path": path, "sym": sym}
    lines = text.split("\n")
    pats = [
        re.compile(r"^func (\([^)]*\) )?" + re.escape(sym) + r"\b"),
        re.compile(r"^(type|var|const) " + re.escape(sym) + r"\b"),
        re.compile(r"^\s+" + re.escape(sym) + r"\b.*(=|MessageType)"),
        re.compile(r"\b" + re.escape(sym) + r"\b"),
    ]
    for p in pats:
        for i, l in enumerate(lines):
            if p.search(l):
                return {"path": path, "line": i + 1, "sym": sym}
    bad.append(f"{where}: {sym} not found in {path}")
    return {"path": path, "sym": sym}


commits = json.loads((DATA / "commits.json").read_text())["data"]
order = sorted(range(len(commits["hash"])), key=lambda i: commits["date"][i])
first = order[0]
tags = sorted(
    (t for t in json.loads((DATA / "timeline.json").read_text())["items"]
     if t.get("kind") != "lib" and re.fullmatch(r"v\d+\.\d+\.\d+", t["tag"])),
    key=lambda t: t["date"])


def since(v, where):
    if v is None:
        return None
    v = str(v)
    if re.fullmatch(r"\d{4}-\d{2}", v):
        return {"month": v}
    if v == "start":
        i = first
    else:
        hits = [i for i, h in enumerate(commits["hash"]) if h.startswith(v)]
        if len(hits) != 1:
            bad.append(f"{where}: since {v} matches {len(hits)} commits")
            return None
        i = hits[0]
    date = commits["date"][i][:10]
    rel = next((t["tag"] for t in tags if t["date"][:10] >= date), None)
    out = {"commit": commits["hash"][i][:9], "date": date, "subject": commits["subject"][i]}
    if v == "start":
        out["start"] = True
    if rel:
        out["release"] = rel
    return out


BANNED = re.compile(r"/home/|~/dev|\[object|undefined|\bTODO\b|\bTBD\b", re.I)


def check_text(obj, where):
    for k, v in obj.items():
        if isinstance(v, str):
            if BANNED.search(v):
                bad.append(f"{where}.{k}: banned text {BANNED.search(v).group(0)!r}")
            if not v.strip():
                bad.append(f"{where}.{k}: empty")


def build(name, required):
    src = yaml.safe_load((CUR / f"{name}.yaml").read_text())
    groups = {g["id"] for g in src["groups"]}
    seen = set()
    for it in src["items"]:
        where = f"{name}:{it.get('id')}"
        if it["id"] in seen:
            bad.append(f"{where}: duplicate id")
        seen.add(it["id"])
        if it.get("group") not in groups:
            bad.append(f"{where}: unknown group {it.get('group')}")
        for k in required:
            if it.get(k) in (None, "", []):
                bad.append(f"{where}: missing {k}")
        check_text(it, where)
        it["code"] = [resolve(c, where) for c in it.get("code", [])]
        it["since"] = since(it.get("since"), where)
        if "number" in it:
            it["number"] = str(it["number"])
    for g in src["groups"]:
        if not any(it["group"] == g["id"] for it in src["items"]):
            bad.append(f"{name}: group {g['id']} is empty")
    src["source"] = {"repo": "Gaurav-Gosain/tuios", "commit": COMMIT}
    return src


protocols = build("protocols", ["name", "short", "plain", "example", "tech", "form", "does", "try", "code", "since"])
speed = build("speed", ["name", "feel", "how", "number", "label", "measured", "code", "since"])
if bad:
    print("\n".join(bad))
    sys.exit(1)
(DATA / "protocols.json").write_text(json.dumps(protocols, indent=1, ensure_ascii=False) + "\n")
(DATA / "speed.json").write_text(json.dumps(speed, indent=1, ensure_ascii=False) + "\n")
print(f"protocols: {len(protocols['items'])} items, speed: {len(speed['items'])} items, at {COMMIT[:9]}")
