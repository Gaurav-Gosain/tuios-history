#!/usr/bin/env python3
"""Build data/internals.json: every tuios feature, mapped to the code.

What can be read from the code is read from it on every run:
  - the commands and their flags (tuios help --json),
  - the keybinding actions and their default keys (tuios keybinds list --json),
  - the config options (tuios list-options --json),
  - the protocol verbs (tuios list-verbs --json),
  - where each command, action, option and verb is in the source,
  - the packages, their size and their imports,
  - when each name first appeared in the history, and the PR and release.
The explanations are hand-written in scripts/curated/internals/*.yaml and are
kept across runs. A code reference there names a path and a symbol, and this
script finds the line, so the links follow the code as it moves.

Usage: TUIOS_SRC=/path/to/tuios/checkout python3 scripts/internals.py [--offline]
The checkout should be at origin/main. The script builds the tuios binary into
.cache/internals, and for the command locations it copies one test file into
cmd/tuios for the length of one go test run.
"""
import argparse, collections, datetime as dt, fnmatch, glob, html, json, os
import pathlib, re, shutil, subprocess, sys, urllib.request

import yaml

UA = {"User-Agent": "tuios-history-internals/1"}


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read().decode(errors="replace")

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CUR = ROOT / "scripts" / "curated" / "internals"
CACHE = ROOT / ".cache" / "internals"
REPO = "Gaurav-Gosain/tuios"
GH = "https://github.com/" + REPO

ap = argparse.ArgumentParser()
ap.add_argument("--src", default=os.environ.get("TUIOS_SRC", str(pathlib.Path.home() / "dev" / "tuios")))
ap.add_argument("--offline", action="store_true", help="use cached docs pages only")
ap.add_argument("--strict", action="store_true", help="exit 1 when a curated reference does not resolve")
args = ap.parse_args()
SRC = pathlib.Path(args.src).resolve()
CACHE.mkdir(parents=True, exist_ok=True)
problems = []


def sh(cmd, cwd=SRC, env=None, check=True):
    r = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True)
    if check and r.returncode != 0:
        sys.exit(f"{' '.join(map(str, cmd))} failed:\n{r.stdout[-2000:]}\n{r.stderr[-2000:]}")
    return r.stdout


def nice(cmd):
    pre = []
    if shutil.which("nice"):
        pre += ["nice", "-n", "10"]
    if shutil.which("taskset"):
        pre += ["taskset", "-c", "0-7"]
    return pre + cmd


def load_yaml(name):
    p = CUR / name
    return yaml.safe_load(p.read_text()) if p.exists() else None


# ---------------------------------------------------------------- source
SHA = sh(["git", "rev-parse", "HEAD"]).strip()
SHA_DATE = sh(["git", "show", "-s", "--format=%cs", "HEAD"]).strip()
BLOB = f"{GH}/blob/{SHA}/"
TREE = f"{GH}/tree/{SHA}/"
print("source", SHA[:12], SHA_DATE, file=sys.stderr)

# A clean environment: no config of the person, no pane, no daemon.
XDG = CACHE / "xdg"
for d in ("config", "data", "state", "cache", "run"):
    (XDG / d).mkdir(parents=True, exist_ok=True)
ENV = {k: v for k, v in os.environ.items() if not k.startswith("TUIOS")}
ENV.update(XDG_CONFIG_HOME=str(XDG / "config"), XDG_DATA_HOME=str(XDG / "data"),
           XDG_STATE_HOME=str(XDG / "state"), XDG_CACHE_HOME=str(XDG / "cache"),
           XDG_RUNTIME_DIR=str(XDG / "run"), NO_COLOR="1")

BIN = CACHE / f"tuios-{SHA[:12]}"
# build the binary only when a cached dump for this commit is missing
if not BIN.exists() and not all((CACHE / f"{n}-{SHA[:12]}.json").exists() for n in ("help", "keys", "options", "verbs", "manifests")):
    print("building tuios", file=sys.stderr)
    for old in CACHE.glob("tuios-*"):
        old.unlink()
    sh(nice(["go", "build", "-o", str(BIN), "./cmd/tuios"]))


def dump(name, argv):
    p = CACHE / f"{name}-{SHA[:12]}.json"
    if not p.exists():
        p.write_text(sh([str(BIN)] + argv, env=ENV))
    return json.loads(p.read_text())


helpj = dump("help", ["help", "--json"])
keysj = dump("keys", ["keybinds", "list", "--json"])
# list-options and list-verbs ask a daemon: start a scratch one in the clean
# environment (its socket is under .cache), and stop it after.
if not all((CACHE / f"{n}-{SHA[:12]}.json").exists() for n in ("options", "verbs")):
    sh([str(BIN), "start-server"], env=ENV)
    try:
        optsj = dump("options", ["list-options", "--json"])
        verbsj = dump("verbs", ["list-verbs", "--json"])
    finally:
        sh([str(BIN), "kill-server"], env=ENV, check=False)
optsj = dump("options", [])
verbsj = dump("verbs", [])

def dump_commands(pkg, root):
    """Where each command's Run function is, with its flags: one go test in the
    program's folder, with a test file copied in for the run."""
    out = CACHE / f"cmdlocs-{pkg.replace('/', '_')}-{SHA[:12]}.jsonl"
    if not out.exists():
        print(f"finding command locations in {pkg}", file=sys.stderr)
        dst = SRC / pkg / "zz_internals_dump_test.go"
        if dst.exists():
            sys.exit(f"{dst} exists; remove it first")
        tmpl = (ROOT / "scripts" / "internals" / "cmdlocs_test.go.txt").read_text()
        dst.write_text(tmpl.replace("ROOT()", root + "()"))
        try:
            env = dict(ENV, INTERNALS_OUT=str(out))
            sh(nice(["go", "test", "-count=1", "-run", "TestInternalsDumpCommandLocations", "./" + pkg]), env=env)
        finally:
            dst.unlink()
    rows = {}
    for line in out.read_text().splitlines():
        r = json.loads(line)
        if r.get("file"):
            r["file"] = os.path.relpath(r["file"], SRC)
        rows[r["path"]] = r
    return rows


