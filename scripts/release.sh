#!/usr/bin/env bash
# Makes a release from main: checks the tree and runs the checks. A new version is committed and pushed to main, which
# starts the release workflow (it tags and publishes); a version already in VERSION gets its tag pushed instead. Usage: scripts/release.sh 0.9.2
set -Eeuo pipefail
cd "$(dirname "$0")/.."

V="${1:-}"; V="${V#v}"
[[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Give the version as x.y.z, for example 0.9.2." >&2; exit 1; }
[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || { echo "Release from main." >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "The tree has changes. Commit or stash them first." >&2; exit 1; }
git fetch -q origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || { echo "main is not origin/main. Pull or push first." >&2; exit 1; }
git rev-parse -q --verify "refs/tags/v$V" >/dev/null && { echo "The tag v$V already exists here." >&2; exit 1; }
git ls-remote --tags origin "v$V" | grep -q . && { echo "The tag v$V already exists on origin." >&2; exit 1; }

npm ci --silent
npm run lint
npm test
npm audit --omit=dev --audit-level=high

if [ "$(cat VERSION)" != "$V" ]; then
  node scripts/bump-version.mjs "$V"
  git add -A
  git commit -q -m "Release $V"
  git push -q origin main
  # A push to main that changes VERSION starts the release workflow, which tags the version itself: no tag from here,
  # or the release would run twice.
  echo "Version $V committed and pushed to main: the release workflow tags and publishes it."
  exit 0
fi

git tag -a "v$V" -m "v$V"
git push -q origin "refs/tags/v$V"
echo "Tag v$V pushed. The release workflow now builds and publishes it."
