"""Installs an older release, lets the app update itself from GitHub and checks the version."""
import re, subprocess, sys, time

apk, want, out = sys.argv[1:4]
PKG = 'io.github.vkardin.porih'
subprocess.run(['mkdir', '-p', out])

def adb(*a):
    return subprocess.run(['adb', *a], capture_output=True, encoding='utf-8', errors='replace').stdout

def shot(name):
    with open(f'{out}/{name}.png', 'wb') as f:
        f.write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout)

def tap(*texts, tries=8):
    for _ in range(tries):
        adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml')
        ui = adb('shell', 'cat', '/sdcard/ui.xml')
        for t in texts:
            m = re.search(r'text="%s"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"' % re.escape(t), ui, re.I)
            if m:
                x1, y1, x2, y2 = map(int, m.groups())
                adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
                print('tapped', t, flush=True)
                return True
        time.sleep(3)
    print('not found:', texts, flush=True)
    return False

version = lambda: re.search(r'versionName=(\S+)', adb('shell', 'dumpsys', 'package', PKG)).group(1)

print(adb('install', '-r', '-g', apk).strip())
adb('shell', 'appops', 'set', PKG, 'REQUEST_INSTALL_PACKAGES', 'allow')
print('before:', version(), flush=True)
adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity'); time.sleep(15)
shot('1-offer')
for n in range(3): # with no answer from GitHub the app asks again when it is opened next
    if tap('Update', 'Оновити', 'Обновить', tries=4): break
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); time.sleep(3)
    adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity'); time.sleep(12)
time.sleep(12)
shot('2-installing')
if version() != want: tap('Update', 'Install'); time.sleep(20)
shot('3-after')
print('after:', version(), flush=True)
adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity'); time.sleep(12)
shot('4-started')
print('update job:', 'UpdateJob' in adb('shell', 'dumpsys', 'jobscheduler'), flush=True)
print('crash:', PKG in adb('logcat', '-d', '-b', 'crash'), flush=True)
sys.exit(version() != want)
