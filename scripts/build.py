#!/usr/bin/env python3
"""Build data/*.json from the GitHub cache (.cache/gh), data/commits.json,
the tuios git history (read only) and the curated overlays in
scripts/curated/. Rerunnable: run fetch_github.py and git_commits.py first.
"""
import datetime as dt, gzip, json, os, pathlib, re, subprocess, sys
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
GH = ROOT / ".cache" / "gh"
CUR = ROOT / "scripts" / "curated"
SRC = os.environ.get("TUIOS_SRC", str(pathlib.Path.home() / "dev" / "tuios"))
REPO_URL = "https://github.com/Gaurav-Gosain/tuios"
BOTS = re.compile(r"\[bot\]$|^dependabot|^github-actions")
EPOCH = dt.date(2025, 9, 1)  # Monday of the week of the first commit


def load(name):
    return json.loads((GH / f"{name}.json").read_text())


def cur(name, default):
    f = CUR / f"{name}.json"
    return json.loads(f.read_text()) if f.exists() else default


def git(*args):
    return subprocess.run(["git", "-C", SRC, *args], capture_output=True, text=True, check=True).stdout


def parse(ts):
    return dt.datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(dt.timezone.utc)


def monday(d):
    d = d.date() if isinstance(d, dt.datetime) else d
    return d - dt.timedelta(days=d.weekday())


def week_index(ts):
    return (monday(parse(ts)) - EPOCH).days // 7


def dump(name, obj):
    s = json.dumps(obj, separators=(",", ":"), ensure_ascii=False)
    (DATA / f"{name}.json").write_text(s)
    gz = len(gzip.compress(s.encode(), 9))
    sys.stderr.write(f"{name}.json: {len(s)} bytes, gzip {gz}\n")
    return gz


# ---------------------------------------------------------------- commits
def commits():
    c = json.loads((DATA / "commits.json").read_text())
    d = c["data"]
    rows = []
    for i in range(c["count"]):
        rows.append({k: d[k][i] for k in c["columns"]} | {"login": c["authors"][d["author"][i]]})
    return c, rows


# ---------------------------------------------------------------- timeline
LIB_PREFIX = re.compile(r"^([a-z]+)/v(.+)$")


def tag_dates():
    out = {}
    for line in git("for-each-ref", "refs/tags", "--format=%(refname:short)\t%(creatordate:iso-strict)\t%(*committerdate:iso-strict)\t%(committerdate:iso-strict)").splitlines():
        name, created, peeled, cdate = (line.split("\t") + ["", "", ""])[:4]
        out[name] = created or peeled or cdate
    return out


BOLD = re.compile(r"^\s*[-*]\s+\*\*(.+?)\*\*")
FEAT = re.compile(r"^\s*\*\s+[0-9a-f]{40}:?\s+feat(?:\([^)]*\))?:\s*(.+?)\s*(?:\(@[^)]*\))?\s*$")


def auto_features(body):
    """Headline features from a release body: bold bullet leads under the
    first highlight-like section, else the feat: lines of a goreleaser log."""
    feats = []
    for line in (body or "").splitlines():
        m = BOLD.match(line)
        if m:
            t = m.group(1).strip().rstrip(".:")
            if t and t not in feats:
                feats.append(t)
        if len(feats) >= 6:
            break
    if not feats:
        for line in (body or "").splitlines():
            m = FEAT.match(line)
            if m:
                feats.append(m.group(1))
            if len(feats) >= 6:
                break
    return feats


