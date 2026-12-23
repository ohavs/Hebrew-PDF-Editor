#!/usr/bin/env bash
# Install the APK on the running emulator and use it as a person would, reading
# the screen as text. Usage: android_smoke.sh <folder with the APK and latest.json>
set -uo pipefail
app=io.github.ohavs.hebrewpdf
out=$1

# A dump fails while the screen is moving, so the previous one is removed first:
# reading it again would pass a check on a screen that is already gone.
screen() {
  adb shell "rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml 2>/dev/null" | sed 's/></>\n</g' > android-ui.xml
}
shot() { adb exec-out screencap -p > "android-$1.png"; }
fail() {
  echo "FAILED: $1"
  shot fail
  why_it_ended
  adb logcat -d -b main,system,crash,events > android-log.txt
  grep -E "FATAL|Fatal signal|E AndroidRuntime|F DEBUG|ANR in|panicked|chromium *:|Tauri|(am|wm)_[a-z_]+: .*$app|(Killing|died).*$app|$app.*(Killing|died)" android-log.txt |
    grep -v nativeloader | tail -80
  grep -oE '(text|content-desc)="[^"]+"' android-ui.xml | sort -u | head -60
  exit 1
}
# Android's own record of why each process of the app ended.
why_it_ended() {
  echo "running now: $(adb shell pidof "$app")"
  adb shell dumpsys activity exit-info "$app" | grep -E "timestamp=|reason=|description=" | head -40
  echo "built again: $(built_again)"
}
# When Android builds the screen again the page starts over, out of the document.
# The number at the end says what changed (ActivityInfo.CONFIG_*).
built_again() { adb logcat -d -b events | grep -E "wm_relaunch[a-z_]*: .*$app"; }
# Wait until something on screen matches $1.
see() {
  for _ in $(seq "${2:-20}"); do
    screen
    grep -qE "$1" android-ui.xml && return 0
    sleep 2
  done
  fail "never saw: $1"
}
# Tap the last thing carrying this text: a dialog comes after what it covers.
tap() {
  see "(text|content-desc)=\"$1\""
  read -r l t r b < <(grep -E "(text|content-desc)=\"$1\"" android-ui.xml | grep -oE 'bounds="[^"]*"' | tail -1 | grep -oE '[0-9]+' | tr '\n' ' ')
  adb shell input tap $(((l + r) / 2)) $(((t + b) / 2))
  sleep 1
}
updated() { adb shell dumpsys package "$app" | grep -m1 lastUpdateTime; }

python3 -m http.server 8123 --bind 127.0.0.1 --directory "$out" >/dev/null 2>&1 &
trap 'kill %1' EXIT
adb reverse tcp:8123 tcp:8123
adb shell setprop debug.hebrewpdf.updates http://127.0.0.1:8123/latest.json
# The emulator's own launcher sometimes hangs, and says so on top of our app.
# A crash of ours still fails the test: its screen disappears.
adb shell settings put global hide_error_dialogs 1
adb install "$out/hebrew-pdf-android.apk" || exit 1
adb shell dumpsys package com.google.android.webview | grep -m1 versionName
adb logcat -c

adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 >/dev/null
see 'מה פותחים היום' 40
see 'עדכון לגרסה 99.0.0'
shot 1-home
echo "home page, and it knows about an update"