cmdlocs = dump_commands("cmd/tuios", "newRootCommand")
weblocs = dump_commands("cmd/tuios-web", "newRootCmd")

# ---------------------------------------------------------------- files
ALL_FILES = sh(["git", "ls-files"]).split("\n")
GO_FILES = [f for f in ALL_FILES if f.endswith(".go") and not f.endswith("_test.go")
            and "/testdata/" not in f and not f.startswith("e2e/") and not f.startswith("docs/")]
_text_cache = {}


def text(path):
    if path not in _text_cache:
        try:
            _text_cache[path] = (SRC / path).read_text(errors="replace")
        except (FileNotFoundError, IsADirectoryError):
            _text_cache[path] = None
    return _text_cache[path]


def lines_of(path):
    t = text(path)
    return t.count("\n") if t else 0


def link(path, line=None):
    if line:
        return f"{BLOB}{path}#L{line}"
    return (TREE if (SRC / path).is_dir() else BLOB) + path


# ---------------------------------------------------------------- code refs
def find_sym(path, sym):
    """Line of the declaration of sym in a file, or in the .go files of a folder."""
    files = [path]
    if (SRC / path).is_dir():
        files = sorted(f for f in GO_FILES if f.startswith(path.rstrip("/") + "/")
                       and "/" not in f[len(path.rstrip("/")) + 1:])
    name = sym.split(".")[-1]
    recv = sym.split(".")[0] if "." in sym else None
    pats = [
        re.compile(r"^func \([^)]*\*?" + re.escape(recv) + r"(\[[^\]]*\])?\) " + re.escape(name) + r"\b") if recv else None,
        re.compile(r"^func " + re.escape(name) + r"\b"),
        re.compile(r"^func \([^)]*\) " + re.escape(name) + r"\b") if not recv else None,
        re.compile(r"^(type|var|const) " + re.escape(name) + r"\b"),
        re.compile(r"^\t" + re.escape(name) + r"\b[^\n]*(=|\b(struct|interface)\b)"),
    ]
    for f in files:
        t = text(f)
        if t is None:
            continue
        for i, l in enumerate(t.split("\n"), 1):
            for p in pats:
                if p and p.search(l):
                    return f, i
    return None, None


def find_grep(path, pattern):
    files = [path]
    if (SRC / path).is_dir():
        files = sorted(f for f in ALL_FILES if f.startswith(path.rstrip("/") + "/"))
    rx = re.compile(pattern)
    for f in files:
        t = text(f)
        if t is None:
            continue
        for i, l in enumerate(t.split("\n"), 1):
            if rx.search(l):
                return f, i
    return None, None


def resolve(ref, where):
    """A curated code ref {path, sym | grep | line} to {path, line, sym, url}."""
    if isinstance(ref, str):
        ref = {"path": ref}
    path = ref["path"]
    if text(path) is None and not (SRC / path).is_dir():
        problems.append(f"{where}: no file {path}")
        return None
    out = {"path": path}
    if ref.get("sym"):
        f, line = find_sym(path, ref["sym"])
        if not f:
            problems.append(f"{where}: no {ref['sym']} in {path}")
            return None
        out.update(path=f, line=line, sym=ref["sym"])
    elif ref.get("grep"):
        f, line = find_grep(path, ref["grep"])
        if not f:
            problems.append(f"{where}: no /{ref['grep']}/ in {path}")
            return None
        out.update(path=f, line=line)
        if ref.get("label"):
            out["sym"] = ref["label"]
    out["_url"] = link(out["path"], out.get("line"))
    return out


# ---------------------------------------------------------------- systems
systems_cur = load_yaml("systems.yaml") or []
rules = load_yaml("rules.yaml") or {}
SYS_IDS = [s["id"] for s in systems_cur]
SYS = {s["id"]: s for s in systems_cur}
GLOBS = []
for s in systems_cur:
    for g in s.get("paths", []):
        GLOBS.append((g, s["id"]))
# Longest pattern first, so a file rule beats its folder's rule.
GLOBS.sort(key=lambda x: -len(x[0].replace("*", "")))


def system_of_file(f):
    for g, sid in GLOBS:
        if g.endswith("/"):
            if f.startswith(g):
                return sid
        elif fnmatch.fnmatch(f, g):
            return sid
    return None


file_sys = {}
unassigned = collections.Counter()
for f in GO_FILES:
    sid = system_of_file(f)
    if sid:
        file_sys[f] = sid
    else:
        unassigned[os.path.dirname(f)] += 1
sizes = collections.defaultdict(lambda: {"files": 0, "goLines": 0})
for f, sid in file_sys.items():
    sizes[sid]["files"] += 1
    sizes[sid]["goLines"] += lines_of(f)

# ---------------------------------------------------------------- packages and imports
MODS = {}
for gm in ALL_FILES:
    if gm.endswith("go.mod") and not gm.startswith(("e2e/", "docs/")) and "/testdata/" not in gm:
        t = text(gm) or ""
        m = re.search(r"^module (\S+)", t, re.M)
        if m:
            MODS[os.path.dirname(gm)] = m.group(1)


def import_dir(imp):
    best = None
    for d, mod in MODS.items():
        if imp == mod or imp.startswith(mod + "/"):
            if best is None or len(mod) > len(MODS[best]):
                best = d
    if best is None:
        return None
    rel = imp[len(MODS[best]):].lstrip("/")
    return os.path.join(best, rel) if best else rel


pkg_override = rules.get("package_system", {})
dir_sys = {}
by_dir = collections.defaultdict(collections.Counter)
for f, sid in file_sys.items():
    by_dir[os.path.dirname(f)][sid] += lines_of(f)
for d, c in by_dir.items():
    dir_sys[d] = pkg_override.get(d) or c.most_common(1)[0][0]