def timeline():
    rels = {r["tag_name"]: r for r in load("releases") if not r.get("draft")}
    public = [t["name"] for t in load("tags")]
    dates = tag_dates()
    overlay = cur("timeline", {})
    items = []
    for tag in public:
        r = rels.get(tag)
        m = LIB_PREFIX.match(tag)
        date = (r and r.get("published_at")) or dates.get(tag)
        if not date:
            continue
        date = parse(date).strftime("%Y-%m-%dT%H:%M:%SZ")
        if m:
            kind, lib = "lib", f"tuios.dev/{m.group(1)}"
            url = f"{REPO_URL}/tree/{tag}/{m.group(1)}"
        else:
            kind, lib = ("release" if r else "tag"), None
            url = r["html_url"] if r else f"{REPO_URL}/tree/{tag}"
        o = overlay.get(tag, {})
        if m and not o:
            o = {"summary": cur("libraries", {}).get(m.group(1), "")}
        it = {
            "tag": tag,
            "date": date,
            "week": week_index(date),
            "kind": kind,
            "title": o.get("title") or (f"{lib} {tag.split('/')[1]}" if lib else tag),
            "version": tag.split("/")[-1],
            "summary": o.get("summary", ""),
            "features": o.get("features") or (auto_features(r["body"]) if r else []),
            "url": url,
        }
        if lib:
            it["lib"] = lib
        if r:
            assets = [a for a in r.get("assets", [])]
            it["assets"] = len(assets)
            it["downloads"] = sum(a.get("download_count", 0) for a in assets)
        if o.get("uncertain"):
            it["uncertain"] = o["uncertain"]
        it["curated"] = tag in overlay
        items.append(it)
    items.sort(key=lambda x: x["date"])
    return items


# ---------------------------------------------------------------- weeks
def weeks(rows, tl, blog=()):
    pulls = load("pulls")
    issues = [i for i in load("issues") if "pull_request" not in i]
    stars = load("stargazers")
    today = dt.datetime.now(dt.timezone.utc)
    n = (monday(today) - EPOCH).days // 7 + 1
    W = [dict(i=i, week=str(EPOCH + dt.timedelta(weeks=i)), commits=0, add=0, dele=0, prs=0,
              issues_opened=0, issues_closed=0, stars=0, stars_total=0, contributors=set(), releases=[])
         for i in range(n)]
    for r in rows:
        w = W[week_index(r["date"])]
        w["commits"] += 1
        w["add"] += r["add"]
        w["dele"] += r["del"]
        if not BOTS.search(r["login"]):
            w["contributors"].add(r["login"])
    for p in pulls:
        if p.get("merged_at"):
            w = W[week_index(p["merged_at"])]
            w["prs"] += 1
            lg = p["user"]["login"]
            if not BOTS.search(lg):
                w["contributors"].add(lg)
    for i in issues:
        W[week_index(i["created_at"])]["issues_opened"] += 1
        if i.get("closed_at"):
            W[week_index(i["closed_at"])]["issues_closed"] += 1
    for s in stars:
        W[week_index(s["starred_at"])]["stars"] += 1
    for t in tl:
        W[t["week"]]["releases"].append(t["tag"])
    for p in blog:
        W[p["week"]].setdefault("posts", 0)
        W[p["week"]]["posts"] += 1
    total = 0
    out = []
    for w in W:
        total += w["stars"]
        out.append({"i": w["i"], "week": w["week"], "commits": w["commits"], "add": w["add"], "del": w["dele"],
                    "prs": w["prs"], "issues_opened": w["issues_opened"], "issues_closed": w["issues_closed"],
                    "stars": w["stars"], "stars_total": total,
                    "posts": w.get("posts", 0),
                    "contributors": sorted(w["contributors"], key=str.lower), "releases": w["releases"]})
    return out


def story(rows, tl, wk):
    s = cur("story", {"chapters": []})
    pulls = [p for p in load("pulls") if p.get("merged_at")]
    issues = [i for i in load("issues") if "pull_request" not in i]
    stars = sorted(x["starred_at"] for x in load("stargazers"))
    now = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    gf = DATA / "growth.json"
    BINS = json.loads(gf.read_text())["release_archives"] if gf.exists() else []
    out = []
    for ch in s["chapters"]:
        lo, hi = ch["from"], (ch.get("to") or now)
        inr = lambda ts: lo <= parse(ts).strftime("%Y-%m-%d") <= hi
        cr = [r for r in rows if inr(r["date"])]
        who = {r["login"] for r in cr if not BOTS.search(r["login"]) and not r["login"].startswith("unlinked-")}
        prs = [p for p in pulls if inr(p["merged_at"])]
        who |= {p["user"]["login"] for p in prs if not BOTS.search(p["user"]["login"])}
        st = {
            "commits": len(cr),
            "add": sum(r["add"] for r in cr),
            "del": sum(r["del"] for r in cr),
            "prs_merged": len(prs),
            "issues_opened": sum(1 for i in issues if inr(i["created_at"])),
            "stars_gained": sum(1 for x in stars if inr(x)),
            "stars_at_end": sum(1 for x in stars if parse(x).strftime("%Y-%m-%d") <= hi),
            "contributors": len(who),
            "releases": [t["tag"] for t in tl if inr(t["date"]) and t["kind"] != "lib"],
            "lib_tags": sum(1 for t in tl if inr(t["date"]) and t["kind"] == "lib"),
        }
        c = dict(ch)
        c["to"] = ch.get("to")
        c["week_from"] = (monday(dt.date.fromisoformat(lo)) - EPOCH).days // 7
        c["week_to"] = (monday(dt.date.fromisoformat(hi)) - EPOCH).days // 7
        bins = [b for b in BINS if parse(b["date"]).strftime("%Y-%m-%d") <= hi and b.get("linux_amd64_binary")]
        if bins:
            st["binary_bytes_at_end"] = bins[-1]["linux_amd64_binary"]
            st["binary_release_at_end"] = bins[-1]["tag"]
        c["stats"] = st
        out.append(c)
    return {"generated": now, "note": s.get("note", ""), "chapters": out}


