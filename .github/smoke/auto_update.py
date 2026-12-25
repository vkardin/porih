"""The app of this commit, built with an old version number, must bring itself to the newest release.

Until the app is allowed to install apps, and on Android 11 and earlier: a notification that leads to the offer.
Allowed, on Android 12 and later: without a question, wherever the app came from.
"""
import re, subprocess, sys, time

apk, PKG, ACTIVITY, want, out = sys.argv[1:6]
subprocess.run(["mkdir", "-p", out])

def adb(*a): return subprocess.run(["adb", *a], capture_output=True, encoding="utf-8", errors="replace").stdout
def shot(name): open(f"{out}/{name}.png", "wb").write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)
def version(): return (re.search(r"versionName=(\S+)", adb("shell", "dumpsys", "package", PKG)) or [0, "?"])[1]
def job():
    m = re.search(r"JOB #u0a?\w*/(\d+):[^\n]*" + re.escape(PKG) + r"/\S*UpdateJob", adb("shell", "dumpsys", "jobscheduler"))
    return m and m[1]
def notice(): return re.search(r"NotificationRecord[^\n]*pkg=" + re.escape(PKG) + r"[^\n]*channel=updates?\b", adb("shell", "dumpsys", "notification")) is not None
def crashed(): return PKG in adb("logcat", "-d", "-b", "crash")

api = int(adb("shell", "getprop", "ro.build.version.sdk"))
print("Android API", api, adb("install", apk).strip(), flush=True)
if api >= 33: adb("shell", "pm", "grant", PKG, "android.permission.POST_NOTIFICATIONS")
print("before:", version(), "want:", want, flush=True)
adb("shell", "am", "start", "-W", "-n", ACTIVITY); time.sleep(15)
shot(f"{api}-1-old")
adb("shell", "input", "keyevent", "KEYCODE_HOME"); time.sleep(8)
n = job(); print("job:", n, flush=True)
def run():
    for turn in range(3):
        print(adb("shell", "cmd", "jobscheduler", "run", "-f", PKG, n or "7001").strip(), flush=True)
        for _ in range(20):
            time.sleep(3)
            if version() == want or notice(): break
        if version() == want or notice(): break
    time.sleep(5)
    print("after:", version(), "notification:", notice(), flush=True)

run()
ok = notice() and version() != want
adb("shell", "cmd", "statusbar", "expand-notifications"); time.sleep(3); shot(f"{api}-2-shade")
if api >= 31:
    adb("shell", "cmd", "statusbar", "collapse")
    adb("shell", "appops", "set", PKG, "REQUEST_INSTALL_PACKAGES", "allow"); print("allowed to install", flush=True)
    for _ in range(3):
        adb("shell", "cmd", "jobscheduler", "run", "-f", PKG, n or "7001")
        for _ in range(20):
            time.sleep(3)
            if version() == want: break
        if version() == want: break
    print("after:", version(), flush=True)
    ok = ok and version() == want
    time.sleep(5); adb("shell", "am", "start", "-W", "-n", ACTIVITY); time.sleep(12)
else:
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    ui = adb("shell", "cat", "/sdcard/ui.xml")
    hits = [m for m in re.finditer(r'text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', ui) if want in m[1]]
    if hits:
        x1, y1, x2, y2 = map(int, hits[0].groups()[1:])
        adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2)); time.sleep(10)
    else: print("the notification is not in the shade", flush=True)
shot(f"{api}-3-app")
n = job(); print("job afterwards:", n, "crash:", crashed(), flush=True)
if crashed(): print(adb("logcat", "-d", "-b", "crash")[-5000:], flush=True)
if not ok: print(adb("logcat", "-d", "-t", "400", "PackageInstaller:V", "PackageInstallerSession:V", "ActivityTaskManager:I", "AndroidRuntime:E", "*:S")[-6000:])
sys.exit(not ok or not n or crashed())