IMPORT_RX = re.compile(r'^import \(\n(.*?)^\)|^import (?:\w+ )?"([^"]+)"', re.S | re.M)
edge_count = collections.Counter()
edge_pkgs = collections.defaultdict(set)
# what crosses an import edge: the exported names the importing file uses
edge_syms = collections.defaultdict(collections.Counter)
SPEC_RX = re.compile(r'^\s*([\w.]+\s+)?"([^"]+)"', re.M)
pkg_names = {}


def pkg_name(d):
    if d not in pkg_names:
        name = os.path.basename(d)
        for f in file_sys:
            if os.path.dirname(f) == d and not f.endswith("_test.go"):
                m = re.search(r"^package (\w+)", text(f) or "", re.M)
                if m:
                    name = m.group(1)
                    break
        pkg_names[d] = name
    return pkg_names[d]
deps = collections.defaultdict(collections.Counter)
for f, sid in file_sys.items():
    t = text(f) or ""
    for m in IMPORT_RX.finditer(t):
        specs = SPEC_RX.findall(m.group(1)) if m.group(1) else [("", m.group(2))]
        for alias, imp in specs:
            alias = (alias or "").strip()
            d = import_dir(imp)
            if d is not None:
                to = dir_sys.get(d)
                if to and to != sid:
                    edge_count[(sid, to)] += 1
                    edge_pkgs[(sid, to)].add(d)
                    if alias not in ("_", "."):
                        local = alias or pkg_name(d)
                        for sym in re.findall(r"\b" + re.escape(local) + r"\.([A-Z]\w*)", t):
                            edge_syms[(sid, to)][local + "." + sym] += 1
            elif "." in imp.split("/")[0]:
                deps[sid]["/".join(imp.split("/")[:3])] += 1

# ---------------------------------------------------------------- history
def first_seen():
    p = CACHE / f"history-{SHA[:12]}.json"
    if p.exists():
        return json.loads(p.read_text())
    print("reading the history", file=sys.stderr)
    proc = subprocess.Popen(["git", "log", "--reverse", "--format=@@C %H %cI %s", "-p", "--unified=0",
                             "--no-renames", "--first-parent", "HEAD", "--", "*.go"],
                            cwd=SRC, stdout=subprocess.PIPE, text=True, errors="replace")
    use, toml, quoted = {}, {}, {}
    cur = None
    rx_use = re.compile(r'Use:\s*"([a-z0-9][a-z0-9-]*)')
    rx_toml = re.compile(r'toml:"([a-z0-9_]+)')
    rx_q = re.compile(r'"([a-z][a-z0-9_.:-]{2,80})"')
    for line in proc.stdout:
        if line.startswith("@@C "):
            _, h, date, subj = (line.rstrip("\n").split(" ", 3) + [""])[:4]
            cur = [h, date, subj]
            continue
        if not line.startswith("+") or line.startswith("+++"):
            continue
        for m in rx_use.finditer(line):
            use.setdefault(m.group(1), cur)
        for m in rx_toml.finditer(line):
            toml.setdefault(m.group(1), cur)
        for m in rx_q.finditer(line):
            quoted.setdefault(m.group(1), cur)
    proc.wait()
    out = {"use": use, "toml": toml, "quoted": quoted}
    p.write_text(json.dumps(out))
    return out


hist = first_seen()
pulls = {}
merge_pr = {}
gh_pulls = ROOT / ".cache" / "gh" / "pulls.json"
if gh_pulls.exists():
    for pr in json.loads(gh_pulls.read_text()):
        if pr.get("merged_at"):
            pulls[pr["number"]] = pr
            if pr.get("merge_commit_sha"):
                merge_pr[pr["merge_commit_sha"]] = pr["number"]
releases = []
tl = DATA / "timeline.json"
if tl.exists():
    for it in json.loads(tl.read_text())["items"]:
        if re.fullmatch(r"v\d+\.\d+\.\d+", it.get("tag", "")):
            releases.append((it["date"], it["tag"]))
releases.sort()


def since_of(entry):
    if not entry:
        return None
    h, date, subj = entry
    out = {"date": date[:10], "commit": h[:9], "url": f"{GH}/commit/{h}"}
    m = re.search(r"\(#(\d+)\)\s*$", subj)
    n = int(m.group(1)) if m else merge_pr.get(h)
    if n:
        out["pr"] = n
        out["prUrl"] = f"{GH}/pull/{n}"
    d = dt.datetime.fromisoformat(date).astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for rd, tag in releases:
        if rd >= d:
            out["release"] = tag
            break
    else:
        out["release"] = None
        out["unreleased"] = True
    return out


def earliest(*entries):
    es = [e for e in entries if e]
    return min(es, key=lambda e: e[1]) if es else None


def latest(*entries):
    es = [e for e in entries if e]
    return max(es, key=lambda e: e[1]) if es else None


# ---------------------------------------------------------------- docs anchors
def docs_index():
    p = CACHE / "docs-anchors.json"
    if args.offline and p.exists():
        return json.loads(p.read_text())
    try:
        sm = fetch("https://tuios.dev/sitemap.xml")
    except Exception as e:  # keep the last index when the site cannot be reached
        if p.exists():
            return json.loads(p.read_text())
        problems.append(f"docs: {e}")
        return {"pages": [], "anchors": {}}
    pages = [u for u in re.findall(r"<loc>([^<]+)</loc>", sm) if "/docs" in u]
    anchors = {}
    for u in pages:
        try:
            body = fetch(u)
        except Exception:
            continue
        for a in re.findall(r'\sid="([^"]+)"', body):
            a = html.unescape(a)
            if a.startswith(("radix-", "nd-", "_R", "toc-")) or a in ("tt-style",):
                continue
            anchors.setdefault(a, u)
    out = {"pages": pages, "anchors": anchors}
    p.write_text(json.dumps(out))
    return out


docs = docs_index()
ANCH = docs["anchors"]
PAGES = set(docs["pages"])


def doc_url(anchor):
    u = ANCH.get(anchor)
    return f"{u}#{anchor}" if u else None


# ---------------------------------------------------------------- rules
def rule_system(kind, name, extra=""):
    for r in rules.get(kind, []):
        if re.search(r["match"], name + extra):
            return r["system"]
    return None


feat_cur = load_yaml("features.yaml") or {}
features = []
FIDS = set()


