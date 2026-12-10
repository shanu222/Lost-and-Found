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
adb logcat -d -v time > smoke-out/logcat.txt
grep -n -A45 "FATAL EXCEPTION\|AndroidRuntime: \|Process: $PKG" smoke-out/logcat.txt > smoke-out/crash.txt || true
grep -n "chromium\|Capacitor\|Console" smoke-out/logcat.txt | tail -200 > smoke-out/web.txt || true
cat smoke-out/pid.txt
exit 0
