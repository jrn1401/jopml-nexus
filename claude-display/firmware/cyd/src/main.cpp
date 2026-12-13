// JOPML Nexus – Claude-Status-Display für das „Cheap Yellow Display“ (ESP32-2432S028R, 2,8", 320 × 240).
//
// Liest alle 10 s GET nx-apps/status mit einem Display-Schlüssel (nur lesen) und zeichnet das Layout der Skizze:
//   links oben Status · links unten Kontingent (Ring „genutzt“ + Aufschlüsselung) · Mitte Hinweise ·
//   rechts laufende Prozesse · unten breiter Fortschrittsbalken in Prozent.
// Die RGB-LED auf der Rückseite zeigt den Zustand: blau = arbeitet, gelb blinkend = wartet auf dich,
// grün = fertig, aus = bereit/offline, rot = keine Verbindung.
//
// Einstellungen: secrets.h (WLAN + Display-Schlüssel), siehe secrets.example.h.
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <TFT_eSPI.h>
#include <time.h>
#include "secrets.h"

#ifndef NEXUS_STATUS_URL
#define NEXUS_STATUS_URL "https://qeomooxbfpwvcprvmows.supabase.co/functions/v1/nx-apps/status?logs=6"
#endif
#ifndef POLL_MS
#define POLL_MS 10000
#endif
#ifndef SCREEN_ROTATION
#define SCREEN_ROTATION 1   // 1 oder 3 = quer (USB-Buchse links bzw. rechts)
#endif
#ifndef TZ_INFO
#define TZ_INFO "CET-1CEST,M3.5.0,M10.5.0/3"   // Deutschland
#endif
// RGB-LED der CYD (aktiv LOW)
#define LED_R 4
#define LED_G 16
#define LED_B 17

TFT_eSPI tft;

// Farben (RGB565), angelehnt an das dunkle Nexus-Design mit Bernstein-Akzent
static const uint16_t C_BG = 0x0861, C_CARD = 0x10C3, C_LINE = 0x2124, C_TEXT = 0xEF5C, C_MUTED = 0x9CD2,
                      C_FAINT = 0x6B4C, C_ACC = 0xE52B, C_OK = 0x6E11, C_WARN = 0xE52B, C_BAD = 0xE32B,
                      C_WORK = 0x7D5F, C_TRACK = 0x2125;

// ---------------- Daten ----------------
struct Proc { String name, status, task, line; int progress = -1; };
struct Note { String time, level, text; };
struct Status {
  bool ok = false; String error;
  String state, project, model, task, tool, waiting, todoCurrent;
  int progress = -1, todoDone = -1, todoTotal = -1, q5 = -1, q7 = -1, ctx = -1;
  long q5ResetMin = -1, q7ResetMin = -1;
  float cost = 0; int working = 0, total = 0;
  Proc procs[5]; int nProcs = 0;
  Note notes[5]; int nNotes = 0;
} cur;
String lastHash;

// Die eingebauten Schriften kennen nur ASCII → Umlaute umschreiben, Sonderzeichen kürzen
String ascii(const String& in) {
  String o; o.reserve(in.length());
  for (size_t i = 0; i < in.length(); i++) {
    uint8_t c = in[i];
    if (c < 0x80) { o += (char)c; continue; }
    if (c == 0xC3 && i + 1 < in.length()) {
      uint8_t d = in[++i];
      switch (d) {
        case 0xA4: o += "ae"; break; case 0xB6: o += "oe"; break; case 0xBC: o += "ue"; break;
        case 0x84: o += "Ae"; break; case 0x96: o += "Oe"; break; case 0x9C: o += "Ue"; break;
        case 0x9F: o += "ss"; break; default: o += '?';
      }
      continue;
    }
    if (c == 0xE2 && i + 2 < in.length()) {  // … – · „ “ ⏳
      uint8_t a = in[i + 1], b = in[i + 2]; i += 2;
      if (a == 0x80 && b == 0xA6) o += "..."; else if (a == 0x80 && (b == 0x93 || b == 0x94)) o += '-';
      else if (a == 0x80 && (b == 0x9C || b == 0x9E)) o += '"'; else o += ' ';
      continue;
    }
    if (c == 0xC2 && i + 1 < in.length()) { i++; o += (uint8_t)in[i] == 0xB7 ? '-' : ' '; continue; }
    // andere Mehrbyte-Zeichen überspringen
    if ((c & 0xE0) == 0xC0) i += 1; else if ((c & 0xF0) == 0xE0) i += 2; else if ((c & 0xF8) == 0xF0) i += 3;
  }
  return o;
}
String S(JsonVariantConst v) { return v.is<const char*>() ? ascii(String(v.as<const char*>())) : String(); }
int I(JsonVariantConst v) { return v.is<float>() || v.is<int>() ? (int)lroundf(v.as<float>()) : -1; }