def add(f):
    if f["id"] in FIDS:
        problems.append(f"duplicate feature id {f['id']}")
        return
    cur = feat_cur.get(f["id"]) or {}
    for k in ("plain", "tech", "system", "docs", "related", "usage", "name"):
        if cur.get(k):
            f[k] = cur[k]
    if cur.get("code"):
        refs = [resolve(c, f["id"]) for c in cur["code"]]
        f["code"] = [r for r in refs if r] + f.get("code", [])
    f["curated"] = bool(cur)
    FIDS.add(f["id"])
    features.append(f)


def strip_func(name):
    name = name.rsplit("/", 1)[-1]
    name = name.split(".", 1)[1] if "." in name else name
    return re.sub(r"(\.func\d+)+$", "", name)


# Verbs named in the source of a command: its constructor and the functions it calls.
FUNC_RX = re.compile(r"^func (?:\([^)]*\) )?(\w+)", re.M)
cmd_funcs = {}
for f in GO_FILES:
    if f.startswith("cmd/tuios/"):
        t = text(f)
        starts = [(m.start(), m.group(1)) for m in FUNC_RX.finditer(t)]
        for i, (s, n) in enumerate(starts):
            e = starts[i + 1][0] if i + 1 < len(starts) else len(t)
            cmd_funcs.setdefault(n, t[s:e])
VERB_NAMES = {v["verb"] for v in verbsj["verbs"]}
VERB_RX = re.compile(r'"([a-z][a-z0-9-]+)"')
CALL_RX = re.compile(r"\b([a-z]\w+)\(")


def verbs_used(fn):
    seen, out, todo = set(), set(), [(fn, 0)]
    while todo:
        n, depth = todo.pop()
        if n in seen or n not in cmd_funcs:
            continue
        seen.add(n)
        body = cmd_funcs[n]
        out |= {v for v in VERB_RX.findall(body) if v in VERB_NAMES}
        if depth < 2:
            todo += [(c, depth + 1) for c in CALL_RX.findall(body) if c in cmd_funcs]
    return sorted(out)


# ---------------------------------------------------------------- commands
shared_funcs = collections.Counter(r.get("func") for r in cmdlocs.values() if r.get("func"))
USE_SITES = []
for f in GO_FILES:
    if f.startswith("cmd/tuios/"):
        t = text(f)
        fn = None
        for i, l in enumerate(t.split("\n"), 1):
            m = FUNC_RX.match(l)
            if m:
                fn = m.group(1)
            m = re.search(r'Use:\s*"([a-z0-9][a-z0-9-]*)', l)
            if m:
                USE_SITES.append((m.group(1), f, i, fn))


def find_use(words):
    """The Use: line of a command whose Run function is shared: the site whose
    enclosing function names the most words of the command path."""
    leaf = words[-1]
    best = None
    for name, f, i, fn in USE_SITES:
        if name != leaf:
            continue
        low = (fn or "").lower()
        score = sum(1 for w in words[1:] if w.replace("-", "") in low)
        if best is None or score > best[0]:
            best = (score, f, i, fn)
    return (best[1], best[2], best[3]) if best else (None, None, None)


cmds = [c for c in helpj["commands"]]
by_path = {c["path"]: c for c in cmds}
cmd_found = 0
for c in cmds:
    path = c["path"]
    if path == "tuios help" or path.startswith("tuios help ") or path.startswith("tuios completion"):
        continue
    cmd_found += 1
    words = path.split()
    leaf = words[-1]
    fid = "cmd-" + "-".join(words[1:]) if len(words) > 1 else "cmd-tuios"
    loc = cmdlocs.get(path, {})
    code = []
    sym = None
    if loc.get("func") and shared_funcs[loc["func"]] > 1:
        loc = {}
    if loc.get("file") and loc["file"].startswith("cmd/tuios/"):
        sym = strip_func(loc["func"])
        f, line = find_sym(loc["file"], sym)
        code.append({"path": loc["file"], "line": line or loc["line"], "sym": sym,
                     "_url": link(loc["file"], line or loc["line"])})
    else:
        f, line, sym = find_use(words)
        if not f:
            # Commands built by a helper: use: "x" fields or add("x", ...).
            f, line = find_grep("cmd/tuios", r'(\buse:\s*|\badd\(|use, short[^=]*:?= |control\("[^"]*", |\w+Command\()"' + re.escape(leaf) + r'[ "]')
            sym = None
            if f:
                fn = None
                for l in text(f).split("\n")[:line]:
                    m = FUNC_RX.match(l)
                    if m:
                        fn = m.group(1)
                sym = fn
        if f:
            code.append({"path": f, "line": line, "sym": sym, "_url": link(f, line)})
    verbs = verbs_used(sym) if sym else []
    # since: the first Use: line with this leaf, and never before the parent.
    entry = hist["use"].get(leaf) or hist["quoted"].get(leaf)
    for i in range(2, len(words)):
        entry = latest(entry, hist["use"].get(words[i - 1]))
    sysid = rule_system("commands", path) or "client"
    usage = c["use"] if c["use"].startswith("tuios") else " ".join(words[:-1] + [c["use"]])
    f = {
        "id": fid, "name": path, "kind": "command", "system": sysid,
        "usage": usage,
        "plain": c.get("short", ""),
        "long": c.get("long", ""),
        "tech": "",
        "flags": [{"name": x["name"], "type": x.get("type"), "usage": x.get("usage", "")}
                  for x in c.get("flags", [])],
        "verbs": verbs,
        "code": code,
        "since": since_of(entry),
        "docs": next((doc_url("-".join(words[:n])) for n in range(len(words), 1, -1) if doc_url("-".join(words[:n]))), None) or "https://tuios.dev/docs/cli-reference",
        "parent": ("cmd-" + "-".join(words[1:-1])) if len(words) > 2 else None,
    }
    tech = []
    if sym and code:
        tech.append(f"Defined in {code[0]['path']} ({sym}).")
    if verbs:
        tech.append("Calls the daemon with the verbs " + ", ".join(verbs[:8]) + (" and more" if len(verbs) > 8 else "") + ".")
    f["tech"] = " ".join(tech)
    add(f)