def people(rows):
    pulls = load("pulls")
    issues = [i for i in load("issues") if "pull_request" not in i]
    disc = load("discussions") if (GH / "discussions.json").exists() else []
    details = json.loads((GH / "pr_details.json").read_text()) if (GH / "pr_details.json").exists() else {}
    P = defaultdict(lambda: {"commits": 0, "add": 0, "del": 0, "prs_opened": 0, "prs_merged": 0,
                             "issues_opened": 0, "discussions": 0, "firsts": [], "prs": []})
    for r in rows:
        lg = r["login"]
        if BOTS.search(lg) or lg.startswith("unlinked-"):
            continue
        p = P[lg]
        p["commits"] += 1
        p["add"] += r["add"]
        p["del"] += r["del"]
        p["firsts"].append((r["date"], "commit", r["hash"], r["subject"]))
    for pr in pulls:
        lg = pr["user"]["login"]
        if BOTS.search(lg):
            continue
        p = P[lg]
        p["prs_opened"] += 1
        if pr.get("merged_at"):
            p["prs_merged"] += 1
            d = details.get(str(pr["number"]), {})
            p["prs"].append({"n": pr["number"], "title": pr["title"], "date": pr["merged_at"],
                             "size": d.get("additions", 0) + d.get("deletions", 0)})
            p["firsts"].append((pr["merged_at"], "pr", pr["number"], pr["title"]))
    for i in issues:
        lg = i["user"]["login"]
        if BOTS.search(lg):
            continue
        P[lg]["issues_opened"] += 1
    for d in disc:
        lg = (d.get("author") or {}).get("login")
        if lg and not BOTS.search(lg):
            P[lg]["discussions"] += 1
    code, community = [], []
    for lg, p in P.items():
        row = {"login": lg, "url": f"https://github.com/{lg}"}
        if p["commits"] or p["prs_merged"]:
            first = min(p["firsts"], key=lambda f: parse(f[0]))
            row["first"] = {"date": parse(first[0]).strftime("%Y-%m-%dT%H:%M:%SZ"), "week": week_index(first[0]), "kind": first[1],
                            "ref": first[2], "title": first[3]}
            row.update({k: p[k] for k in ("commits", "add", "del", "prs_merged", "prs_opened", "issues_opened", "discussions")})
            notable = sorted(p["prs"], key=lambda x: -x["size"])[:3] if lg != "Gaurav-Gosain" else []
            row["notable_prs"] = [{"n": x["n"], "title": x["title"], "date": x["date"][:10], "lines": x["size"]} for x in notable]
            code.append(row)
        elif p["issues_opened"] or p["discussions"] or p["prs_opened"]:
            row.update({k: p[k] for k in ("issues_opened", "discussions", "prs_opened")})
            community.append(row)
    code.sort(key=lambda r: r["first"]["date"])
    community.sort(key=lambda r: -(r["issues_opened"] + r["discussions"]))
    for n, r in enumerate(code):
        r["order"] = n + 1
    return {"note": "People by public GitHub login only. Code contributors have a commit on main or a merged pull request. commits, add and del come from git and only count commits whose author GitHub links to the login. notable_prs are the largest merged PRs by lines changed (outside contributors only). community lists people who opened issues, discussions or unmerged pull requests, most active first.",
            "contributors": code, "community": community[:60], "community_total": len(community)}


