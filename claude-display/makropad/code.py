# Claude-Makropad für Raspberry Pi Pico / Pico W / Pico 2 (CircuitPython)
# 4 Tasten (KY-004) als USB-Tastatur für Claude Code. Tastendrücke gehen ins aktive Fenster.
#
# Verdrahtung (je Taster-Modul KY-004):  + → 3V3(OUT) Pin 36   − → GND Pin 38   S → GPIO unten
#   Taste 1 Freigeben  S → GP2 (Pin 4)
#   Taste 2 Stopp      S → GP3 (Pin 5)
#   Taste 3 Modus      S → GP4 (Pin 6)
#   Taste 4 Kompakt    S → GP5 (Pin 7)
import time
import board
import digitalio
import usb_hid
from adafruit_hid.keyboard import Keyboard
from adafruit_hid.keycode import Keycode

kbd = Keyboard(usb_hid.devices)

led = digitalio.DigitalInOut(board.LED)
led.direction = digitalio.Direction.OUTPUT


def press(*keys):
    kbd.press(*keys)
    kbd.release_all()


def text(t):
    # Nur Zeichen, die auf deutscher und US-Tastatur gleich liegen, oder per Keycode senden.
    for ch in t:
        if ch == "/":
            press(Keycode.SHIFT, Keycode.SEVEN)  # „/“ auf deutscher Tastatur = Umschalt+7
        elif ch.isalpha():
            press(getattr(Keycode, ch.upper()))
    press(Keycode.ENTER)


# Belegung: (GPIO, Name, Aktion)
TASTEN = [
    (board.GP2, "Freigeben", lambda: press(Keycode.ENTER)),            # bestätigt die markierte Option („Yes“)
    (board.GP3, "Stopp", lambda: press(Keycode.ESCAPE)),               # unterbricht Claude
    (board.GP4, "Modus", lambda: press(Keycode.SHIFT, Keycode.TAB)),   # wechselt Modus (z. B. Auto-Accept, Plan)
    (board.GP5, "Kompakt", lambda: text("/compact")),                  # tippt /compact + Enter
]

pins = []
for gp, name, action in TASTEN:
    p = digitalio.DigitalInOut(gp)
    p.direction = digitalio.Direction.INPUT
    p.pull = digitalio.Pull.UP  # KY-004 hat eigenen Pull-up, doppelt schadet nicht
    pins.append([p, action, True, 0.0])

while True:
    now = time.monotonic()
    for t in pins:
        p, action, last, since = t
        val = p.value
        if val != last and now - since > 0.03:  # 30 ms entprellen
            t[2], t[3] = val, now
            if not val:  # gedrückt = LOW
                led.value = True
                action()
                time.sleep(0.05)
                led.value = False
    time.sleep(0.005)
