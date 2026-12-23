#!/usr/bin/env bash
# Generate the Android project, which is not kept in git, and add our parts.
set -euo pipefail
cd "$(dirname "$0")/../app"
npx tauri android init --ci --skip-targets-install
npx tauri icon src-tauri/icons/icon.json
main=src-tauri/gen/android/app/src/main
cp src-tauri/android/*.kt "$main/java/io/github/ohavs/hebrewpdf/"
python3 - "$main/AndroidManifest.xml" <<'P'
import sys
path = sys.argv[1]
text = open(path, encoding='utf-8').read()
internet = '<uses-permission android:name="android.permission.INTERNET" />'
assert internet in text, 'the manifest template changed'
# What the page takes in its stride. Anything missing here makes Android build the screen
# again, and the page is loaded from the start, out of the document that was open: another
# text size or display size, or a new wallpaper, which gives new system colours.
changes = 'android:configChanges="'
assert text.count(changes) == 1, 'the manifest template changed'
start = text.index(changes) + len(changes)
end = text.index('"', start)
mine = 'density|fontScale|fontWeightAdjustment|layoutDirection|colorMode|grammaticalGender|navigation|touchscreen|mcc|mnc|assetsPaths'
text = text[:start] + '|'.join(dict.fromkeys((text[start:end] + '|' + mine).split('|'))) + text[end:]
open(path, 'w', encoding='utf-8').write(text.replace(internet, internet + '''
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />
    <queries>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:mimeType="application/pdf" />
        </intent>
    </queries>'''))
P