# ---------------------------------------------------------------- actions (keys)
act_text = text("internal/config/actions.go") or ""
act_decl = {}
for i, l in enumerate(act_text.split("\n"), 1):
    m = re.search(r'\{Name: "([a-z0-9_]+)"', l)
    if m:
        act_decl.setdefault(m.group(1), i)
handlers = {}
for f in GO_FILES:
    if f.startswith("internal/input/"):
        for m in re.finditer(r'Register\("([a-z0-9_]+)",\s*([A-Za-z_]\w*)', text(f)):
            handlers.setdefault(m.group(1), m.group(2))
# The first place a quoted action name appears, for actions with no table row
# and no registered handler: keys that a view reads itself.
_help_hist = {}


def help_first(desc, path):
    """The first commit on main that adds a line with this help text to path."""
    if not path:
        return None
    if path not in _help_hist:
        p = CACHE / f"helplines-{path.replace('/', '_')}-{SHA[:12]}.json"
        if p.exists():
            _help_hist[path] = json.loads(p.read_text())
        else:
            log = sh(["git", "log", "--reverse", "--first-parent", "--format=@@C %H %cI %s", "-p", "--unified=0", "HEAD", "--", path])
            adds, cur = [], None
            for l in log.splitlines():
                if l.startswith("@@C "):
                    cur = (l.split(" ", 3) + [""])[1:4]
                elif l.startswith("+") and not l.startswith("+++") and cur:
                    adds.append([cur, l])
            _help_hist[path] = adds
            p.write_text(json.dumps(adds))
    for cur, l in _help_hist[path]:
        if desc in l:
            return cur
    return None


quoted_sites, keyed_sites = {}, {}
for f in GO_FILES:
    if f.startswith("internal/config/") and not f.endswith("_test.go"):
        for i, l in enumerate(text(f).split("\n"), 1):
            m = re.match(r'\s*"([a-z][a-z0-9_]*)":\s*\{"', l)
            if m:
                keyed_sites.setdefault(m.group(1), (f, i, "default keys"))
for pre in ("internal/config/", "internal/input/", "internal/app/", "cmd/guios/", "internal/"):
    for f in GO_FILES:
        if not f.startswith(pre) or f.endswith("_test.go"):
            continue
        fn = None
        for i, l in enumerate(text(f).split("\n"), 1):
            m = FUNC_RX.match(l)
            if m:
                fn = m.group(1)
            for q in re.findall(r'"([a-z][a-z0-9_]*)"', l):
                quoted_sites.setdefault(q, (f, i, fn))
rows_by_action = collections.OrderedDict()
for r in keysj:
    rows_by_action.setdefault(r["action"] or "@" + r["scope"] + "|" + r["description"], []).append(r)
act_found = 0
for a, rows in rows_by_action.items():
    act_found += 1
    keys = []
    scopes = []
    for r in rows:
        if r.get("scope") and r["scope"] not in scopes and r["scope"] != "unbound":
            scopes.append(r["scope"])
        for k in r.get("keys") or []:
            ks = (r.get("chord") + " " + k) if r.get("chord") else k
            if ks not in keys:
                keys.append(ks)
    r0 = rows[0]
    fid = "key-" + re.sub(r"[^a-z0-9]+", "-", a.lower()).strip("-")
    code = []
    fixed_desc = None
    if a.startswith("@"):
        # A key a view reads itself, with no action name: named by its scope
        # and its words, and found by its help line.
        sc, fixed_desc = a[1:].split("|", 1)
        fid = "key-fixed-" + re.sub(r"[^a-z0-9]+", "-", (sc + " " + fixed_desc).lower()).strip("-")[:64].rstrip("-")
        needle = '"' + fixed_desc + '"'
        f, line = find_grep("internal/app", re.escape(needle))
        if not f and ": " in fixed_desc:
            # Help lines built from a prefix constant and the rest of the words.
            needle = '"' + fixed_desc.split(": ", 1)[1] + '"'
            f, line = find_grep("internal/app", re.escape(needle))
        if f:
            code.append({"path": f, "line": line, "sym": "help table", "_url": link(f, line)})
    base = re.sub(r"_?\d+$", "", a)
    line = None if fixed_desc else (act_decl.get(a) or act_decl.get(base))
    if line:
        code.append({"path": "internal/config/actions.go", "line": line, "sym": "actionTable",
                     "_url": link("internal/config/actions.go", line)})
    h = handlers.get(a)
    hf = hl = None
    if h:
        hf, hl = find_sym("internal/input", h)
        if hf:
            code.append({"path": hf, "line": hl, "sym": h, "_url": link(hf, hl)})
    if not code and not fixed_desc:
        for cand in (a, base + "_", base):
            hit = keyed_sites.get(cand) or quoted_sites.get(cand)
            if hit:
                code.append({"path": hit[0], "line": hit[1], "sym": hit[2] or "keybinding", "_url": link(hit[0], hit[1])})
                break
    scope_names = sorted({r.get("scope_name") for r in rows if r.get("scope_name")})
    sysid = rule_system("actions", a, " @" + ",".join(scopes)) or "input"
    tech = []
    if h and hf:
        tech.append(f"The input dispatcher runs {h} ({hf}).")
    if scopes:
        tech.append("Key tables: " + ", ".join(scopes) + ".")
    if r0.get("fixed"):
        tech.append("tuios reads these keys itself, and they cannot be rebound.")
    sections = sorted({r.get("section") for r in rows if r.get("section")})
    entry = help_first(needle, code[0]["path"] if code else None) if fixed_desc else (hist["quoted"].get(a) or hist["quoted"].get(base))
    add({
        "id": fid, "name": fixed_desc or a, "kind": "key", "system": sysid,
        "usage": " | ".join(keys) if keys else "no default key: bind it in [keybindings], or run it from the command palette",
        "keys": keys, "scopes": scope_names, "fixed": bool(r0.get("fixed")),
        "plain": r0.get("description", ""), "tech": " ".join(tech), "code": code,
        "since": since_of(entry),
        "docs": next((doc_url("kb-" + s) for s in sections if doc_url("kb-" + s)), None) or "https://tuios.dev/docs/default-keys",
    })

