#!/usr/bin/env bash
# Generate the Android project, which is not kept in git, and add our parts.
set -euo pipefail
cd "$(dirname "$0")/../app"
npx tauri android init --ci --skip-targets-install
npx tauri icon src-tauri/icons/icon.png
main=src-tauri/gen/android/app/src/main
cp src-tauri/android/*.kt "$main/java/io/github/ohavs/hebrewpdf/"
python3 - "$main/AndroidManifest.xml" <<'P'
import sys
path = sys.argv[1]
text = open(path, encoding='utf-8').read()
internet = '<uses-permission android:name="android.permission.INTERNET" />'
assert internet in text, 'the manifest template changed'
# Android 10 shows an app other apps' files only on this condition; later versions ignore it
assert text.count('<application') == 1, 'the manifest template changed'
text = text.replace('<application', '<application android:requestLegacyExternalStorage="true"')
open(path, 'w', encoding='utf-8').write(text.replace(internet, internet + '''
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />
    <queries>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:mimeType="application/pdf" />
        </intent>
    </queries>'''))
P
