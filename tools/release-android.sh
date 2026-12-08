#!/usr/bin/env bash
# Google Play AAB: cap sync android -> gradle bundleRelease (unsigned) -> sign with the upload key (jarsigner, key read in-process only)
# -> check the certificate against REF_CERT (an already-live signed AAB/APK or the upload .pem) -> copy AAB + mapping to $OUT.
# Needs JDK 21 (JAVA_HOME) + Android SDK (ANDROID_HOME). Signing needs the key files listed in tools/signing-paths.txt on THIS machine,
# otherwise the UNSIGNED AAB is the output and tools/sign-aab.py is run on the key machine.
. "$(dirname "$0")/lib.sh"
for c in "${JAVA_HOME:-}" "$HOME/rpa-app-work/sas-vc72-sign/jdk-21.0.13.1+2/Contents/Home" /home/box/jdk-21; do
  [ -x "$c/bin/java" ] && export JAVA_HOME="$c" && break; done
for c in "${ANDROID_HOME:-}" "$HOME/Library/Android/sdk" /home/box/android-sdk; do
  [ -d "$c/platforms" ] && export ANDROID_HOME="$c" ANDROID_SDK_ROOT="$c" && break; done
[ -x "${JAVA_HOME:-}/bin/java" ] && [ -d "${ANDROID_HOME:-}/platforms" ] || { echo "ANDROID: need JDK 21 + Android SDK on this machine"; exit 2; }
export PATH="$JAVA_HOME/bin:$PATH"
[ -n "${ANDROID_PRE:-}" ] && bash -c "$ANDROID_PRE"      # optional per-app step from app.env (e.g. a licensing file)
[ -f dist/.release-commit ] || { echo "run tools/prepare.sh first"; exit 1; }
mkdir -p "$OUT/android"
log "cap sync android"
rm -rf android/app/src/main/assets/public
npx cap sync android > "$OUT/android/cap-sync.log" 2>&1
log "gradle bundleRelease (unsigned)"
( cd android && sh ./gradlew --no-daemon :app:bundleRelease ${ANDROID_UNSIGNED_ARGS:-} ) > "$OUT/android/gradle.log" 2>&1 || { tail -40 "$OUT/android/gradle.log"; exit 1; }
AAB=android/app/build/outputs/bundle/release/app-release.aab
UNSIGNED="$OUT/android/${APP_SLUG}-${VERSION_NAME}-vc${VERSION_CODE}-${COMMIT}-UNSIGNED.aab"
cp "$AAB" "$UNSIGNED"
[ -f android/app/build/outputs/mapping/release/mapping.txt ] && cp android/app/build/outputs/mapping/release/mapping.txt "$OUT/android/mapping-vc${VERSION_CODE}.txt"
SIGNED="$OUT/android/${APP_SLUG}-${VERSION_NAME}-vc${VERSION_CODE}-${COMMIT}-SIGNED.aab"
if python3 tools/sign-aab.py "$UNSIGNED" "$SIGNED" ${REF_CERT:+"$REF_CERT"}; then
  echo "android: SIGNED AAB ready: $SIGNED"
else
  rc=$?
  [ $rc = 3 ] && echo "android: no signing key on this machine; UNSIGNED AAB only. On the key machine: python tools/sign-aab.py <unsigned> <signed> <ref-cert>" || exit $rc
fi
