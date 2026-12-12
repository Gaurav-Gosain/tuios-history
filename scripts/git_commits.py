#!/usr/bin/env python3
"""Read the tuios git history (read only) and write data/commits.json.

The file is columnar: one array per field, one entry per commit, oldest
first. Authors are an index into a table of public GitHub logins when the
login is known (from the GitHub commits API cache), else the git name.
"""
import json, os, re, subprocess, sys, gzip, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = os.environ.get("TUIOS_SRC", str(pathlib.Path.home() / "dev" / "tuios"))
REF = os.environ.get("TUIOS_REF", "origin/main")
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)
CACHE = ROOT / ".cache"

CONV = re.compile(r"^(?P<type>[a-zA-Z]+)(?:\((?P<scope>[^)]*)\))?(?P<bang>!)?:\s*(?P<subject>.*)$")
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
PRREF = re.compile(r"\(#(\d+)\)\s*$")
KNOWN_TYPES = {"feat", "fix", "docs", "test", "refactor", "perf", "chore", "ci", "build", "style", "revert"}


def run(*args):
    return subprocess.run(["git", "-C", SRC, *args], capture_output=True, text=True, check=True).stdout


def login_map():
    """sha -> login from the GitHub commits API cache, if present."""
    f = CACHE / "gh" / "commits.json"
    if not f.exists():
        return {}
    m = {}
    for c in json.loads(f.read_text()):
        a = c.get("author") or {}
        if a.get("login"):
            m[c["sha"]] = a["login"]
    return m


def main():
    sep = "\x1e"
    fmt = f"{sep}%H%x1f%h%x1f%aI%x1f%cI%x1f%an%x1f%P%x1f%s"
    raw = run("log", REF, "--reverse", "--date-order", f"--format={fmt}", "--numstat", "--no-renames")
    logins = login_map()
    name_to_login = {}
    rows = []
    for chunk in raw.split(sep)[1:]:
        head, _, stat = chunk.partition("\n")
        full, short, adate, cdate, an, parents, subj = head.split("\x1f")
        add = dele = files = 0
        for line in stat.strip().splitlines():
            parts = line.split("\t")
            if len(parts) != 3:
                continue
            a, d, _ = parts
            files += 1
            if a != "-":
                add += int(a)
                dele += int(d)
        login = logins.get(full)
        if login:
            name_to_login.setdefault(an, login)
        rows.append(dict(full=full, h=short, adate=adate, cdate=cdate, an=an, login=login,
                         merge=len(parents.split()) > 1, subj=subj, add=add, dele=dele, files=files))
    authors, aidx, unlinked = [], {}, {}
    cols = {k: [] for k in ("hash", "date", "type", "scope", "subject", "pr", "files", "add", "del", "author", "merge")}
    types = {}
    for r in rows:
        who = r["login"] or name_to_login.get(r["an"])
        if not who:
            # no public GitHub login is known for this git name: keep it anonymous
            who = unlinked.setdefault(r["an"], f"unlinked-{len(unlinked) + 1}")
        if who not in aidx:
            aidx[who] = len(authors)
            authors.append(who)
        subj = EMAIL.sub("[email]", r["subj"])
        m = CONV.match(subj)
        typ, scope = "", ""
        if m and m.group("type").lower() in KNOWN_TYPES:
            typ, scope, subj = m.group("type").lower(), (m.group("scope") or ""), m.group("subject")
            if m.group("bang"):
                typ += "!"
        elif not m:
            am = re.match(r"^([a-z][\w./-]{1,24}):\s+(.*)$", subj)
            if am and am.group(1).lower() not in ("merge", "revert", "http", "https"):
                scope, subj = am.group(1), am.group(2)
        pm = PRREF.search(subj)
        pr = int(pm.group(1)) if pm else 0
        cols["hash"].append(r["h"][:9])
        cols["date"].append(r["cdate"])
        cols["type"].append(typ)
        cols["scope"].append(scope)
        cols["subject"].append(subj)
        cols["pr"].append(pr)
        cols["files"].append(r["files"])
        cols["add"].append(r["add"])
        cols["del"].append(r["dele"])
        cols["author"].append(aidx[who])
        cols["merge"].append(1 if r["merge"] else 0)
    out = {
        "source": "git log (every commit reachable from main, date order) of github.com/Gaurav-Gosain/tuios",
        "ref": run("rev-parse", "--short=9", REF).strip(),
        "count": len(rows),
        "note": "date is the committer date (when the commit reached main). add/del count lines from git numstat; binary files count as files but not lines. Merge commits carry 0 lines and 0 files; the commits they merge carry the diff.",
        "authors": authors,
        "columns": list(cols.keys()),
        "data": cols,
    }
    s = json.dumps(out, separators=(",", ":"), ensure_ascii=False)
    (DATA / "commits.json").write_text(s)
    gz = len(gzip.compress(s.encode(), 9))
    sys.stderr.write(f"commits.json: {len(rows)} commits, {len(s)} bytes, gzip {gz} bytes\n")


if __name__ == "__main__":
    main()