STAR_MARKS = [1, 10, 100, 250, 500, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000]
COMMIT_MARKS = [1, 100, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000]
OS_RE = re.compile(r"^tuios_[^_]+_(linux|darwin|windows|freebsd|openbsd|android)_", re.I)


def firsts(rows, tl, ppl):
    out = []
    add = lambda id, date, title, plain, url=None, **kw: out.append(
        {"id": id, "date": parse(date).strftime("%Y-%m-%dT%H:%M:%SZ"), "week": week_index(date), "title": title, "plain": plain, "url": url, **kw})
    repo = load("repo")
    add("repo-created", repo["created_at"], "The repository is created", "The tuios repository appears on GitHub.", REPO_URL)
    add("first-commit", rows[0]["date"], "First commit", f"The first commit, '{rows[0]['subject']}'.", f"{REPO_URL}/commit/{rows[0]['hash']}")
    stars = sorted(x["starred_at"] for x in load("stargazers"))
    for m in STAR_MARKS:
        if len(stars) >= m:
            add(f"stars-{m}", stars[m - 1], f"{m:,} stars" if m > 1 else "First star", f"Star number {m:,}." if m > 1 else "The first person stars tuios.", None, kind="stars")
    for m in COMMIT_MARKS:
        if len(rows) >= m:
            r = rows[m - 1]
            add(f"commit-{m}", r["date"], f"Commit {m:,}", f"Commit number {m:,}: {r['subject']}", f"{REPO_URL}/commit/{r['hash']}", kind="commits")
    tags = [t for t in tl if t["kind"] != "lib"]
    add("first-tag", tags[0]["date"], "First version tag", f"{tags[0]['tag']} is tagged.", tags[0]["url"])
    rels = [t for t in tl if t["kind"] == "release"]
    add("first-release", rels[0]["date"], "First release", f"{rels[0]['tag']} is the first release with downloads.", rels[0]["url"])
    libs = [t for t in tl if t["kind"] == "lib"]
    if libs:
        add("first-library", libs[0]["date"], "First library release", f"{libs[0]['lib']} {libs[0]['tag'].split('/')[1]} is the first tuios part released as its own Go module.", libs[0]["url"])
    seen = set()
    for r in sorted(load("releases"), key=lambda r: r["published_at"]):
        for a in r["assets"]:
            m = OS_RE.match(a["name"])
            if m and m.group(1).lower() not in seen:
                os_ = m.group(1).lower()
                seen.add(os_)
                nice = {"linux": "Linux", "darwin": "macOS", "windows": "Windows", "freebsd": "FreeBSD", "openbsd": "OpenBSD", "android": "Android (Termux)"}[os_]
                add(f"platform-{os_}", r["published_at"], f"First {nice} build", f"{r['tag_name']} ships a download for {nice}.", r["html_url"], kind="platform")
    issues = sorted([i for i in load("issues") if "pull_request" not in i], key=lambda i: i["created_at"])
    add("first-issue", issues[0]["created_at"], "First issue", f"Issue #{issues[0]['number']}: {issues[0]['title']}", issues[0]["html_url"])
    outside = [c for c in ppl["contributors"] if c["login"] != "Gaurav-Gosain"]
    if outside:
        c = outside[0]
        add("first-outside-contributor", c["first"]["date"], "First outside contributor", f"{c['login']} lands the first change from outside: {c['first']['title']}", f"{REPO_URL}/pull/{c['first']['ref']}" if c["first"]["kind"] == "pr" else c["url"])
    for m in (10, 25, 50, 100):
        if len(ppl["contributors"]) >= m:
            c = ppl["contributors"][m - 1]
            add(f"contributors-{m}", c["first"]["date"], f"{m} contributors", f"{c['login']} becomes contributor number {m}.", c["url"], kind="people")
    merged = sorted([p for p in load("pulls") if p.get("merged_at")], key=lambda p: p["merged_at"])
    for m in (100, 1000, 2000):
        if len(merged) >= m:
            p = merged[m - 1]
            add(f"prs-{m}", p["merged_at"], f"{m:,} merged pull requests", f"PR #{p['number']} is merged pull request number {m:,}: {p['title']}", p["html_url"], kind="prs")
    disc = sorted(load("discussions"), key=lambda d: d["createdAt"]) if (GH / "discussions.json").exists() else []
    if disc:
        add("first-discussion", disc[0]["createdAt"], "First discussion", f"Discussion #{disc[0]['number']}: {disc[0]['title']}", disc[0]["url"])
    # curated product firsts: anchored to a commit, a PR or a tag; dates come from the data
    byhash = {r["hash"]: r for r in rows}
    tagd = {t["tag"]: t for t in tl}
    for f in cur("firsts", []):
        if "commit" in f:
            r = byhash.get(f["commit"][:9])
            if not r:
                sys.stderr.write(f"firsts: unknown commit {f['commit']}\n")
                continue
            add(f["id"], r["date"], f["title"], f["plain"], f"{REPO_URL}/commit/{r['hash']}", kind="product", tech=f.get("tech"))
        elif "marmot_commit" in f:
            mc = next((c for c in load("marmot_tuios_commits") if c["sha"].startswith(f["marmot_commit"])), None)
            if mc:
                add(f["id"], mc["date"], f["title"], f["plain"], mc["url"], kind="product", tech=f.get("tech"), uncertain=f.get("uncertain"))
        elif "marmot_release" in f:
            mr = next((r for r in load("marmot_releases") if r["tag_name"] == f["marmot_release"]), None)
            if mr:
                add(f["id"], mr["published_at"], f["title"], f["plain"], mr["html_url"], kind="product", tech=f.get("tech"))
        elif "tag" in f:
            t = tagd[f["tag"]]
            add(f["id"], t["date"], f["title"], f["plain"], t["url"], kind="product", tech=f.get("tech"))
        elif "date" in f:
            add(f["id"], f["date"], f["title"], f["plain"], f.get("url"), kind="product", tech=f.get("tech"))
    out.sort(key=lambda x: x["date"])
    return {"note": "Milestones measured from git and the GitHub API. Star milestones count people who star the repo today, ordered by when they starred it.", "items": out}


