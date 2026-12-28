#!/usr/bin/env bash
# Shared prep, once per machine per commit: deps, optional asset pack, ONE web build (dist/), then the app's own tests.
# Env: SKIP_TESTS=1 skips the tests; PLAYPACK_SRC=<dir>; ALLOW_DIRTY=1.
. "$(dirname "$0")/lib.sh"
"$REPO/tools/check-version.sh"
if [ "${ALLOW_DIRTY:-0}" != 1 ] && [ -n "$(git status --porcelain)" ]; then
  echo "Working tree is not clean; commit first so the build is tied to one commit (ALLOW_DIRTY=1 to override)."; git status --short | head; exit 1
fi
mkdir -p "$OUT"
log "npm ci (skipped when node_modules already matches package-lock.json)"
stamp=node_modules/.release-lock-sha
lock=$(sha256 package-lock.json | cut -d' ' -f1)
if [ ! -f "$stamp" ] || [ "$(cat "$stamp")" != "$lock" ]; then npm ci --no-audit --no-fund; echo "$lock" > "$stamp"; fi
if [ -d android/playpack ] && [ -n "${PLAYPACK_CANDIDATES:-}${PLAYPACK_SRC}" ]; then
  log "play-pack audio (not in git)"
  if [ -z "$(find public/audio/play-pack -name '*.opus' -print -quit 2>/dev/null)" ]; then
    [ -n "$PLAYPACK_SRC" ] && [ -d "$PLAYPACK_SRC" ] || { echo "No play-pack audio. Set PLAYPACK_SRC to a folder with the play-pack .opus files."; exit 1; }
    mkdir -p public/audio/play-pack; rsync -a "$PLAYPACK_SRC"/ public/audio/play-pack/
  fi
  if [ -z "$(find android/playpack/src/main/assets -name '*.opus' -print -quit 2>/dev/null)" ]; then
    mkdir -p android/playpack/src/main/assets/public/audio/play-pack
    # the asset pack carries only the clips; manifest.json stays in the base module (as in the shipped AABs)
    rsync -a --exclude manifest.json public/audio/play-pack/ android/playpack/src/main/assets/public/audio/play-pack/
  fi
fi
log "web build (once): ${BUILD_CMD:-npm run build} -> dist/"
rm -rf dist
${BUILD_CMD:-npm run build} > "$OUT/web-build.log" 2>&1 || { tail -30 "$OUT/web-build.log"; exit 1; }
echo "$COMMIT" > dist/.release-commit
if [ "${SKIP_TESTS:-0}" = 1 ] || [ -z "${TEST_CMD:-}" ]; then log "tests SKIPPED"; echo "skipped" > "$OUT/tests.txt"
else
  log "tests: $TEST_CMD"
  bash -c "$TEST_CMD" > "$OUT/tests.log" 2>&1 && rc=0 || rc=$?
  { grep -E "^(# |ℹ )(tests|pass|fail)|Tests +[0-9]|Test Files" "$OUT/tests.log" || true; } | tee "$OUT/tests.txt"
  [ $rc = 0 ] || { echo "Tests failed; see $OUT/tests.log"; exit 1; }
fi