# ---------------------------------------------------------------- config options
opt_found = 0
opt_files = [f for f in GO_FILES if f.startswith("internal/config/")]
for o in optsj["options"]:
    opt_found += 1
    p = o["path"]
    fid = "cfg-" + p.replace("_", "-").replace(".", "--")
    code = []
    for f in opt_files:
        t = text(f)
        i = t.find(f'Path: "{p}"')
        if i >= 0:
            line = t.count("\n", 0, i) + 1
            code.append({"path": f, "line": line, "sym": "optionTable", "_url": link(f, line)})
            break
    leaf = p.rsplit(".", 1)[-1]
    sysid = rule_system("options", p) or "config"
    accepted = o.get("accepted")
    usage = f"{p} = {o.get('default') or '...'} in config.toml, or tuios set-config {p} VALUE"
    tech = f"A {o.get('type')} option in the [{p.rsplit('.', 1)[0]}] table." if "." in p else f"A {o.get('type')} option."
    if o.get("min") is not None and o.get("max") is not None:
        tech += f" Range {o['min']} to {o['max']}."
    if accepted:
        tech += " Values: " + ", ".join(map(str, accepted)) + "."
    entry = earliest(hist["quoted"].get(p), hist["toml"].get(leaf) if leaf not in ("enabled", "mode", "enable", "position", "style", "command", "width", "height") else None)
    add({
        "id": fid, "name": p, "kind": "config", "system": sysid,
        "usage": usage, "type": o.get("type"), "default": o.get("default"),
        "accepted": accepted,
        "plain": o.get("description", ""), "tech": tech, "code": code,
        "since": since_of(entry),
        "docs": doc_url(p) or "https://tuios.dev/docs/option-reference",
    })

# ---------------------------------------------------------------- verbs
verb_found = 0
sess_files = [f for f in GO_FILES if f.startswith("internal/session/")]
for v in verbsj["verbs"]:
    verb_found += 1
    name = v["verb"]
    code = []
    for f in sess_files:
        t = text(f)
        i = t.find(f'\t"{name}": {{')
        if i < 0:
            continue
        line = t.count("\n", 0, i) + 1
        code.append({"path": f, "line": line, "sym": "verbRegistry", "_url": link(f, line)})
        m = re.search(r"handler:\s*\(\*Daemon\)\.(\w+)", t[i:i + 6000])
        nxt = t.find('\n\t\t"', i + 5)
        if m and (nxt < 0 or m.start() + i < nxt):
            hf, hl = find_sym("internal/session", "Daemon." + m.group(1))
            if hf:
                code.append({"path": hf, "line": hl, "sym": m.group(1), "_url": link(hf, hl)})
        break
    sysid = rule_system("verbs", name) or "daemon"
    params = [x["name"] for x in v.get("params") or []]
    tech = "A JSON verb on the daemon socket: one request line, one response line."
    if v.get("stream"):
        tech = "A streaming JSON verb on the daemon socket: after the response, events follow on the same connection."
    if code and len(code) > 1:
        tech += f" The daemon runs {code[1]['sym']}."
    add({
        "id": "verb-" + name, "name": name, "kind": "protocol", "system": sysid,
        "usage": json.dumps({"id": 1, "verb": name, "params": {p: "..." for p in params[:4]}}),
        "params": params,
        "plain": v.get("description", ""), "tech": tech, "code": code,
        "since": since_of(hist["quoted"].get(name)),
        "docs": doc_url(name) or "https://tuios.dev/docs/protocol-verbs",
    })

# ---------------------------------------------------------------- tuios-web commands
web_found = 0
for path, r in weblocs.items():
    if r.get("hidden") or " help" in path or " completion" in path:
        continue
    web_found += 1
    words = path.split()
    fid = "web-cmd-" + "-".join(words[1:]) if len(words) > 1 else "web-cmd-tuios-web"
    code = []
    if r.get("file", "").startswith("cmd/tuios-web/"):
        sym = strip_func(r["func"])
        f, line = find_sym(r["file"], sym)
        code.append({"path": r["file"], "line": line or r["line"], "sym": sym, "_url": link(r["file"], line or r["line"])})
    else:
        f, line = find_grep("cmd/tuios-web", r'Use:\s*"' + re.escape(words[-1]))
        if f:
            code.append({"path": f, "line": line, "sym": "Use: " + words[-1], "_url": link(f, line)})
    add({
        "id": fid, "name": path, "kind": "command", "system": "web",
        "usage": r["use"] if r["use"].startswith("tuios-web") else " ".join(words[:-1] + [r["use"]]),
        "plain": r.get("short", ""), "long": r.get("long", ""),
        "tech": f"A command of the tuios-web binary, defined in {code[0]['path']}." if code else "A command of the tuios-web binary.",
        "flags": [{"name": x["name"], "type": x.get("type"), "usage": x.get("usage", "")} for x in r.get("flags") or []],
        "code": code,
        "since": since_of(hist["use"].get(words[-1])),
        "docs": "https://tuios.dev/docs/cli-reference/tuios-web",
        "parent": ("web-cmd-" + "-".join(words[1:-1]) if len(words) > 2 else "web-cmd-tuios-web") if len(words) > 1 else None,
    })

# ---------------------------------------------------------------- modes (key scopes)
scope_rows = collections.OrderedDict()
for r in keysj:
    if r.get("scope") and r["scope"] != "unbound":
        scope_rows.setdefault(r["scope"], []).append(r)