time_t parseIso(const char* s) {
  if (!s) return 0;
  struct tm t = {};
  if (sscanf(s, "%d-%d-%dT%d:%d:%d", &t.tm_year, &t.tm_mon, &t.tm_mday, &t.tm_hour, &t.tm_min, &t.tm_sec) != 6) return 0;
  t.tm_year -= 1900; t.tm_mon -= 1;
  // UTC → time_t ohne setenv-Tricks
  int y = t.tm_year + 1900, m = t.tm_mon + 1;
  if (m <= 2) { y--; m += 12; }
  long days = 365L * y + y / 4 - y / 100 + y / 400 + (153 * (m - 3) + 2) / 5 + t.tm_mday - 719469;
  return (time_t)(days * 86400L + t.tm_hour * 3600L + t.tm_min * 60L + t.tm_sec);
}
String localHM(const char* iso) {
  time_t ts = parseIso(iso);
  if (!ts) return "";
  struct tm lt; localtime_r(&ts, &lt);
  char b[6]; snprintf(b, sizeof b, "%02d:%02d", lt.tm_hour, lt.tm_min);
  return b;
}
long minutesUntil(const char* iso) {
  time_t ts = parseIso(iso), nowT = time(nullptr);
  if (!ts || nowT < 1700000000) return -1;
  return max(0L, (long)((ts - nowT) / 60));
}
String fmtUntil(long m) {
  if (m < 0) return "";
  if (m < 60) return "neu in " + String(m) + " min";
  if (m < 48 * 60) return "neu in " + String(m / 60) + " h " + String(m % 60) + " min";
  return "neu in " + String(m / 1440) + " Tagen";
}

bool fetchStatus() {
  WiFiClientSecure client;
  // Hinweis: ohne Zertifikatsprüfung (der Schlüssel kann nur lesen). Für Prüfung ein Root-Zertifikat mit
  // client.setCACert(...) setzen.
  client.setInsecure();
  HTTPClient http;
  http.setTimeout(8000);
  if (!http.begin(client, NEXUS_STATUS_URL)) { cur.ok = false; cur.error = "URL ungueltig"; return false; }
  http.addHeader("Authorization", String("Bearer ") + NEXUS_DISPLAY_KEY);
  int code = http.GET();
  if (code != 200) {
    cur.ok = false;
    cur.error = code == 401 || code == 403 ? "Schluessel ungueltig" : "Nexus: Fehler " + String(code);
    http.end();
    return false;
  }
  String body = http.getString();
  http.end();
  if (body == lastHash && cur.ok) return false;   // nichts geändert → nicht neu zeichnen
  lastHash = body;

  JsonDocument doc;
  if (deserializeJson(doc, body)) { cur.ok = false; cur.error = "Antwort unlesbar"; return true; }
  Status s; s.ok = true;
  JsonObjectConst m = doc["metrics"];
  s.state = String((const char*)(doc["status"] == "offline" ? "offline" : (m["state"] | "bereit")));
  s.project = S(m["project"]); s.model = S(m["model"]); s.task = S(m["task"]);
  s.tool = S(m["tool"]); s.waiting = S(m["waiting_for"]); s.todoCurrent = S(m["todo_current"]);
  s.progress = I(m["progress"]); s.todoDone = I(m["todo_done"]); s.todoTotal = I(m["todo_total"]);
  s.q5 = I(m["quota_5h"]); s.q7 = I(m["quota_7d"]); s.ctx = I(m["context_pct"]);
  s.q5ResetMin = minutesUntil(m["quota_5h_reset"]); s.q7ResetMin = minutesUntil(m["quota_7d_reset"]);
  s.cost = m["cost_usd"] | 0.0f; s.working = m["sessions_working"] | 0;
  JsonArrayConst ps = doc["processes"];
  s.total = ps.size();
  for (JsonObjectConst p : ps) {
    if (s.nProcs >= 5) break;
    Proc& x = s.procs[s.nProcs++];
    x.name = S(p["name"]); x.status = String((const char*)(p["status"] | "")); x.task = S(p["task"]);
    String line = S(p["tool"]);
    if (!p["todo"].isNull()) line += (line.length() ? " - " : "") + S(p["todo"]);
    x.line = line; x.progress = I(p["progress"]);
  }
  for (JsonObjectConst l : doc["logs"].as<JsonArrayConst>()) {
    if (s.nNotes >= 5) break;
    Note& n = s.notes[s.nNotes++];
    n.time = localHM(l["at"]); n.level = String((const char*)(l["level"] | "info")); n.text = S(l["message"]);
  }
  cur = s;
  return true;
}

