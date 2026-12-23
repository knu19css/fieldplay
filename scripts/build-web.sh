#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
work=$(mktemp -d "${TMPDIR:-/tmp}/fieldplay-web.XXXXXXXX")
mkdir "$work/FieldPlay-Web"
cp docs/*.{js,html,css,png,webmanifest,svg} "$work/FieldPlay-Web/"
ditto -c -k --norsrc --keepParent "$work/FieldPlay-Web" "$work/FieldPlay-Web.zip"
mv "$work/FieldPlay-Web.zip" dist/
echo "Built dist/FieldPlay-Web.zip"
