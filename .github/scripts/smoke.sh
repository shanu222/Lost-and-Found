#!/usr/bin/env bash
# Installs app.apk on the running emulator, opens it, and collects logcat.
set -u
PKG=com.sustainablesolution360.foundback
mkdir -p smoke-out
adb wait-for-device
adb install -r -g app.apk > smoke-out/install.txt 2>&1 || true
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity" > smoke-out/start.txt 2>&1 || true
sleep 40
( adb shell pidof "$PKG" | grep -q . && echo "RUNNING after 40s" || echo "NOT RUNNING after 40s" ) > smoke-out/pid.txt
adb exec-out screencap -p > smoke-out/screen1.png || true
# Open a second time (cold start after a crash shows a different error, if any)
adb shell am force-stop "$PKG"
adb shell am start -W -n "$PKG/.MainActivity" >> smoke-out/start.txt 2>&1 || true
sleep 25
( adb shell pidof "$PKG" | grep -q . && echo "RUNNING after reopen" || echo "NOT RUNNING after reopen" ) >> smoke-out/pid.txt
adb exec-out screencap -p > smoke-out/screen2.png || true
# Tap "Continue with Google" on the sign-in screen (signed out on a fresh install).
adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; adb pull /sdcard/ui.xml smoke-out/ui.xml > /dev/null 2>&1
B=$(python3 - <<'PY'
import re
x=open('smoke-out/ui.xml',encoding='utf-8',errors='ignore').read()
m=re.search(r'(?:text|content-desc)="[^"]*Continue with Google[^"]*"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',x)
print(f"{(int(m[1])+int(m[3]))//2} {(int(m[2])+int(m[4]))//2}" if m else "")
PY
)
if [ -n "$B" ]; then echo "google button at $B" >> smoke-out/pid.txt; adb shell input tap $B; sleep 12; adb exec-out screencap -p > smoke-out/screen-google.png || true
else echo "google button NOT FOUND" >> smoke-out/pid.txt; fi
adb logcat -d -v time > smoke-out/logcat.txt
grep -n -A45 "FATAL EXCEPTION\|AndroidRuntime: \|Process: $PKG" smoke-out/logcat.txt > smoke-out/crash.txt || true
grep -n "chromium\|Capacitor\|Console" smoke-out/logcat.txt | tail -200 > smoke-out/web.txt || true
cat smoke-out/pid.txt
exit 0
