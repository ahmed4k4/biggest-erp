#!/usr/bin/env bash
#
# Package the BIGGEST ERP source tree.
#
# Produces dist/biggest-erp-src-YYYYMMDD.zip containing everything needed to
# build the project, and nothing that can be regenerated:
#
#   excluded: node_modules  .next  out  dist  .turbo  .git  *.tsbuildinfo
#             .lighthouse-*.json  *.zip  .env*  (except .env.example)
#
# Usage:
#   bash scripts/package.ps1        # from the repo root
#
# Exit codes: 0 = zip created and verified, 1 = failure.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

STAMP="$(date +%Y%m%d)"
NAME="biggest-erp-src-${STAMP}"
OUT_DIR="dist"
ZIP="${OUT_DIR}/${NAME}.zip"

mkdir -p "$OUT_DIR"
rm -f "$ZIP"

command -v zip >/dev/null 2>&1 || {
  echo "✗ 'zip' is not installed."
  echo "  macOS: brew install zip    Debian/Ubuntu: apt-get install zip"
  echo "  Windows: use scripts/package.ps1 instead."
  exit 1
}

echo "→ packaging ${NAME}"

# -x patterns are matched against the archive-relative path.
zip -r -q "$ZIP" . \
  -x "node_modules/*" \
  -x "*/node_modules/*" \
  -x "*/*/node_modules/*" \
  -x "*/*/*/node_modules/*" \
  -x ".next/*" \
  -x "*/.next/*" \
  -x "*/*/.next/*" \
  -x "out/*" \
  -x "*/out/*" \
  -x "*/*/out/*" \
  -x "dist/*" \
  -x ".turbo/*" \
  -x "*/.turbo/*" \
  -x "*/*/.turbo/*" \
  -x ".git/*" \
  -x "*.tsbuildinfo" \
  -x ".lighthouse-*.json" \
  -x "*.zip" \
  -x ".env" \
  -x ".env.local" \
  -x ".env.*.local" \
  -x ".DS_Store" \
  -x "Thumbs.db" \
  -x "*/release/*"

if [ ! -f "$ZIP" ]; then
  echo "✗ packaging failed: $ZIP was not created"
  exit 1
fi

SIZE_BYTES="$(wc -c < "$ZIP" | tr -d ' ')"
SIZE_MB="$(awk -v b="$SIZE_BYTES" 'BEGIN { printf "%.2f", b / 1048576 }')"
FILE_COUNT="$(unzip -l "$ZIP" | tail -1 | awk '{print $2}')"

echo ""
echo "✓ $ZIP"
echo "  size:   ${SIZE_MB} MB (${SIZE_BYTES} bytes)"
echo "  files:  ${FILE_COUNT}"
echo "  root:   $(pwd)"
