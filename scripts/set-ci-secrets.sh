#!/usr/bin/env bash
# Copies the Play upload key from the gitignored .secrets/release.env into the
# repo's GitHub Actions secrets, where .github/workflows/android.yml reads it.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a
source .secrets/release.env
set +a
repo="Tim-Khusus-IT-Ka-BNPB/centurisk97-respon"
base64 -i "$ANDROID_KEYSTORE_PATH" | gh secret set ANDROID_UPLOAD_KEYSTORE -R "$repo"
printf '%s' "$ANDROID_UPLOAD_PASSWORD" | gh secret set ANDROID_UPLOAD_PASSWORD -R "$repo"
gh secret set GOOGLE_SERVICES_JSON -R "$repo" < .secrets/google-services.json
gh secret list -R "$repo"