for sc, rows in scope_rows.items():
    fid = "mode-" + re.sub(r"[^a-z0-9]+", "-", sc)
    f, line = find_grep("internal/config/keybind_scopes.go", r'= "' + re.escape(sc) + '"')
    if not f:
        f, line = find_grep("internal/config", '"' + re.escape(sc) + '"')
    acts = []
    for r in rows:
        k = "key-" + re.sub(r"[^a-z0-9]+", "-", r["action"].lower()).strip("-")
        if k not in acts:
            acts.append(k)
    sections = sorted({r["section"] for r in rows if r.get("section")})
    add({
        "id": fid, "name": rows[0].get("scope_name") or sc, "kind": "mode", "system": "input",
        "usage": sc,
        "plain": "", "tech": f"Key scope {sc}: {len(acts)} actions, read from the config tables " + ", ".join(sections) + ".",
        "code": [{"path": f, "line": line, "sym": sc, "_url": link(f, line)}] if f else [],
        "since": None,
        "docs": "https://tuios.dev/docs/keybindings/keys-by-mode",
        "members": acts,
    })

# ---------------------------------------------------------------- sidebar sections
sec_src = text("internal/config/constants.go") or ""
m = re.search(r"var SidebarSectionNames = \[\]string\{([^}]*)\}", sec_src)
sec_names = [x.strip().strip('"') for x in m.group(1).split(",")] if m else []
sec_names = [{"SidebarSectionCustom": "custom", "SidebarSectionPane": "pane"}.get(x, x) for x in sec_names] + ["spacer"]
for name in sec_names:
    key = {"custom": "config.SidebarSectionCustom:", "pane": "config.SidebarSectionPane:"}.get(name, '"' + name + '":')
    f, line = find_grep("internal/app/sidebar_layout.go", re.escape(key)) if name != "spacer" else find_grep("internal/config/constants.go", r"const SidebarSectionSpacer")
    add({
        "id": "sidebar-" + name, "name": name, "kind": "sidebar", "system": "sidebar",
        "usage": "appearance.sidebar.sections",
        "plain": "", "tech": "",
        "code": [{"path": f, "line": line, "sym": name, "_url": link(f, line)}] if f else [],
        "since": None,
        "docs": "https://tuios.dev/docs/session-rail",
        "related": ["cfg-appearance--sidebar--sections"],
    })

# ---------------------------------------------------------------- agent programs (harness manifests)
def manifest_added():
    p = CACHE / f"manifests-{SHA[:12]}.json"
    if p.exists():
        return json.loads(p.read_text())
    out = {}
    cur = None
    log = sh(["git", "log", "--reverse", "--first-parent", "--diff-merges=first-parent", "--no-renames",
              "--diff-filter=A", "--name-only", "--format=@@C %H %cI %s", "HEAD", "--", "*manifests/*.toml"])
    for line in log.splitlines():
        if line.startswith("@@C "):
            cur = (line.split(" ", 3) + [""])[1:4]
        elif line.strip() and cur:
            out.setdefault(os.path.basename(line.strip()), cur)
    p.write_text(json.dumps(out))
    return out


import tomllib
man_added = manifest_added()
agent_found = 0
for mp in sorted((SRC / "harness" / "manifests").glob("*.toml")):
    agent_found += 1
    mf = tomllib.loads(mp.read_text())
    rel = os.path.relpath(mp, SRC)
    name = mf.get("display_name") or mf["id"]
    det = mf.get("detect") or {}
    caps, tech = [], []
    if det:
        tech.append("Found by " + ", ".join(k for k in ("comm", "argv0", "argv_path", "exe_glob") if det.get(k)) + ".")
    for sec, what in (("screen", "screen"), ("title", "window title"), ("notify", "notifications")):
        rules = (mf.get(sec) or {}).get("rule") or []
        if rules:
            caps.append(what)
            tech.append(f"{len(rules)} {what} rules.")
    if (mf.get("transcript") or {}).get("reader"):
        caps.append("transcript")
        tech.append("Transcript reader " + mf["transcript"]["reader"] + ".")
    if mf.get("resume"):
        caps.append("resume")
        tech.append("Resumes with " + " ".join(mf["resume"].get("argv", [])) + ".")
    if mf.get("prompt_box"):
        caps.append("drafts")
    if mf.get("input"):
        tech.append("Prompts are submitted with " + str(mf["input"].get("submit", "cr")) + (", bracketed paste" if mf["input"].get("bracketed_paste") else "") + ".")
    plain = f"tuios knows {name}. It finds {name} in a pane and reads its state from the " + (", ".join(caps[:3]) or "process") + "."
    if "resume" in caps:
        plain += f" It can start {name} again on the same conversation."
    add({
        "id": "agent-" + mf["id"], "name": name, "kind": "agent", "system": "agents",
        "usage": mf["id"] + ((" (also " + ", ".join(mf.get("aliases") or []) + ")") if mf.get("aliases") else ""),
        "plain": plain, "tech": " ".join(tech),
        "code": [{"path": rel, "line": 1, "sym": mp.name, "_url": link(rel, 1)}],
        "since": since_of(man_added.get(mp.name)),
        "docs": "https://tuios.dev/docs/libraries/harness",
        "related": ["cmd-integration-install", "cmd-explain-agent-detect"],
    })

# ---------------------------------------------------------------- curated features
for x in load_yaml("extra_features.yaml") or []:
    f = dict(x)
    f["code"] = [r for r in (resolve(c, f["id"]) for c in f.get("code", [])) if r]
    f["since"] = since_of(hist["quoted"].get(f.pop("since_token"))) if f.get("since_token") else None
    if f.get("system") not in SYS:
        problems.append(f"{f['id']}: unknown system {f.get('system')}")
    add(f)

# A curated feature with no since takes it from its first related feature.
by_id = {f["id"]: f for f in features}
for f in features:
    if f.get("since") is None and f.get("related"):
        f["since"] = next((by_id[r]["since"] for r in f["related"] if r in by_id and by_id[r].get("since")), None)

# Every feature names a system that exists.
for f in features:
    if f["system"] not in SYS:
        problems.append(f"{f['id']}: unknown system {f['system']}")
    for r in f.get("related") or []:
        pass
known = {f["id"] for f in features}
for f in features:
    if f.get("related"):
        bad = [r for r in f["related"] if r not in known]
        if bad:
            problems.append(f"{f['id']}: related ids not found: {bad}")

