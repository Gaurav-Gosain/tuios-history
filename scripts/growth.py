#!/usr/bin/env python3
"""Measure how the tuios source tree grew, week by week, from git (read only).

For the last commit on main at the end of each week (Sunday 23:59:59 UTC)
it counts lines of Go per top-level folder, test functions, go.mod modules
and files. Blob counts are cached by blob id, so each file version is read
once. Writes data/growth.json, together with release archive sizes from the
GitHub release cache and the library tags.
"""
import datetime as dt, gzip, json, os, pathlib, re, subprocess, sys
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
GH = ROOT / ".cache" / "gh"
SRC = os.environ.get("TUIOS_SRC", str(pathlib.Path.home() / "dev" / "tuios"))
REF = os.environ.get("TUIOS_REF", "origin/main")
EPOCH = dt.date(2025, 9, 1)
TESTFN = re.compile(rb"^func (Test|Fuzz|Benchmark)[A-Z_0-9]", re.M)
EXAMPLEFN = re.compile(rb"^func Example", re.M)


def git(*args):
    return subprocess.run(["git", "-C", SRC, *args], capture_output=True, check=True).stdout.decode()


class Blobs:
    def __init__(self):
        self.p = subprocess.Popen(["git", "-C", SRC, "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.cache = {}

    def stat(self, oid):
        if oid in self.cache:
            return self.cache[oid]
        self.p.stdin.write(oid.encode() + b"\n")
        self.p.stdin.flush()
        header = self.p.stdout.readline().split()
        size = int(header[2])
        data = self.p.stdout.read(size)
        self.p.stdout.read(1)
        lines = data.count(b"\n") + (0 if data.endswith(b"\n") or not data else 1)
        r = (lines, len(TESTFN.findall(data)), len(re.findall(rb"^func (Test)[A-Z_0-9]", data, re.M)),
             len(re.findall(rb"^func Fuzz", data, re.M)), len(re.findall(rb"^func Benchmark", data, re.M)))
        self.cache[oid] = r
        return r


def group(path):
    parts = path.split("/")
    if len(parts) == 1:
        return "(root)"
    return parts[0]


def sub_group(path):
    parts = path.split("/")
    if parts[0] in ("internal", "cmd", "pkg") and len(parts) > 2:
        return parts[0] + "/" + parts[1]
    return None


def main():
    blobs = Blobs()
    today = dt.datetime.now(dt.timezone.utc).date()
    nweeks = ((today - dt.timedelta(days=today.weekday())) - EPOCH).days // 7 + 1
    samples = []
    tops = set()
    for i in range(nweeks):
        end = EPOCH + dt.timedelta(weeks=i, days=7)
        cut = min(end, today + dt.timedelta(days=1))
        sha = git("rev-list", "-1", f"--before={cut.isoformat()}T00:00:00Z", REF).strip()
        if not sha:
            continue
        tree = git("ls-tree", "-r", "-l", sha)
        go = defaultdict(int)
        sub = defaultdict(int)
        test_lines = 0
        tests = fuzz = bench = 0
        files = gofiles = 0
        modules = []
        for line in tree.splitlines():
            meta, path = line.split("\t", 1)
            mode, typ, oid, size = meta.split()
            if typ != "blob":
                continue
            files += 1
            if path.endswith("go.mod") and not path.startswith("docs/"):
                modules.append(path[:-len("go.mod")].rstrip("/") or ".")
            if not path.endswith(".go") or path.startswith("vendor/") or "/vendor/" in path:
                continue
            gofiles += 1
            lines, _, t, f, b = blobs.stat(oid)
            if path.endswith("_test.go"):
                test_lines += lines
                tests += t
                fuzz += f
                bench += b
            else:
                g = group(path)
                go[g] += lines
                tops.add(g)
                s = sub_group(path)
                if s:
                    sub[s] += lines
        samples.append({
            "i": i, "week": str(EPOCH + dt.timedelta(weeks=i)), "commit": sha[:9],
            "go_lines": sum(go.values()), "test_lines": test_lines,
            "tests": tests, "fuzz": fuzz, "benchmarks": bench,
            "files": files, "go_files": gofiles,
            "by_top": dict(sorted(go.items(), key=lambda kv: -kv[1])),
            "by_sub": dict(sorted(sub.items(), key=lambda kv: -kv[1])[:40]),
            "modules": sorted(modules),
        })
        sys.stderr.write(f"week {i} {sha[:9]} go={sum(go.values())} tests={tests}\n")

    # release archive sizes (compressed, as published)
    sizes = []
    bf = ROOT / ".cache" / "binary_sizes.json"
    BIN = json.loads(bf.read_text()) if bf.exists() else {}
    if (GH / "releases.json").exists():
        for r in sorted(json.loads((GH / "releases.json").read_text()), key=lambda r: r["published_at"]):
            row = {"tag": r["tag_name"], "date": r["published_at"]}
            for a in r["assets"]:
                n = a["name"].lower()
                if n.startswith("tuios_") or n.startswith("tuios-") or n.startswith("tuios."):
                    pass
                if re.search(r"^tuios_.*linux_(x86_64|amd64)\.tar\.gz$", n) and "web" not in n and "ghostty" not in n:
                    row["linux_amd64_archive"] = a["size"]
                    row["linux_amd64_asset"] = a["name"]
                if re.search(r"^tuios_.*darwin_(arm64)\.tar\.gz$", n) and "web" not in n and "ghostty" not in n:
                    row["darwin_arm64_archive"] = a["size"]
            bs = BIN.get(r["tag_name"], {}).get("binary_bytes")
            if bs:
                row["linux_amd64_binary"] = bs
            row["assets"] = len(r["assets"])
            row["asset_bytes"] = sum(a["size"] for a in r["assets"])
            sizes.append(row)

    # library releases
    libs = defaultdict(list)
    for t in json.loads((GH / "tags.json").read_text()):
        m = re.match(r"^([a-z]+)/(v.+)$", t["name"])
        if m:
            date = git("log", "-1", "--format=%cI", t["name"]).strip()
            libs[f"tuios.dev/{m.group(1)}"].append({"version": m.group(2), "date": date})
    for v in libs.values():
        v.sort(key=lambda x: x["date"])
    first_module = {}
    for s in samples:
        for m in s["modules"]:
            first_module.setdefault(m, s["week"])

    out = {
        "note": "Weekly samples of the last commit on main at the end of each week (UTC). go_lines counts lines in non-test .go files, test_lines in _test.go files. tests, fuzz and benchmarks count top-level func TestX, FuzzX and BenchmarkX declarations. linux_amd64_archive is the compressed archive size on the GitHub release page. linux_amd64_binary is the size of the tuios binary inside it, read with tar -tv (scripts/binary_sizes.py).",
        "samples": samples,
        "release_archives": sizes,
        "libraries": [{"module": k, "first_tag": v[0]["date"], "tags": v} for k, v in sorted(libs.items(), key=lambda kv: kv[1][0]["date"])],
        "module_first_seen": [{"path": k, "week": v} for k, v in sorted(first_module.items(), key=lambda kv: kv[1])],
    }
    s = json.dumps(out, separators=(",", ":"))
    (DATA / "growth.json").write_text(s)
    sys.stderr.write(f"growth.json: {len(s)} bytes, gzip {len(gzip.compress(s.encode(), 9))}; blobs read {len(blobs.cache)}\n")


if __name__ == "__main__":
    main()
