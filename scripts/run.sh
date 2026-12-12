#!/bin/sh
# Rebuild the whole dataset. Pass --refresh to refetch the GitHub cache.
set -e
cd "$(dirname "$0")/.."
python3 scripts/fetch_github.py "$@"
python3 scripts/fetch_blog.py
python3 scripts/binary_sizes.py
python3 scripts/git_commits.py
python3 scripts/growth.py
python3 scripts/build.py
python3 scripts/check.py
