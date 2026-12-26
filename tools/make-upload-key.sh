#!/usr/bin/env bash
# Makes the Google Play upload key for Tidebreaker and prints the four GitHub secrets the Android
# workflow needs. Run it once on your own computer (Linux, macOS, SteamOS or Git Bash on Windows);
# it needs `keytool`, which comes with any JDK or with Android Studio (jbr/bin/keytool).
#
#   bash tools/make-upload-key.sh
#
# Keep tidebreaker-upload.jks and the password somewhere safe (a password manager), never in the repo.
# With Play App Signing, Google holds the real app signing key; if this upload key is ever lost,
# you can ask Google to reset it from Play Console > Test and release > App integrity.
set -euo pipefail
OUT="${1:-tidebreaker-upload.jks}"
ALIAS=upload
command -v keytool >/dev/null || { echo "keytool not found: install a JDK (e.g. Temurin 21) or use Android Studio's jbr/bin/keytool" >&2; exit 1; }
[ -e "$OUT" ] && { echo "$OUT already exists; not overwriting it" >&2; exit 1; }
read -rsp "Choose a keystore password (6+ characters): " PASS; echo
read -rsp "Type it again: " PASS2; echo
[ "$PASS" = "$PASS2" ] || { echo "Passwords differ" >&2; exit 1; }
[ ${#PASS} -ge 6 ] || { echo "Too short" >&2; exit 1; }
# PKCS12 keystores use one password for the store and the key
keytool -genkeypair -v -keystore "$OUT" -storetype PKCS12 -alias "$ALIAS" -keyalg RSA -keysize 4096 \
  -validity 10000 -storepass "$PASS" -keypass "$PASS" -dname "CN=Vyvyx, O=Vyvyx" >/dev/null
B64="${OUT}.base64.txt"
base64 < "$OUT" | tr -d '\n' > "$B64"
cat <<MSG

Made $OUT. Add these as repository secrets on GitHub
(github.com/kire256/tidebreaker > Settings > Secrets and variables > Actions > New repository secret):

  TIDEBREAKER_KEYSTORE_BASE64   the whole contents of $B64
  TIDEBREAKER_KEYSTORE_PASSWORD the password you just typed
  TIDEBREAKER_KEY_ALIAS         $ALIAS
  TIDEBREAKER_KEY_PASSWORD      the same password

Then delete $B64 (the .jks itself is what you back up).
MSG
