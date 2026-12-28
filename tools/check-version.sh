#!/usr/bin/env bash
# Fails if any file disagrees with tools/version.env. Read-only.
. "$(dirname "$0")/lib.sh"
. "$REPO/tools/version-points.sh"
bad=0
chk() { if ! grep -Eq "$2" "$1"; then echo "MISMATCH: $1 (expected $3)"; bad=1; fi; }
vp_check
extra=""; platform_enabled ios && extra="$extra, iOS build $IOS_BUILD"; platform_enabled windows && extra="$extra, MSIX $MSIX_VERSION"
[ $bad = 0 ] && echo "version check OK: ${APP_NAME} ${VERSION_NAME} (vc${VERSION_CODE}$extra)"
exit $bad
