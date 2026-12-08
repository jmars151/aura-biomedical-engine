# Shared helpers for the release scripts. Source me; never run directly.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"
# shellcheck disable=SC1091
. "$REPO/tools/app.env"        # APP_NAME, APP_SLUG, PLATFORMS, TEST_CMD, ...
. "$REPO/tools/version.env"    # VERSION_NAME, VERSION_CODE, [IOS_BUILD], [MSIX_VERSION]
MSIX_VERSION="${MSIX_VERSION:-${VERSION_NAME}.0}"
IOS_BUILD="${IOS_BUILD:-0}"
COMMIT="$(git rev-parse --short=7 HEAD)"
RELEASE_ID="${VERSION_NAME}-vc${VERSION_CODE}$([ "$IOS_BUILD" != 0 ] && echo "-b$IOS_BUILD" || true)-${COMMIT}"
OUT="${RELEASE_OUT:-$REPO/release-out/$RELEASE_ID}"   # never reused, never deleted by these scripts
log() { printf '\n== %s  [%s]\n' "$*" "$(date '+%H:%M:%S')"; }
sha256() { if command -v sha256sum >/dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }
platform_enabled() { case " $PLATFORMS " in *" $1 "*) return 0;; esac; return 1; }
# Optional asset pack (audio clips not in git): any checkout that has the files works as the source.
PLAYPACK_SRC="${PLAYPACK_SRC:-}"
if [ -z "$PLAYPACK_SRC" ]; then
  for c in ${PLAYPACK_CANDIDATES:-}; do c="${c/#\~/$HOME}"; [ -d "$c" ] && PLAYPACK_SRC="$c" && break; done
fi