// ---------------- Zeichnen ----------------
const char* stateLabel(const String& s) {
  if (s == "arbeitet") return "Arbeitet";
  if (s == "wartet") return "Wartet!";
  if (s == "fertig") return "Fertig";
  if (s == "offline") return "Offline";
  return "Bereit";
}
uint16_t stateColor(const String& s) {
  if (s == "arbeitet") return C_WORK;
  if (s == "wartet") return C_WARN;
  if (s == "fertig") return C_OK;
  if (s == "offline") return C_BAD;
  return C_FAINT;
}
void card(int x, int y, int w, int h, const char* title) {
  tft.fillRoundRect(x, y, w, h, 6, C_CARD);
  tft.drawRoundRect(x, y, w, h, 6, C_LINE);
  if (title) { tft.setTextFont(1); tft.setTextColor(C_MUTED, C_CARD); tft.setTextDatum(TL_DATUM); tft.drawString(title, x + 6, y + 5); }
}
// Text auf Breite kürzen (eine Zeile)
String fit(const String& s, int w, int font) {
  tft.setTextFont(font);
  if (tft.textWidth(s) <= w) return s;
  String t = s;
  while (t.length() > 1 && tft.textWidth(t + "..") > w) t.remove(t.length() - 1);
  return t + "..";
}
// Text umbrechen, höchstens maxLines Zeilen; gibt die genutzte Höhe zurück
int wrap(const String& s, int x, int y, int w, int font, uint16_t col, uint16_t bg, int maxLines) {
  tft.setTextFont(font); tft.setTextColor(col, bg); tft.setTextDatum(TL_DATUM);
  int lh = tft.fontHeight(font) + 1, lines = 0, i = 0, n = s.length();
  while (i < n && lines < maxLines) {
    int j = i, lastSpace = -1;
    while (j < n && tft.textWidth(s.substring(i, j + 1)) <= w) { if (s[j] == ' ') lastSpace = j; j++; }
    int end = j >= n ? n : (lastSpace > i ? lastSpace : j);
    String part = s.substring(i, end);
    if (lines == maxLines - 1 && end < n) part = fit(s.substring(i), w, font);
    tft.drawString(part, x, y + lines * lh);
    lines++; i = end; while (i < n && s[i] == ' ') i++;
  }
  return lines * lh;
}
void meter(int x, int y, int w, int h, int pct, uint16_t col) {
  tft.fillRoundRect(x, y, w, h, h / 2, C_TRACK);
  if (pct > 0) tft.fillRoundRect(x, y, max(h, w * min(pct, 100) / 100), h, h / 2, col);
}

