# AURA Biomedical release pipeline (one commit -> Play AAB + Microsoft Store MSIX)

Branch `release-pipeline`. AURA ships on **Google Play** and the **Microsoft Store**; no iOS project exists, so only `android` and `windows` are wired.
**Nothing here uploads to any store.** Uploads stay manual until John OKs each release.

## 1. Set the version (one place)
Edit `tools/version.env` (`VERSION_NAME`, `VERSION_CODE`, `MSIX_VERSION` = `a.b.c.0`), then `tools/set-version.sh` (rewrites package.json, `android/app/build.gradle`
and the `$Version` default in `windows/build-windows.ps1`), commit. `tools/check-version.sh` runs first in every build and refuses to build on a mismatch.
Play `versionCode` must go up on every upload; the Store MSIX version must go up too.

## 2. Build (clean working tree, so every file maps to one commit)
| Machine | Command | Output |
|---|---|---|
| Box / any JDK 21 + Android SDK machine | `tools/release-all.sh android` | UNSIGNED AAB + mapping, tests |
| MSI (has the upload key) | `python tools\sign-aab.py <unsigned.aab> <signed.aab> <upload_certificate.pem>` | SIGNED AAB |
| MSI (Windows SDK 10.0.26100 + .NET SDK) | `powershell -File tools\release-windows.ps1` | unsigned MSIX (Partner Center signs it) |

Android order: version check -> clean-tree check -> `npm ci` (skipped if lockfile unchanged) -> `vite build` once -> `npm test` (vitest, 81 tests) -> `cap sync android` ->
`gradlew bundleRelease -PunsignedRelease`. `android/app/build.gradle` skips the release signingConfig when `unsignedRelease` is set, so the Gradle output is always unsigned and
the committed keystore settings are untouched. Output: `release-out/<ver>-vc<code>-<commit>/{android,windows}/` (gitignored, never overwritten or deleted by the scripts).

## 3. Signing (MSI)
Key `C:\Users\jmars\aura-keys\aura-upload-2026.jks`, settings in `aura-upload-2026.properties` (see `tools/signing-paths.txt`). `sign-aab.py` reads the passwords in-process,
passes them to jarsigner via environment variables, and never prints them. Always pass the upload cert `.pem` so signing fails unless the certificate matches Play's upload key.
The MSIX is built unsigned on purpose; Partner Center signs it on submission.

## 4. Still manual (after John says OK to that release)
1. Play Console -> AURA -> upload the SIGNED AAB (+ `mapping-vc<code>.txt`), release notes, review.
2. Partner Center -> AURA Biomedical -> new submission -> upload the MSIX.
3. Any sign-in, 2FA or password prompt: John does that step.

## 5. Dry run record (Dec 8 2026, nothing uploaded)
Commit `bfb04e1` (tooling-only change on top of aa40e06):
- Box: `release-all.sh android` -> vitest 81/81 passed, `bundleRelease` -> `aura-biomedical-1.2.2-vc9-bfb04e1-UNSIGNED.aab`, sha256 `12b542ad2f1cd5202000e09d01c7bc5118f9303541736ef38c171283666e504a`.
- MSI: `sign-aab.py` -> jarsigner verified, cert SHA-256 `F8:D7:2A:F1:...:B2:40:62:7F` = `upload_certificate.pem` (CERT_MATCH True). Signed AAB sha256 `a96cc011bf92b6dc129913acece5e670753daaadfc3d072254e419913ab1d828`.
- MSI: `release-windows.ps1` -> `AURABiomedical_1.2.4.0_x64.msix`, unsigned, sha256 `339d76d7f9acce491547efadc7da21468fd7eb60c8860b35a2398fc2068c6f52`.