SKIP_H = re.compile(r"^(install|installation|security|fixes|bug fixes|other fixes|upgrading|before you upgrade|breaking|restart the daemon|mixed versions|contributors|thanks|thank you|watch|upgrade notes|in case you missed|other hardening|changelog|documentation|other changes|what changes for you|a correction)", re.I)
LINK = re.compile(r"\[([^\]]+)\]\([^)]+\)")
PRNUM = re.compile(r"/pull/(\d+)|\(#(\d+)\)|\[#(\d+)\]")


def first_sentence(t):
    t = LINK.sub(r"\1", t).replace("**", "").replace("\r", "").strip()
    t = re.sub(r"\s*\(\s*(#\d+(,\s*)?)+\)", "", t)
    m = re.match(r"(.+?[.!?])(\s|$)", t)
    s = (m.group(1) if m else t).strip()
    return s[:240]


def features(rows, tl):
    pulls = {p["number"]: p for p in load("pulls")}
    rels = sorted([r for r in load("releases") if not r.get("draft")], key=lambda r: r["published_at"])
    items, seen = [], set()

    drop = set(t.lower() for t in cur("features_drop", []))

    def push(title, plain, rel, section, pr=None, commit=None, tech=None):
        if title.lower() in drop:
            return
        key = (title.lower().strip(), rel["tag_name"]) if title else None
        if key in seen:
            return
        seen.add(key)
        date = rel["published_at"]
        if pr and pr in pulls and pulls[pr].get("merged_at"):
            date = pulls[pr]["merged_at"]
            tech = tech or pulls[pr]["title"]
        it = {"title": title, "plain": plain, "release": rel["tag_name"], "date": parse(date).strftime("%Y-%m-%dT%H:%M:%SZ"),
              "week": week_index(date), "section": section}
        if pr:
            it["pr"] = pr
        if commit:
            it["commit"] = commit
        if tech:
            it["tech"] = tech
        items.append(it)

    for r in rels:
        body = (r.get("body") or "").replace("\r", "")
        h2 = h3 = h4 = ""
        ver = tuple(int(x) for x in re.findall(r"\d+", r["tag_name"])[:3])
        oldstyle = ver < (0, 8, 0)
        lines = body.splitlines()
        for li, line in enumerate(lines):
            f = FEAT.match(line)
            if f:
                h = re.search(r"([0-9a-f]{40})", line).group(1)[:9]
                subj = f.group(1)
                subj = re.sub(r"\s*\(\s*<>\)|\s*\(\s*&lt;&gt;\)", "", subj).strip()
                push(subj[0].upper() + subj[1:], "", r, "New Features", commit=h)
                continue
            m = re.match(r"^(#{1,4})\s+(.+)", line)
            if m:
                lvl, txt = len(m.group(1)), m.group(2).strip()
                if lvl <= 2:
                    h2, h3, h4 = txt, "", ""
                elif lvl == 3:
                    h3, h4 = txt, ""
                else:
                    h4 = txt
                if oldstyle and lvl >= 3 and not any(SKIP_H.match(x) for x in (txt, h2, h3 if lvl == 4 else "")) and not re.search(r"install|download|homebrew|\bnix\b|arch linux|\baur\b|known (issues|limitations)|^configuration$|environment variables|code organization|understanding|available commands|^no |splitting", txt, re.I) and not re.match(r"^(highlights|new features|features|improvements|what's new|three major features|protocol support|new commands|tuios|tuios-web)", txt, re.I) and not txt.startswith(("TUIOS", "#")):
                    para = ""
                    for nxt in lines[li + 1:li + 12]:
                        s = nxt.strip()
                        if s.startswith("#"):
                            break
                        if s.startswith(("- ", "* ")) and not para:
                            para = s[2:]
                            break
                        if not s or s.startswith(("<img", "http", "```", "|")):
                            continue
                        para = s
                        break
                    push(re.sub(r"\s*\(.*?\)\s*$", "", txt), first_sentence(para) if para else "", r, h2 or "Highlights")
                continue
            sect = h3 or h2
            if SKIP_H.match(h2) or SKIP_H.match(h3):
                continue
            b = re.match(r"^[-*]\s+\*\*(.+?)\*\*\s*(.*)$", line)
            if b:
                title = LINK.sub(r"\1", b.group(1)).strip().rstrip(".:").replace("`", "")
                rest = b.group(2).lstrip(":- ").strip()
                plain = first_sentence(rest) if rest else ""
                if plain and plain[0].islower():
                    plain = first_sentence(title + " " + rest)
                prs = [int(next(g for g in mm.groups() if g)) for mm in PRNUM.finditer(line)]
                push(title, plain, r, sect, pr=prs[0] if prs else None)
    # every feat commit on main, as indices into commits.json
    feat_idx = [i for i, r in enumerate(rows) if r["type"].startswith("feat")]
    return {"note": "items: features named in the release notes, with the first sentence of each note as plain and the pull request title as tech. date is the PR merge date when the note links a PR, else the release date. all_feat_commits lists the indices in commits.json of every feat commit on main.",
            "items": items, "all_feat_commits": feat_idx}