tap 'אחרונים'
tap 'מסמך חדש'
see 'מספר עמודים'
adb shell input swipe 500 1600 500 500 # the button may be below the fold
sleep 1
tap '[^"]*צור מסמך[^"]*'
see '1 מתוך 1'
shot 2-editor
tap 'הורד'
see 'שם הקובץ להורדה'
tap 'הורד'
sleep 4
saved=$(adb shell content query --uri content://media/external/downloads --projection _id:_size:_display_name)
echo "$saved"
id=$(grep -oE '_id=[0-9]+' <<<"$saved" | head -1 | cut -d= -f2)
[ -n "$id" ] || fail "nothing was saved to Downloads"
echo "saved to Downloads"

# Another text size and display size, with a document that is still open
adb shell settings put system font_scale 1.3
adb shell wm density $(($(adb shell wm density | grep -oE '[0-9]+' | tail -1) - 40))
sleep 5
see '1 מתוך 1'
shot 2a-larger
adb shell settings put system font_scale 1.0
adb shell wm density reset
sleep 3
see '1 מתוך 1'
[ -z "$(built_again)" ] || fail "the screen was built again"
echo "another text size leaves the document open"

tap 'עוד'
see 'שתף'
shot 2b-more
adb shell input keyevent BACK
sleep 2
see '1 מתוך 1'
grep -q '"שתף"' android-ui.xml && fail "the back button did not close the sheet"
echo "back closes a sheet and stays in the document"

tap 'עוד'
tap 'שתף'
see 'שם הקובץ להורדה'
tap 'הורד'
see 'package="(com.android.intentresolver|android)"'
shot 3-share
adb shell input keyevent BACK
echo "share screen"

tap 'עוד'
tap 'הדפס'
see 'דף נייר אחד'
sleep 2
shot 3b-printing
tap 'המשך לבחירת מדפסת'
see 'package="com.android.printspooler"' 30
sleep 4
shot 4-print
adb shell input keyevent BACK
tap 'חזור'
see '1 מתוך 1'
echo "print screen"

# Several cold starts, each still there a moment later: one launch once vanished
for n in $(seq 8); do
  adb shell am force-stop "$app"
  adb shell am start -a android.intent.action.VIEW -t application/pdf \
    -d "content://media/external/downloads/$id" -n "$app/.MainActivity"
  see '1 מתוך 1' 40
  sleep 3
  see '1 מתוך 1' 5
  echo "cold start $n"
done
why_it_ended
shot 5-opened
echo "opened a file from outside"

adb shell am force-stop "$app"
adb shell am start -a android.intent.action.SEND -t application/pdf \
  --eu android.intent.extra.STREAM "content://media/external/downloads/$id" -n "$app/.MainActivity"
see 'מה עושים עם הקובץ' 40
sleep 1
shot 5a-shared
tap 'קריאה'
see '1 מתוך 1'
echo "a shared file asks what to do with it"

tap 'עוד'
tap 'דף הבית'
tap 'הגדרות'
see 'פתיחת קובצי PDF כאן'
sleep 2
shot 5b-settings
echo "opens PDF files by default: $(grep -oE 'זו אפליקציית ברירת המחדל|פותחים קובץ, בוחרים[^"]*' android-ui.xml | head -1)"
tap 'בית'

# The camera, with the permission asked for as it is on a phone. The emulator shows a pattern, not a page.
tap 'סריקה'
see 'While using the app'
tap 'While using the app'
see 'צילום אוטומטי'
sleep 4
shot 5c-camera
tap 'צילום'
see 'סיום, (דף אחד|[0-9]+ דפים)' 40
tap 'סיום, (דף אחד|[0-9]+ דפים)'
see 'יצירת PDF' 60
sleep 6
shot 5d-scanned
grep -q 'לא ניתן לעבד' android-ui.xml && fail "the photograph could not be made into a page"
echo "the camera takes a page"
tap 'בית'

adb shell appops set "$app" REQUEST_INSTALL_PACKAGES allow
before=$(updated)
tap 'עדכון לגרסה 99.0.0'
shot 6-update
tap 'עדכן עכשיו'
see 'package="com.(google.)?android.packageinstaller"' 40
shot 7-install
tap '(Update|UPDATE)'
for _ in $(seq 30); do
  sleep 2
  [ "$(updated)" != "$before" ] && break
done
[ "$(updated)" != "$before" ] || fail "the update was not installed"
echo "updated itself"
echo "OK"
