"""Installs the debug build on the emulator, adds addresses the way a courier would and takes screenshots."""
import base64, glob, os, re, shlex, subprocess, sys, time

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

def page(code):
    pid = adb('shell', 'pidof', PKG).split()
    if not pid: return print('page: the app is not running', flush=True)
    adb('forward', 'tcp:9333', f'localabstract:webview_devtools_remote_{pid[0]}')
    r = subprocess.run(['node', '.github/smoke/eval.mjs', '9333', code], capture_output=True, encoding='utf-8', errors='replace')
    print('page:', (r.stdout + r.stderr).strip()[:900], flush=True)

STATE = '''(() => { const c = document.querySelector('.maplibregl-canvas'), g = c && (c.getContext('webgl2') || c.getContext('webgl')), r = c && c.getBoundingClientRect(), v = window.porih.view && window.porih.view();
  return { canvas: c && [c.width, c.height, r.width, r.height], lost: g && g.isContextLost(), win: [innerWidth, innerHeight], hidden: document.hidden, map: v, toast: document.querySelector('.toast').textContent }; })()'''

PIXELS = '''new Promise((ok) => { const m = window.porih.map; m.once('render', () => { const g = m.painter.context.gl, b = new Uint8Array(4 * 400), c = new Set(); g.readPixels(g.drawingBufferWidth >> 2, g.drawingBufferHeight >> 1, 400, 1, g.RGBA, g.UNSIGNED_BYTE, b); for (let i = 0; i < 1600; i += 4) c.add(b.slice(i, i + 4).join()); ok({ colours: c.size, first: [...c].slice(0, 4), gpu: g.getParameter(g.VERSION) }); }); m.triggerRepaint(); })'''