def posts():
    f = ROOT / ".cache" / "blog.json"
    if not f.exists():
        return []
    return [{"title": p["title"], "url": p["url"], "date": p["date"], "week": week_index(p["date"]), "summary": p["summary"]}
            for p in json.loads(f.read_text()) if p["date"]]


def main():
    DATA.mkdir(exist_ok=True)
    c, rows = commits()
    tl = timeline()
    total = 0
    total += dump("timeline", {"generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                               "epoch_week": str(EPOCH),
                               "note": "kind: release has a GitHub release, tag is an app tag with no release page, lib is a Go library tag. downloads count release asset downloads as GitHub reports them today.",
                               "items": tl})
    total += dump("weeks", {"epoch_week": str(EPOCH),
                            "note": "Weeks start Monday, UTC. commits, add and del come from git (every commit reachable from main). prs counts merged pull requests by merge date. stars counts people who star the repo today, by the date they starred it; people who later removed a star are not counted. contributors: commit authors and merged-PR authors that week, bots left out.",
                            "weeks": weeks(rows, tl, posts())})
    dump("posts", {"note": "Posts on the tuios.dev blog, from its public RSS feed. Dates are the publish dates in the feed.", "items": posts()})
    total += dump("story", story(rows, tl, None))
    ppl = people(rows)
    dump("people", ppl)
    dump("firsts", firsts(rows, tl, ppl))
    dump("features", features(rows, tl))
    sys.stderr.write(f"first-load gzip (timeline+weeks+story): {total}\n")


if __name__ == "__main__":
    main()
