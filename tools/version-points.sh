# Where AURA's version lives. Sourced by check-version.sh / set-version.sh.
vp_check() {
  chk android/app/build.gradle "versionCode ${VERSION_CODE}\$" "versionCode ${VERSION_CODE}"
  chk android/app/build.gradle "versionName \"${VERSION_NAME}\"" "versionName ${VERSION_NAME}"
  chk windows/build-windows.ps1 "\\\$Version = \"${MSIX_VERSION}\"" "default MSIX version ${MSIX_VERSION}"
}
vp_set() {
  OLD_NAME=$(sed -n 's/.*versionName "\([0-9.]*\)".*/\1/p' android/app/build.gradle | head -1)
  OLD_CODE=$(sed -n 's/^ *versionCode \([0-9]*\)$/\1/p' android/app/build.gradle | head -1)
  echo "old: $OLD_NAME vc$OLD_CODE  ->  new: $VERSION_NAME vc$VERSION_CODE (MSIX $MSIX_VERSION)"
  sedi "s/^\( *\)versionCode $OLD_CODE\$/\1versionCode $VERSION_CODE/; s/versionName \"$OLD_NAME\"/versionName \"$VERSION_NAME\"/" android/app/build.gradle
  sedi "s/\[string\]\$Version = \"[0-9.]*\"/[string]\$Version = \"$MSIX_VERSION\"/" windows/build-windows.ps1
}
