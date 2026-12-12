#!/usr/bin/env python3
"""Fetch public GitHub data for tuios and marmot into .cache/gh/.

Rerunnable. Each endpoint is cached as one JSON file. Pass --refresh to
refetch everything, or --only NAME to refetch one item.
"""
import json, os, subprocess, sys, time, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache" / "gh"
CACHE.mkdir(parents=True, exist_ok=True)
REPO = "Gaurav-Gosain/tuios"
MARMOT = "Gaurav-Gosain/marmot"


def gh_paginate(path, accept=None):
    out = []
    page = 1
    while True:
        sep = "&" if "?" in path else "?"
        args = ["gh", "api", "-H", "X-GitHub-Api-Version: 2022-11-28"]
        if accept:
            args += ["-H", f"Accept: {accept}"]
        args.append(f"{path}{sep}per_page=100&page={page}")
        for attempt in range(5):
            p = subprocess.run(args, capture_output=True, text=True)
            if p.returncode == 0:
                break
            sys.stderr.write(f"retry {path} p{page}: {p.stderr[:200]}\n")
            time.sleep(10 * (attempt + 1))
        else:
            raise SystemExit(f"failed: {path}")
        data = json.loads(p.stdout)
        if isinstance(data, dict):
            # endpoints that wrap lists
            for k in ("workflow_runs", "items"):
                if k in data:
                    data = data[k]
                    break
        if not data:
            break
        out.extend(data)
        sys.stderr.write(f"{path} page {page}: {len(out)}\n")
        if len(data) < 100:
            break
        page += 1
    return out


def gh_graphql_discussions():
    q = """query($cursor:String){repository(owner:"Gaurav-Gosain",name:"tuios"){discussions(first:100,after:$cursor){pageInfo{hasNextPage endCursor} nodes{number title createdAt url author{login} category{name} comments{totalCount} upvoteCount answerChosenAt}}}}"""
    out, cursor = [], None
    while True:
        args = ["gh", "api", "graphql", "-f", f"query={q}"]
        if cursor:
            args += ["-f", f"cursor={cursor}"]
        p = subprocess.run(args, capture_output=True, text=True, check=True)
        d = json.loads(p.stdout)["data"]["repository"]["discussions"]
        out.extend(d["nodes"])
        if not d["pageInfo"]["hasNextPage"]:
            break
        cursor = d["pageInfo"]["endCursor"]
    return out


def gh_search_commits(q):
    out, page = [], 1
    while True:
        p = subprocess.run(["gh", "api", "-X", "GET", "search/commits", "-f", f"q={q}", "-f", "per_page=100", "-f", f"page={page}",
                            "--jq", "[.items[] | {sha, date: .commit.committer.date, message: (.commit.message | split(\"\\n\")[0]), url: .html_url}]"],
                           capture_output=True, text=True, check=True)
        items = json.loads(p.stdout)
        out.extend(items)
        if len(items) < 100:
            break
        page += 1
        time.sleep(3)
    return sorted(out, key=lambda c: c["date"])


def pr_details():
    """additions, deletions and changed files for merged PRs from outside authors."""
    f = CACHE / "pr_details.json"
    have = json.loads(f.read_text()) if f.exists() else {}
    pulls = json.loads((CACHE / "pulls.json").read_text())
    for p in pulls:
        lg = p["user"]["login"]
        if not p.get("merged_at") or lg == "Gaurav-Gosain" or lg.endswith("[bot]"):
            continue
        k = str(p["number"])
        if k in have:
            continue
        r = subprocess.run(["gh", "api", f"repos/{REPO}/pulls/{k}", "--jq", "{additions,deletions,changed_files,commits}"], capture_output=True, text=True)
        if r.returncode == 0:
            have[k] = json.loads(r.stdout)
    return have


JOBS = {
    "releases": lambda: gh_paginate(f"repos/{REPO}/releases"),
    "tags": lambda: gh_paginate(f"repos/{REPO}/tags"),
    "pulls": lambda: gh_paginate(f"repos/{REPO}/pulls?state=all&sort=created&direction=asc"),
    "issues": lambda: gh_paginate(f"repos/{REPO}/issues?state=all&sort=created&direction=asc"),
    "commits": lambda: gh_paginate(f"repos/{REPO}/commits?sha=main"),
    "contributors": lambda: gh_paginate(f"repos/{REPO}/contributors"),
    "stargazers": lambda: gh_paginate(f"repos/{REPO}/stargazers", accept="application/vnd.github.star+json"),
    "discussions": gh_graphql_discussions,
    "pr_details": pr_details,
    "marmot_tuios_commits": lambda: gh_search_commits(f"repo:{MARMOT} tuios"),
    "repo": lambda: json.loads(subprocess.run(["gh", "api", f"repos/{REPO}"], capture_output=True, text=True, check=True).stdout),
    "marmot_repo": lambda: json.loads(subprocess.run(["gh", "api", f"repos/{MARMOT}"], capture_output=True, text=True, check=True).stdout),
    "marmot_releases": lambda: gh_paginate(f"repos/{MARMOT}/releases"),
    "marmot_tags": lambda: gh_paginate(f"repos/{MARMOT}/tags"),
    "marmot_stargazers": lambda: gh_paginate(f"repos/{MARMOT}/stargazers", accept="application/vnd.github.star+json"),
}


def main():
    refresh = "--refresh" in sys.argv
    only = None
    if "--only" in sys.argv:
        only = sys.argv[sys.argv.index("--only") + 1].split(",")
    for name, fn in JOBS.items():
        if only and name not in only:
            continue
        f = CACHE / f"{name}.json"
        if f.exists() and not refresh and not only:
            continue
        data = fn()
        f.write_text(json.dumps(data))
        sys.stderr.write(f"wrote {f.name}: {len(data)}\n")
    (CACHE / "fetched_at.txt").write_text(time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))


if __name__ == "__main__":
    main()
