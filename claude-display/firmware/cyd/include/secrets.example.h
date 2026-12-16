// Kopieren nach secrets.h (wird nicht ins Repo eingecheckt) und ausfüllen.
#pragma once
#define WIFI_SSID "DEIN-WLAN"
#define WIFI_PASSWORD "DEIN-WLAN-PASSWORT"
// Nexus › Apps › „Claude Code“ › Schlüssel › Display-Schlüssel erzeugen (kann nur lesen)
#define NEXUS_DISPLAY_KEY "nxk_..."
// Optional:
// #define SCREEN_ROTATION 3      // Bild steht auf dem Kopf? 1 ↔ 3 tauschen
// #define POLL_MS 10000
// Bildschirm geht nach 15 min ohne laufende Claude-Sitzung aus und von selbst wieder an (0 = nie):
// #define AUTO_OFF_MIN 15
// Echte Taster zusätzlich zum Touch (gegen GND): ← an GPIO 22, an/aus an GPIO 27, → an GPIO 35
// (GPIO 35 braucht einen 10-kΩ-Widerstand nach 3,3 V). Stecker: P3 (GPIO 35/22) und CN1 (GPIO 27/22).
// #define USE_BUTTONS 1
// an/aus als rastender Wippschalter statt Taster (zusätzlich zu USE_BUTTONS):
// #define POWER_SWITCH 1
// Tipps landen daneben? Kalibrierung anpassen:
// #define TOUCH_X_MIN 200
// #define TOUCH_X_MAX 3700
// #define TOUCH_Y_MIN 240
// #define TOUCH_Y_MAX 3800
