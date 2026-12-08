#!/usr/bin/env bash
# One release, every store this app ships on, one commit. Builds what this machine can; STOPS before any store upload.
#   tools/release-all.sh [android] [ios] [windows]   (default: every platform in PLATFORMS this machine can build)
# Env: SKIP_TESTS=1, ALLOW_DIRTY=1, PLAYPACK_SRC, REF_CERT, RELEASE_OUT.  See RELEASE.md.
. "$(dirname "$0")/lib.sh"
want=("$@"); [ ${#want[@]} = 0 ] && want=($PLATFORMS)
has() { for w in "${want[@]}"; do [ "$w" = "$1" ] && return 0; done; return 1; }
for w in "${want[@]}"; do platform_enabled "$w" || { echo "$APP_NAME does not ship on '$w' (PLATFORMS=$PLATFORMS)"; exit 1; }; done
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) WIN=1;; *) WIN=0;; esac
[ -e "$OUT/SUMMARY.txt" ] && { echo "$OUT already has a summary; refusing to overwrite a finished release folder. Set RELEASE_OUT or remove it yourself."; exit 1; }
echo "release $APP_NAME $RELEASE_ID  (version $VERSION_NAME, vc$VERSION_CODE$([ "$IOS_BUILD" != 0 ] && echo ", iOS build $IOS_BUILD" || true))"
R_android=""; R_ios=""; R_windows=""
if has android || has ios; then "$REPO/tools/prepare.sh"; fi
if has android; then if tools/release-android.sh; then R_android=ok; else R_android="FAILED/SKIPPED (exit $?)"; fi; fi
if has ios; then
  if [ "$(uname)" = Darwin ]; then if tools/release-ios.sh; then R_ios=ok; else R_ios="FAILED (exit $?)"; fi
  else R_ios="not on this machine: run tools/release-all.sh ios on the Mac Studio"; fi
fi
if has windows; then
  if [ $WIN = 1 ]; then
    if powershell -NoProfile -ExecutionPolicy Bypass -File tools/release-windows.ps1; then R_windows=ok; else R_windows="FAILED"; fi
  else R_windows="not on this machine: run tools/release-all.sh windows on the MSI (or powershell -File tools\\release-windows.ps1)"; fi
fi
mkdir -p "$OUT"
{ echo "release $APP_NAME $RELEASE_ID  built $(date '+%Y-%m-%d %H:%M %Z') on $(hostname)"; for k in android ios windows; do has $k && eval "echo \"\$k: \$R_$k\""; done
  echo; echo "files (sha256):"; ( cd "$OUT" && find . \( -name '*.aab' -o -name '*.ipa' -o -name '*.msix' -o -name 'mapping*.txt' \) -type f | sort | while read -r f; do sha256 "$f"; done )
  echo; echo "NOTHING WAS UPLOADED. Store uploads are manual after John's OK (see RELEASE.md)."; } | tee "$OUT/SUMMARY.txt"
