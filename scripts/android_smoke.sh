#!/usr/bin/env bash
# Install the APK on the running emulator and use it, reading the screen as text.
set -uo pipefail
app=io.github.ohavs.hebrewpdf

screen() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb shell cat /sdcard/ui.xml | tr '>' '>\n' | sed 's/></>\n</g' > android-ui.xml
}
fail() {
  echo "FAILED: $1"
  adb exec-out screencap -p > android-fail.png
  adb logcat -d > android-log.txt
  grep -E "FATAL|AndroidRuntime|RustStdoutStderr|panicked|pdfium|chromium" android-log.txt | tail -40
  grep -oE '(text|content-desc)="[^"]+"' android-ui.xml | sort -u | head -40
  exit 1
}
# Wait until something on screen matches $1.
see() {
  for _ in $(seq "${2:-20}"); do
    screen
    grep -qE "$1" android-ui.xml && return 0
    sleep 2
  done
  fail "never saw: $1"
}
tap() {
  see "text=\"$1\""
  read -r l t r b < <(grep -E "text=\"$1\"" android-ui.xml | grep -oE 'bounds="[^"]*"' | head -1 | grep -oE '[0-9]+' | tr '\n' ' ')
  adb shell input tap $(((l + r) / 2)) $(((t + b) / 2))
}

adb install "$1" || exit 1
adb logcat -c
adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 >/dev/null
see 'text="מסמך חדש"' 40
adb exec-out screencap -p > android-1.png
echo "started"

tap "מסמך חדש"
see '"עמוד 1"' # the page image's description, present only once it has loaded
adb exec-out screencap -p > android-2.png
echo "page rendered"

tap "בדיקת מהירות"
see 'גלילה: ' 40
adb exec-out screencap -p > android-3.png
grep -E 'גלילה: ' android-ui.xml | grep -oE 'text="[^"]*"' | sed 's/&#10;/\n/g'
adb shell pidof "$app" >/dev/null || fail "the app is not running"
echo "OK"
