#!/bin/bash
# round.sh <folder of pdf files> <folder to work in>: pdf, Word, LibreOffice's pdf of it, and how far the words went
set -e; H=$(cd "$(dirname "$0")" && pwd); mkdir -p "$2"; rm -f "$2"/*.docx "$2"/*.pdf
node --no-warnings --import "$H/../read/ts.mjs" "$H/toWord.ts" "$1" "$2"
ls "$2"/*.docx | split -n r/3 - "$2/part."
for p in "$2"/part.*; do (timeout 150 xargs -r -a "$p" soffice -env:UserInstallation=file://$p.profile --headless --convert-to pdf --outdir "$2" > /dev/null 2>&1) & done; wait; rm -rf "$2"/part.*
${PYTHON:-python3} "$H/compare.py" "$1" "$2"
