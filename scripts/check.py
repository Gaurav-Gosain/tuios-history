#!/usr/bin/env python3
"""Check the curated text against the data. Run after build.py.

Every commit, PR and tag that the story, firsts and timeline name must exist,
and the numbers written into the story text must still match the data.
Exit 1 on any mismatch.
"""
import datetime as dt, json, os, pathlib, re, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
GH = ROOT / ".cache" / "gh"
SRC = os.environ.get("TUIOS_SRC", str(pathlib.Path.home() / "dev" / "tuios"))
bad = []


def J(p):
    return json.loads(p.read_text())


commits = J(DATA / "commits.json")
hashes = set(commits["data"]["hash"])
pulls = {p["number"]: p for p in J(GH / "pulls.json")}
issues = {i["number"]: i for i in J(GH / "issues.json")}
tags = {t["tag"] for t in J(DATA / "timeline.json")["items"]}
weeks = {w["week"]: w for w in J(DATA / "weeks.json")["weeks"]}
stars = sorted(s["starred_at"] for s in J(GH / "stargazers.json"))
story = J(DATA / "story.json")

for ch in story["chapters"]:
    for r in ch["refs"]:
        u = r["url"]
        if "/commit/" in u and u.rsplit("/", 1)[1][:9] not in hashes:
            bad.append(f"{ch['id']}: unknown commit {u}")
        if "/pull/" in u and int(u.rsplit("/", 1)[1]) not in pulls:
            bad.append(f"{ch['id']}: unknown PR {u}")
        if "/issues/" in u and int(u.rsplit("/", 1)[1]) not in issues:
            bad.append(f"{ch['id']}: unknown issue {u}")
        if "/releases/tag/" in u and u.rsplit("/", 1)[1] not in tags:
            bad.append(f"{ch['id']}: unknown tag {u}")


def expect(name, got, want):
    if got != want:
        bad.append(f"{name}: data says {got}, text says {want}")


def git(*a):
    return subprocess.run(["git", "-C", SRC, *a], capture_output=True, text=True, check=True).stdout.strip()


# numbers written into the story text
expect("stars in week of 2025-10-20", weeks["2025-10-20"]["stars"], 475)
expect("stars in week of 2025-11-03", weeks["2025-11-03"]["stars"], 426)
expect("record star week 2026-09-28", weeks["2026-09-28"]["stars"], 765)
expect("record star week is the max", max(w["stars"] for w in weeks.values()), 765)
expect("commits in week of 2026-11-02", weeks["2026-11-02"]["commits"], 1071)
expect("busiest week is the max", max(w["commits"] for w in weeks.values()), 1071)
expect("PRs in week of 2026-11-02", weeks["2026-11-02"]["prs"], 208)
expect("launch releases", len([t for t in tags if re.fullmatch(r"v0\.0\.(\d+)", t) and 6 <= int(t.split(".")[2]) <= 26]), 21)
expect("commits v0.7.0..v0.8.0", int(git("rev-list", "--count", "v0.7.0..v0.8.0")), 2782)
expect("commits v0.8.5..v0.9.0", int(git("rev-list", "--count", "v0.8.5..v0.9.0")), 497)
expect("commits v0.12.1..v0.13.1", int(git("rev-list", "--count", "v0.12.1..v0.13.1")), 1038)
gap_from, gap_to = "2026-04-18T16:47:42Z", "2026-07-03T20:40:34Z"
expect("stars during the gap", sum(1 for s in stars if gap_from <= s < gap_to), 114)
ds = [dt.datetime.fromisoformat(d).astimezone(dt.timezone.utc) for d in commits["data"]["date"]]
gaps = max((ds[i] - ds[i - 1]).days for i in range(1, len(ds)))
expect("longest gap in days", gaps, 76)
repo = J(GH / "repo.json")
first_star = dt.datetime.fromisoformat(stars[0].replace("Z", "+00:00"))
created = dt.datetime.fromisoformat(repo["created_at"].replace("Z", "+00:00"))
expect("minutes to first star", round((first_star - created).total_seconds() / 60), 82)
deleted = sum(commits["data"]["del"][i] for i, s in enumerate(commits["data"]["subject"]) if s.startswith("delete comments outside doc comments on exported API"))
expect("comment cleanup thousands of lines", round(deleted / 1000), 180)
expect("comment cleanup commits", sum(1 for s in commits["data"]["subject"] if s.startswith("delete comments outside doc comments on exported API")), 20)
expect("marmot commits naming tuios", len(J(GH / "marmot_tuios_commits.json")), 124)
merged = [p for p in pulls.values() if p.get("merged_at")]
by_month = {}
for p in merged:
    by_month[p["merged_at"][:7]] = by_month.get(p["merged_at"][:7], 0) + 1
expect("PRs merged in 2026-10", by_month.get("2026-10"), 865)
expect("October is the busiest PR month", max(by_month, key=by_month.get), "2026-10")
vt = commits["data"]["hash"].index("74ca2b8ac")
expect("vt move lines added", commits["data"]["add"][vt], 56908)
expect("stars before 2025-10-19", sum(1 for s in stars if s < "2025-10-19"), 112)

if bad:
    print("\n".join(bad))
    sys.exit(1)
print("check: all references and numbers match the data")