void drawAll() {
  const int W = 320, H = 240, G = 4;
  const int colL = 100, colM = 108, colR = W - colL - colM - 4 * G;     // 100 | 108 | 96
  const int xL = G, xM = xL + colL + G, xR = xM + colM + G;
  const int barH = 34, topH = H - barH - 3 * G + G;                      // Höhe der oberen Zeile
  const int statusH = 70, quotaY = G + statusH + G, quotaH = topH - statusH - G;
  tft.fillScreen(C_BG);

  if (!cur.ok) {
    card(G, G, W - 2 * G, H - 2 * G, "CLAUDE-STATUS");
    tft.setTextDatum(MC_DATUM); tft.setTextFont(4); tft.setTextColor(C_BAD, C_CARD);
    tft.drawString("Keine Verbindung", W / 2, H / 2 - 12);
    tft.setTextFont(2); tft.setTextColor(C_MUTED, C_CARD);
    tft.drawString(cur.error, W / 2, H / 2 + 16);
    return;
  }

  // Status
  card(xL, G, colL, statusH, "STATUS");
  uint16_t sc = stateColor(cur.state);
  tft.fillCircle(xL + 11, G + 25, 5, sc);
  tft.setTextFont(2); tft.setTextColor(C_TEXT, C_CARD); tft.setTextDatum(TL_DATUM);
  tft.drawString(stateLabel(cur.state), xL + 20, G + 17);
  tft.setTextFont(1); tft.setTextColor(C_MUTED, C_CARD);
  tft.drawString(fit(cur.project.length() ? cur.project : String("keine Sitzung"), colL - 12, 1), xL + 6, G + 37);
  String sub = cur.state == "wartet" ? cur.waiting : (cur.tool.length() ? cur.tool : cur.task);
  wrap(sub, xL + 6, G + 48, colL - 12, 1, cur.state == "wartet" ? C_WARN : C_WORK, C_CARD, 2);

  // Kontingent
  card(xL, quotaY, colL, quotaH, "KONTINGENT");
  int cx = xL + 26, cy = quotaY + 42, r = 19;
  tft.drawSmoothArc(cx, cy, r, r - 6, 0, 360, C_TRACK, C_CARD, false);
  if (cur.q5 > 0) {
    int end = 180 + (int)(360L * min(cur.q5, 100) / 100);   // 0° = unten bei TFT_eSPI → bei 180° (oben) beginnen
    uint16_t qc = cur.q5 >= 85 ? C_BAD : C_ACC;
    if (end <= 360) tft.drawSmoothArc(cx, cy, r, r - 6, 180, end, qc, C_CARD, true);
    else { tft.drawSmoothArc(cx, cy, r, r - 6, 180, 360, qc, C_CARD, false); tft.drawSmoothArc(cx, cy, r, r - 6, 0, end - 360, qc, C_CARD, true); }
  }
  tft.setTextDatum(MC_DATUM); tft.setTextFont(1); tft.setTextColor(C_TEXT, C_CARD);
  tft.drawString(cur.q5 >= 0 ? String(cur.q5) + "%" : String("-"), cx, cy);
  tft.setTextDatum(TL_DATUM); tft.setTextFont(2); tft.setTextColor(C_TEXT, C_CARD);
  tft.drawString(cur.q5 >= 0 ? String(cur.q5) + " %" : String("-"), xL + 52, quotaY + 28);
  tft.setTextFont(1); tft.setTextColor(C_MUTED, C_CARD); tft.drawString("used 5h", xL + 52, quotaY + 46);
  int y = quotaY + 66;
  tft.drawFastHLine(xL + 6, y - 4, colL - 12, C_LINE);
  auto qrow = [&](const char* lbl, int used, long resetMin) {
    if (used < 0) return;
    tft.setTextFont(1); tft.setTextColor(C_MUTED, C_CARD); tft.setTextDatum(TL_DATUM); tft.drawString(lbl, xL + 6, y);
    tft.setTextColor(C_TEXT, C_CARD); tft.setTextDatum(TR_DATUM); tft.drawString(String(used) + "% / " + String(100 - used) + "% frei", xL + colL - 6, y);
    meter(xL + 6, y + 10, colL - 12, 4, used, used >= 85 ? C_BAD : C_ACC);
    if (resetMin >= 0) { tft.setTextDatum(TL_DATUM); tft.setTextColor(C_FAINT, C_CARD); tft.drawString(fit(fmtUntil(resetMin), colL - 12, 1), xL + 6, y + 17); }
    y += 29;
  };
  qrow("5 h", cur.q5, cur.q5ResetMin);
  qrow("7 Tage", cur.q7, cur.q7ResetMin);
  if (cur.ctx >= 0 && y < quotaY + quotaH - 10) {
    tft.setTextDatum(TL_DATUM); tft.setTextColor(C_MUTED, C_CARD); tft.drawString("Kontext", xL + 6, y);
    tft.setTextDatum(TR_DATUM); tft.setTextColor(C_TEXT, C_CARD); tft.drawString(String(cur.ctx) + " %", xL + colL - 6, y);
  }
  if (cur.q5 < 0 && cur.q7 < 0) { tft.setTextDatum(TL_DATUM); tft.setTextColor(C_FAINT, C_CARD); wrap("Kommt mit der naechsten Antwort (Pro/Max)", xL + 6, y, colL - 12, 1, C_FAINT, C_CARD, 3); }

  // Hinweise
  card(xM, G, colM, topH, "HINWEISE");
  y = G + 17;
  const int bottomM = G + topH - 4;
  if (cur.state == "wartet" && cur.waiting.length()) {
    tft.fillRoundRect(xM + 4, y, colM - 8, 34, 4, 0x3922);
    tft.fillRect(xM + 4, y, 3, 34, C_WARN);
    wrap(cur.waiting, xM + 10, y + 3, colM - 16, 1, C_WARN, 0x3922, 3);
    y += 38;
  }
  for (int i = 0; i < cur.nNotes && y < bottomM - 20; i++) {
    Note& n = cur.notes[i];
    uint16_t lc = n.level == "warn" ? C_WARN : n.level == "error" ? C_BAD : C_OK;
    tft.fillRect(xM + 4, y, 2, 26, lc);
    tft.setTextFont(1); tft.setTextColor(C_FAINT, C_CARD); tft.setTextDatum(TL_DATUM); tft.drawString(n.time, xM + 9, y);
    wrap(n.text, xM + 9, y + 9, colM - 15, 1, C_TEXT, C_CARD, 2);
    y += 32;
  }
  if (!cur.nNotes && !(cur.state == "wartet")) { tft.setTextDatum(MC_DATUM); tft.setTextColor(C_FAINT, C_CARD); tft.drawString("Keine Hinweise", xM + colM / 2, G + topH / 2); }

  // Laufende Prozesse
  card(xR, G, colR, topH, "PROZESSE");
  tft.setTextDatum(TR_DATUM); tft.setTextColor(C_FAINT, C_CARD);
  if (cur.total) tft.drawString(String(cur.working) + "/" + String(cur.total), xR + colR - 6, G + 5);
  y = G + 17;
  for (int i = 0; i < cur.nProcs && y < G + topH - 30; i++) {
    Proc& p = cur.procs[i];
    tft.fillRoundRect(xR + 4, y, colR - 8, 38, 4, 0x18E4);
    tft.fillCircle(xR + 10, y + 6, 3, stateColor(p.status));
    tft.setTextFont(1); tft.setTextColor(C_TEXT, 0x18E4); tft.setTextDatum(TL_DATUM);
    tft.drawString(fit(p.name, colR - 24, 1), xR + 17, y + 3);
    tft.setTextColor(C_MUTED, 0x18E4); tft.drawString(fit(p.task, colR - 14, 1), xR + 7, y + 14);
    tft.setTextColor(C_FAINT, 0x18E4); tft.drawString(fit(p.line, colR - 14, 1), xR + 7, y + 24);
    if (p.progress >= 0) meter(xR + 7, y + 34, colR - 14, 2, p.progress, C_ACC);
    y += 42;
  }
  if (!cur.nProcs) { tft.setTextDatum(MC_DATUM); tft.setTextColor(C_FAINT, C_CARD); tft.drawString("Keine Sitzung", xR + colR / 2, G + topH / 2); }

  // Fortschritt
  int by = H - barH - G;
  card(G, by, W - 2 * G, barH, nullptr);
  tft.setTextFont(1); tft.setTextDatum(TL_DATUM); tft.setTextColor(C_MUTED, C_CARD);
  String what;
  if (cur.progress >= 0) what = String(cur.todoDone) + "/" + String(cur.todoTotal) + " Schritte" + (cur.todoCurrent.length() ? " - " + cur.todoCurrent : "");
  else if (cur.state == "arbeitet") what = "Arbeitet - ohne Aufgabenliste kein Prozentwert";
  else what = cur.state == "fertig" ? "Fertig" : "Kein laufender Auftrag";
  tft.drawString(fit(what, W - 70, 1), G + 7, by + 5);
  if (cur.progress >= 0) { tft.setTextFont(2); tft.setTextDatum(TR_DATUM); tft.setTextColor(C_ACC, C_CARD); tft.drawString(String(cur.progress) + " %", W - G - 7, by + 1); }
  int tx = G + 7, tw = W - 2 * G - 14, ty = by + 18, th = 10;
  tft.fillRoundRect(tx, ty, tw, th, th / 2, C_TRACK);
  int fw = cur.progress >= 0 ? tw * cur.progress / 100 : (cur.state == "arbeitet" ? tw : 0);
  uint16_t fc = cur.progress >= 0 ? C_ACC : C_CARD;
  if (fw > 0) {
    tft.fillRoundRect(tx, ty, max(th, fw), th, th / 2, fc);
    // Schraffur wie in der Skizze
    uint16_t stripe = cur.progress >= 0 ? 0xC44A : C_WORK;
    for (int sx = tx + 4; sx < tx + fw - 4; sx += 9) tft.drawLine(sx, ty + th - 2, sx + 5, ty + 1, stripe);
  }
}