# ---------------------------------------------------------------- systems out
by_sys = collections.defaultdict(collections.Counter)
for f in features:
    by_sys[f["system"]][f["kind"]] += 1
def vkey(v):
    return tuple(int(x) for x in re.findall(r"\d+", v))


systems = []
for s in systems_cur:
    sid = s["id"]
    key_files = [r for r in (resolve(k, f"system {sid}") for k in s.get("key_files", [])) if r]
    for kf, k in zip(key_files, [k for k in s.get("key_files", [])]):
        if isinstance(k, dict) and k.get("why"):
            kf["why"] = k["why"]
    pkgs = sorted({os.path.dirname(f) for f, x in file_sys.items() if x == sid})
    systems.append({
        "id": sid, "name": s["name"], "group": s["group"],
        "plain": s["plain"].strip(), "tech": s["tech"].strip(),
        "runs": s.get("runs", "").strip(), "dataflow": s.get("dataflow", "").strip(),
        "lib": (s.get("libs") or [None])[0], "libs": s.get("libs") or [],
        "since": s.get("since"),
        "paths": [p for p in s.get("paths", [])],
        "packages": pkgs,
        "keyFiles": key_files,
        "docs": s.get("docs") or [],
        "size": dict(sizes[sid]),
        "deps": [d for d, _ in deps[sid].most_common(8)],
        "featureCounts": dict(by_sys[sid]),
    })

# ---------------------------------------------------------------- edges out
edges = []
helper_use = collections.Counter()
curated_edges = load_yaml("edges.yaml") or []
curated_pairs = {(e.get("from"), e.get("to")) for e in curated_edges}
for (a, b), n in sorted(edge_count.items(), key=lambda x: -x[1]):
    if b == "toolkit":
        helper_use[a] += n
        continue
    # a curated edge says more than the import graph, and a bare import says nothing
    if (a, b) in curated_pairs:
        continue
    top = [s for s, _ in edge_syms[(a, b)].most_common(3)]
    if not top:
        continue
    edges.append({"from": a, "to": b, "kind": "calls", "weight": n, "label": ", ".join(top),
                  "symbols": [s for s, _ in edge_syms[(a, b)].most_common(8)]})
for e in curated_edges:
    for k in ("from", "to"):
        if e[k] not in SYS:
            problems.append(f"edge {e}: unknown system {e[k]}")
    e = dict(e)
    if e.get("verbs_from"):
        frm = e.pop("verbs_from")
        e["messages"] = sorted(f["name"] for f in features if f["kind"] == "protocol" and f["system"] in frm)
    edges.append(e)

# ---------------------------------------------------------------- flows out
flows = []
for fl in load_yaml("flows.yaml") or []:
    steps = []
    for i, st in enumerate(fl["steps"], 1):
        st = dict(st)
        if st.get("system") not in SYS:
            problems.append(f"flow {fl['id']} step {i}: unknown system {st.get('system')}")
        if st.get("feature") and st["feature"] not in known:
            problems.append(f"flow {fl['id']} step {i}: unknown feature {st['feature']}")
        if st.get("code"):
            st["code"] = resolve(st["code"], f"flow {fl['id']} step {i}")
        steps.append(st)
    flows.append({"id": fl["id"], "title": fl["title"], "plain": fl["plain"].strip(), "steps": steps})

# ---------------------------------------------------------------- coverage
def cov(kind, found):
    mapped = [f for f in features if f["kind"] == kind and not f["id"].startswith("web-cmd-")]
    return {"found": found, "mapped": len(mapped),
            "withCode": sum(1 for f in mapped if f.get("code")),
            "withSince": sum(1 for f in mapped if f.get("since")),
            "withDocs": sum(1 for f in mapped if f.get("docs")),
            "curated": sum(1 for f in mapped if f.get("curated"))}


coverage = {
    "commands": cov("command", cmd_found),
    "actions": cov("key", act_found),
    "config": cov("config", opt_found),
    "verbs": cov("protocol", verb_found),
    "webCommands": {"found": web_found, "mapped": sum(1 for f in features if f["id"].startswith("web-cmd-"))},
    "agentPrograms": {"found": agent_found, "mapped": sum(1 for f in features if f["kind"] == "agent" and f["id"].startswith("agent-"))},
    "modes": {"found": len(scope_rows), "mapped": sum(1 for f in features if f["kind"] == "mode")},
    "sidebarSections": {"found": len(sec_names), "mapped": sum(1 for f in features if f["kind"] == "sidebar")},
    "other": {k: sum(1 for f in features if f["kind"] == k) for k in ("mode", "pane", "sidebar", "agent", "capability", "other")},
    "goFiles": {"total": len(GO_FILES), "inSystems": len(file_sys),
                "unassignedDirs": dict(unassigned.most_common())},
}

def strip_urls(x):
    if isinstance(x, dict):
        return {k: strip_urls(v) for k, v in x.items() if k != "_url"}
    if isinstance(x, list):
        return [strip_urls(v) for v in x]
    return x


features = strip_urls(features)
out = {
    "note": "Every tuios feature mapped to the code. A code reference is {path, line, sym}: link it as https://github.com/Gaurav-Gosain/tuios/blob/<source.commit>/<path>#L<line>. Commands, keys, config options and protocol verbs are read from the tuios binary built at source.commit; code links pin to that commit; since is the first commit on main whose diff adds the name (a command's Use line, an action, option or verb name in quotes), with its PR and the first release after it. Explanations marked curated are hand-written and checked against the code. Regenerate with scripts/internals.py.",
    "source": {"repo": REPO, "commit": SHA, "date": SHA_DATE},
    "systems": strip_urls(systems),
    "edges": edges,
    "features": features,
    "flows": strip_urls(flows),
    "coverage": coverage,
}
(DATA / "internals.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
print(json.dumps(coverage, indent=1), file=sys.stderr)
print(f"{len(systems)} systems, {len(edges)} edges, {len(features)} features, {len(flows)} flows", file=sys.stderr)
if problems:
    print("problems:\n  " + "\n  ".join(problems), file=sys.stderr)
    if args.strict:
        sys.exit(1)
