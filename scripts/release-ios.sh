#!/bin/sh
# One command for a TestFlight build: checks, a new version, a commit, then the build and its submission.
#
#   npm run release:ios            # 1.0.1 → 1.0.2
#   npm run release:ios -- minor   # 1.0.2 → 1.1.0
#
# The version (what TestFlight and the store show) is raised here and committed, so every build says
# which code it is. The build number needs nothing: EAS raises it on every production build.
set -e
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Commit or set aside your changes first: the build is made from what is committed." >&2
  exit 1
fi

npm run typecheck
npx expo lint
npm test -- --silent
# The long simulations guard invariants npm test leaves out (the day's budget cap, the memory-model gate, focus and
# motives, the needed-minutes fixed point, long goal runs): a release runs them too (audit 2026-12-02).
npm run test:long -- --silent

node scripts/bump-version.mjs "${1:-patch}"
VERSION=$(node -p "require('./app.json').expo.version")
git add app.json package.json package-lock.json
git commit -q -m "Version $VERSION"
git tag -a "v$VERSION" -m "Version $VERSION"

npx eas-cli@latest build --profile production --platform ios --non-interactive --auto-submit --no-wait
echo "Version $VERSION is building. Push with: git push --follow-tags"