// ---------------- LED ----------------
void led(bool r, bool g, bool b) { digitalWrite(LED_R, !r); digitalWrite(LED_G, !g); digitalWrite(LED_B, !b); }
void updateLed(uint32_t t) {
  if (!cur.ok) { led(true, false, false); return; }
  if (cur.state == "wartet") { bool on = (t / 500) % 2; led(on, on, false); return; }
  if (cur.state == "arbeitet") { led(false, false, true); return; }
  if (cur.state == "fertig") { led(false, true, false); return; }
  led(false, false, false);
}

// ---------------- Ablauf ----------------
void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  tft.fillScreen(C_BG); tft.setTextDatum(MC_DATUM); tft.setTextFont(2); tft.setTextColor(C_MUTED, C_BG);
  tft.drawString("WLAN verbinden ...", 160, 120);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) delay(250);
  if (WiFi.status() == WL_CONNECTED) configTzTime(TZ_INFO, "pool.ntp.org", "time.google.com");
}

void setup() {
  pinMode(LED_R, OUTPUT); pinMode(LED_G, OUTPUT); pinMode(LED_B, OUTPUT); led(false, false, false);
  tft.init();
  tft.setRotation(SCREEN_ROTATION);
  tft.fillScreen(C_BG);
  connectWifi();
}

uint32_t lastPoll = 0;
bool first = true;
void loop() {
  uint32_t t = millis();
  if (first || t - lastPoll >= POLL_MS) {
    first = false; lastPoll = t;
    connectWifi();
    bool changed;
    if (WiFi.status() != WL_CONNECTED) { changed = cur.ok || cur.error != "Kein WLAN"; cur.ok = false; cur.error = "Kein WLAN"; lastHash = ""; }
    else { bool wasOk = cur.ok; String oldErr = cur.error; changed = fetchStatus() || wasOk != cur.ok || oldErr != cur.error; }
    if (changed) drawAll();
  }
  updateLed(t);
  delay(50);
}
