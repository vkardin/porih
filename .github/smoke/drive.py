"""Installs the debug build on the emulator, adds addresses the way a courier would and takes screenshots."""
import glob, os, re, shlex, subprocess, sys, time

apk_dir, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
PKG = 'io.github.vkardin.porih'

def adb(*a, check=False):
    r = subprocess.run(['adb', *a], capture_output=True, encoding='utf-8', errors='replace')
    if check and r.returncode: raise SystemExit(r.stderr)
    return r.stdout

def shot(name):
    with open(f'{out}/{name}.png', 'wb') as f:
        f.write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout)
    print('shot', name, flush=True)

def tap_text(text, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml')
        xml = adb('shell', 'cat', '/sdcard/ui.xml')
        for m in re.finditer(r'<node [^>]*>', xml):
            node = m.group(0)
            label = (re.search(r' text="([^"]*)"', node) or [None, ''])[1] + ' ' + (re.search(r'content-desc="([^"]*)"', node) or [None, ''])[1]
            if text in label and 'bounds=' in node:
                x1, y1, x2, y2 = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups())
                adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
                return True
        time.sleep(1)
    print('not found:', text, flush=True)
    return False

def has_text(text):
    adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml')
    return text in adb('shell', 'cat', '/sdcard/ui.xml')

def share(text):
    adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity', '-a', 'android.intent.action.SEND', '-t', 'text/plain',
        '--es', 'android.intent.extra.TEXT', shlex.quote(text))

adb('root'); time.sleep(3)
adb('shell', 'setprop', 'persist.sys.locale', 'uk-UA')
adb('shell', 'setprop', 'ctl.restart', 'zygote'); time.sleep(25)
adb('wait-for-device')
apk = glob.glob(f'{apk_dir}/*.apk')[0]
adb('install', '-r', '-g', apk, check=True)
adb('emu', 'geo', 'fix', '33.3800', '47.9125')
adb('logcat', '-c')
adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity'); time.sleep(12)
shot('1-empty')

# A list pasted from a delivery chat: two addresses with door details.
share("Замовлення 1: проспект Миру 50, під'їзд 3, кв 41, код 4417, 0671234567\nЗамовлення 2: проспект Металургів 28, під'їзд 2, поверх 5")
time.sleep(14)
shot('2-shared-list')
# One more, shared on its own, as from Maps or a chat.
share('вул. Героїв АТО 81а')
time.sleep(10)
shot('3-three-stops')

tap_text('Поїхали'); time.sleep(10)
shot('4-navigating')
adb('emu', 'geo', 'fix', '33.39040', '47.90965'); time.sleep(4)
adb('emu', 'geo', 'fix', '33.39038', '47.90963'); time.sleep(20)
print('arrived:', has_text('Ви на місці'), flush=True)
shot('5-arrived')
tap_text('Доставлено'); time.sleep(8)
shot('6-next-stop')
adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); time.sleep(3)
shot('7-after-back')

# Search with the keyboard open, a stop's details, and the light theme on the move.
tap_text('Додати'); time.sleep(3)
adb('shell', 'input', 'text', 'Soborna'); time.sleep(4)
shot('8-search')
adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); time.sleep(2)
tap_text('Назад'); time.sleep(2)
tap_text('Деталі'); time.sleep(3)
shot('9-details')
adb('shell', 'cmd', 'uimode', 'night', 'yes'); time.sleep(12)
shot('10-dark')

with open(f'{out}/logcat.txt', 'w', encoding='utf-8') as f:
    f.write(adb('logcat', '-d', '-t', '3000'))
crash = adb('logcat', '-d', '-b', 'crash')
if crash.strip():
    print(crash)
    raise SystemExit('the app crashed')