def map_seen():
    """Whether the screen really shows a map: the emulator sometimes leaves the canvas out of the picture."""
    raw = subprocess.run(['adb', 'exec-out', 'screencap'], capture_output=True).stdout
    w, h = int.from_bytes(raw[:4], 'little'), int.from_bytes(raw[4:8], 'little')
    row = raw[16 + (h // 4) * w * 4:][:w * 4]
    return len({row[i:i + 4] for i in range(0, len(row), 4)}) > 6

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
adb('logcat', '-G', '16M'); adb('logcat', '-c')
adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity'); time.sleep(12)
for n in range(4):
    if map_seen(): break
    print('the map is not on the screen, start', n, flush=True)
    page(PIXELS)
    time.sleep(15) # the app has to notice and make the map anew by itself
shot('1-empty'); print('map on the screen:', map_seen(), flush=True)

# A list pasted from a delivery chat: two addresses with door details.
share("Замовлення 1: проспект Миру 50, під'їзд 3, кв 41, код 4417, 0671234567\nЗамовлення 2: проспект Металургів 28, під'їзд 2, поверх 5")
time.sleep(14)
shot('2-shared-list')
# One more, shared on its own, as from Maps or a chat.
share('вул. Героїв АТО 81а')
time.sleep(10)
shot('3-three-stops')

def size():
    w, h = re.search(r'(\d+)x(\d+)', adb('shell', 'wm', 'size')).groups()
    return int(w), int(h)
W, H = size()

# A building: hold a finger on the map where the courier stands.
adb('emu', 'geo', 'fix', '33.39010', '47.90940'); time.sleep(4)
tap_text('Де я'); time.sleep(5)
adb('shell', 'input', 'swipe', str(W // 2), str(H // 5), str(W // 2), str(H // 5), '900'); time.sleep(7)
shot('4-building')
print('building card:', has_text('Додати під'), flush=True)
tap_text('Закрити'); time.sleep(3)

# A block whose entrances nobody mapped: worked out ones, then a walk along it.
page("window.porih.receiveShare('Європейський бульвар 9, кв 41')"); time.sleep(8)
page("window.porih.map.jumpTo({ center: [33.4423, 47.9376], zoom: 17.8 })"); time.sleep(6)
shot('4-guessed')
page("document.querySelector('.next, .card, article') && document.querySelector('.chip-guess') ? document.querySelector('.chip-guess').textContent : 'no guess'")

# The trip, also behind another app.
adb('emu', 'geo', 'fix', '33.3860', '47.9110'); time.sleep(3)
tap_text('Поїхали'); time.sleep(10)
shot('5-navigating')
adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); time.sleep(3)
for lon, lat in (('33.3872', '47.9106'), ('33.3885', '47.9101'), ('33.3898', '47.9098')):
    adb('emu', 'geo', 'fix', lon, lat); time.sleep(4)
adb('shell', 'cmd', 'statusbar', 'expand-notifications'); time.sleep(3)
shot('6-notification')
adb('shell', 'cmd', 'statusbar', 'collapse'); time.sleep(1)
adb('emu', 'geo', 'fix', '33.39040', '47.90965'); time.sleep(4)
adb('emu', 'geo', 'fix', '33.39038', '47.90963'); time.sleep(10)
note = adb('shell', 'dumpsys', 'notification', '--noredact')
print('arrived in the background:', 'Ви на місці' in note, flush=True)
adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity'); time.sleep(5)
shot('7-arrived')
tap_text('Повідомлення'); time.sleep(3)
shot('8-messages')
tap_text('Назад'); time.sleep(2)
tap_text('Доставлено'); time.sleep(8)
shot('9-next-stop')
tap_text('Зупинити'); time.sleep(5)
tap_text('Вигляд карти'); time.sleep(3)
shot('10-looks')
tap_text('Об\'ємні будинки'); time.sleep(10)
shot('11-3d')
tap_text('Вигляд карти'); time.sleep(3)
tap_text('Об\'ємні будинки'); time.sleep(4)
for i, name in enumerate(('М\'ятна', 'Контрастна', 'Тепла', 'Чорна', 'Докладна')):
    tap_text('Вигляд карти'); time.sleep(3)
    tap_text(name); time.sleep(8)
    shot(f'12-{i}')
tap_text('Ще'); time.sleep(2)
tap_text('Зміна й гроші'); time.sleep(3)
shot('13-shift')
tap_text('Готово'); time.sleep(2)
tap_text('Додати'); time.sleep(3)
shot('13-add')
tap_text('Назад'); time.sleep(4)
shot('13-back')

tap_text('Ще'); time.sleep(2)
tap_text('Налаштування'); time.sleep(3)
shot('14-settings')
tap_text('Перевірити оновлення'); time.sleep(3)
shot('14-update')
tap_text('Назад'); time.sleep(2)

# A screenshot of an order, shared into the app.
# (`am` cannot lend a picture the way a gallery does, so the page gets it directly.)
picture = 'data:image/jpeg;base64,' + base64.b64encode(open('.github/smoke/order.jpg', 'rb').read()).decode()
page(f'window.porih.image({picture!r})')
time.sleep(25)
shot('16-from-screenshot'); page("document.querySelector('.panel textarea') && document.querySelector('.panel textarea').value")
tap_text('Назад'); time.sleep(2)

# The town on the phone, then no connection at all.
adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity'); time.sleep(3)
tap_text('Вигляд карти'); time.sleep(3)
page("[...document.querySelectorAll('.panel button')].find((b) => b.textContent.includes('Додати доріжку')).click()"); time.sleep(4)
tap_text('Точка'); time.sleep(1)
adb('shell', 'input', 'swipe', str(W // 2), str(H // 3), str(W // 3), str(H // 4), '500'); time.sleep(3)
tap_text('Точка'); time.sleep(2)
shot('16-path'); tap_text('Готово'); time.sleep(3)
tap_text('Вигляд карти'); time.sleep(3)
tap_text('Зберегти:'); time.sleep(5)
shot('17-saving'); time.sleep(100)
shot('18-saved')
adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable'); time.sleep(3)
adb('shell', 'am', 'force-stop', PKG); time.sleep(2)
adb('shell', 'cmd', 'uimode', 'night', 'yes'); time.sleep(2)
adb('emu', 'geo', 'fix', '33.3860', '47.9110')
adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity'); time.sleep(14)
shot('19-offline')
tap_text('Поїхали'); time.sleep(10)
shot('20-offline-trip')
adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable')

with open(f'{out}/logcat.txt', 'w', encoding='utf-8') as f:
    f.write(adb('logcat', '-d', 'chromium:V', 'cr_*:W', 'AndroidRuntime:E', 'ActivityManager:I', 'ActivityTaskManager:I', 'lowmemorykiller:I', 'DEBUG:V', 'Porih:V', '*:S'))
log = open(f'{out}/logcat.txt', encoding='utf-8').read()
for l in sorted({x[33:260] for x in log.splitlines() if 'Uncaught' in x or 'AndroidRuntime' in x or ('chromium' in x and 'CONSOLE' in x)})[:25]:
    print('log:', l, flush=True)
crash = adb('logcat', '-d', '-b', 'crash')
if crash.strip():
    print(crash)
    raise SystemExit('the app crashed')
