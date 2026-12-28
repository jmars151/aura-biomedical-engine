#!/usr/bin/env bash
# Usage: tools/set-version.sh   (after editing tools/version.env). Rewrites every place the version lives.
. "$(dirname "$0")/lib.sh"
. "$REPO/tools/version-points.sh"
sedi() { if sed --version >/dev/null 2>&1; then sed -i "$@"; else sed -i '' "$@"; fi; }
vp_set
"$REPO/tools/check-version.sh"
echo "Other files that still mention the old version (fix by hand if they are user-visible or pinned by a test):"
grep -rIl --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist --exclude-dir=release-out --exclude-dir=build --exclude=package-lock.json --exclude='*.md' -F "$OLD_NAME" . 2>/dev/null | head -20 || true
echo "Now run the tests (tools/prepare.sh does), then commit."
