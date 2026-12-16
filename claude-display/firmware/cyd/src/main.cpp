// JOPML Nexus – Claude-Status-Display für das „Cheap Yellow Display“ (ESP32-2432S028R, 2,8", 320 × 240).
//
// Liest alle 10 s GET nx-apps/status mit einem Display-Schlüssel (nur lesen) und zeichnet das Layout der Skizze:
//   links oben Status · Mitte oben ausgewähltes Projekt („Alle“ oder ein Projekt) · links unten Kontingent ·
//   Mitte Hinweise · rechts laufende Prozesse · unten Fortschritt in Prozent ·
//   ganz rechts Knöpfe: ← Projekt zurück · an/aus · → Projekt vor.
// Knöpfe per Touch am rechten Rand, optional zusätzlich echte Taster (USE_BUTTONS in secrets.h).
// Die RGB-LED auf der Rückseite zeigt den Zustand: blau = arbeitet, gelb blinkend = wartet auf dich,
// grün = fertig, aus = bereit/offline, rot = keine Verbindung.
//
// Einstellungen: include/secrets.h (WLAN + Display-Schlüssel), siehe secrets.example.h.
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <TFT_eSPI.h>
#include <SPI.h>
#include <XPT2046_Touchscreen.h>
#include <Preferences.h>
#include <time.h>
#include "secrets.h"

#ifndef NEXUS_STATUS_URL
#define NEXUS_STATUS_URL "https://qeomooxbfpwvcprvmows.supabase.co/functions/v1/nx-apps/status?logs=10&homelab=1"
#endif
#ifndef POLL_MS
#define POLL_MS 10000
#endif
#ifndef SCREEN_ROTATION
#define SCREEN_ROTATION 1   // 1 oder 3 = quer
#endif
#ifndef AUTO_OFF_MIN
#define AUTO_OFF_MIN 15     // Bildschirm aus, wenn so lange keine Sitzung arbeitet/wartet (0 = nie)
#endif
#ifndef TZ_INFO
#define TZ_INFO "CET-1CEST,M3.5.0,M10.5.0/3"   // Deutschland
#endif
// Touch-Kalibrierung (Rohwerte des XPT2046); bei verschobenen Tipps anpassen
#ifndef TOUCH_X_MIN
#define TOUCH_X_MIN 200
#define TOUCH_X_MAX 3700
#define TOUCH_Y_MIN 240
#define TOUCH_Y_MAX 3800
#endif
// Optionale echte Taster (gegen GND). GPIO 35 hat keinen internen Pull-up → 10-kΩ-Widerstand nach 3,3 V.
#ifndef BTN_PREV
#define BTN_PREV 22
#define BTN_POWER 27
#define BTN_NEXT 35
#endif

// CYD-Pins
#define LED_R 4
#define LED_G 16
#define LED_B 17
#define BACKLIGHT 21
#define T_IRQ 36
#define T_MOSI 32
#define T_MISO 39
#define T_CLK 25
#define T_CS 33

TFT_eSPI tft;
SPIClass touchSpi(VSPI);
XPT2046_Touchscreen touch(T_CS, T_IRQ);
Preferences prefs;

static const uint16_t C_BG = 0x0861, C_CARD = 0x10C3, C_LINE = 0x2124, C_TEXT = 0xEF5C, C_MUTED = 0x9CD2,
                      C_FAINT = 0x6B4C, C_ACC = 0xE52B, C_OK = 0x6E11, C_WARN = 0xE52B, C_BAD = 0xE32B,
                      C_WORK = 0x7D5F, C_TRACK = 0x2125, C_ITEM = 0x18E4, C_WARNBG = 0x3922;

// ---------------- Daten ----------------
const int MAX_PROCS = 10, MAX_NOTES = 10;
struct Proc { String name, project, status, task, tool, todo, todoCurrent, waiting, model; int progress = -1, ctx = -1; float cost = 0; };
struct Note { String time, level, text; };
// Homelab-Seite: Rechner aus dem Homelab-Kit (GET /status?homelab=1), ohne Hostnamen
const int MAX_NODES = 12;
const char* HL = "#homelab";                         // Auswahl-Kennung der Homelab-Seite
struct Node { String name, role, status, warn; int ram = -1, disk = -1, containers = -1; };
struct Raw {
  bool ok = false; String error;
  String state, project, model, task, tool, waiting, todoCurrent;
  int progress = -1, todoDone = -1, todoTotal = -1, q5 = -1, q7 = -1, ctx = -1;
  long q5ResetMin = -1, q7ResetMin = -1;
  float cost = 0;
  Proc procs[MAX_PROCS]; int nProcs = 0;
  Note notes[MAX_NOTES]; int nNotes = 0;
  bool hasHomelab = false; int hlOnline = 0, hlTotal = 0;
  Node nodes[MAX_NODES]; int nNodes = 0;
} raw;
String lastBody;

// Auswahl: "" = alle Projekte
String selected;
bool screenOn = true;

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
    if (c == 0xE2 && i + 2 < in.length()) {
      uint8_t a = in[i + 1], b = in[i + 2]; i += 2;
      if (a == 0x80 && b == 0xA6) o += "..."; else if (a == 0x80 && (b == 0x93 || b == 0x94)) o += '-';
      else if (a == 0x80 && (b == 0x9C || b == 0x9E)) o += '"'; else o += ' ';
      continue;
    }
    if (c == 0xC2 && i + 1 < in.length()) { i++; o += (uint8_t)in[i] == 0xB7 ? '-' : ' '; continue; }
    if ((c & 0xE0) == 0xC0) i += 1; else if ((c & 0xF0) == 0xE0) i += 2; else if ((c & 0xF8) == 0xF0) i += 3;
  }
  return o;
}
String S(JsonVariantConst v) { return v.is<const char*>() ? ascii(String(v.as<const char*>())) : String(); }
int I(JsonVariantConst v) { return v.is<float>() || v.is<int>() ? (int)lroundf(v.as<float>()) : -1; }

time_t parseIso(const char* s) {
  if (!s) return 0;
  int Y, M, D, h, mi, se;
  if (sscanf(s, "%d-%d-%dT%d:%d:%d", &Y, &M, &D, &h, &mi, &se) != 6) return 0;
  if (M <= 2) { Y--; M += 12; }
  long days = 365L * Y + Y / 4 - Y / 100 + Y / 400 + (153 * (M - 3) + 2) / 5 + D - 719469;
  return (time_t)(days * 86400L + h * 3600L + mi * 60L + se);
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

// true = neue Daten
bool fetchStatus() {
  WiFiClientSecure client;
  client.setInsecure();   // Schlüssel kann nur lesen; für Prüfung client.setCACert(...) setzen
  HTTPClient http;
  http.setTimeout(8000);
  if (!http.begin(client, NEXUS_STATUS_URL)) { raw.ok = false; raw.error = "URL ungueltig"; return true; }
  http.addHeader("Authorization", String("Bearer ") + NEXUS_DISPLAY_KEY);
  int code = http.GET();
  if (code != 200) {
    String err = code == 401 || code == 403 ? "Schluessel ungueltig" : "Nexus: Fehler " + String(code);
    http.end();
    bool changed = raw.ok || raw.error != err;
    raw.ok = false; raw.error = err; lastBody = "";
    return changed;
  }
  String body = http.getString();
  http.end();
  if (body == lastBody && raw.ok) return false;
  lastBody = body;

  JsonDocument doc;
  if (deserializeJson(doc, body)) { raw.ok = false; raw.error = "Antwort unlesbar"; return true; }
  Raw r; r.ok = true;
  JsonObjectConst m = doc["metrics"];
  r.state = String((const char*)(doc["status"] == "offline" ? "offline" : (m["state"] | "bereit")));
  r.project = S(m["project"]); r.model = S(m["model"]); r.task = S(m["task"]);
  r.tool = S(m["tool"]); r.waiting = S(m["waiting_for"]); r.todoCurrent = S(m["todo_current"]);
  r.progress = I(m["progress"]); r.todoDone = I(m["todo_done"]); r.todoTotal = I(m["todo_total"]);
  r.q5 = I(m["quota_5h"]); r.q7 = I(m["quota_7d"]); r.ctx = I(m["context_pct"]);
  r.q5ResetMin = minutesUntil(m["quota_5h_reset"]); r.q7ResetMin = minutesUntil(m["quota_7d_reset"]);
  r.cost = m["cost_usd"] | 0.0f;
  for (JsonObjectConst p : doc["processes"].as<JsonArrayConst>()) {
    if (r.nProcs >= MAX_PROCS) break;
    Proc& x = r.procs[r.nProcs++];
    x.name = S(p["name"]); x.project = S(p["project"]); if (!x.project.length()) x.project = x.name;
    x.status = String((const char*)(p["status"] | "")); x.task = S(p["task"]); x.tool = S(p["tool"]);
    x.todo = S(p["todo"]); x.todoCurrent = S(p["todo_current"]); x.waiting = S(p["waiting_for"]); x.model = S(p["model"]);
    x.progress = I(p["progress"]); x.ctx = I(p["context_pct"]); x.cost = p["cost_usd"] | 0.0f;
  }
  for (JsonObjectConst l : doc["logs"].as<JsonArrayConst>()) {
    if (r.nNotes >= MAX_NOTES) break;
    Note& n = r.notes[r.nNotes++];
    n.time = localHM(l["at"]); n.level = String((const char*)(l["level"] | "info")); n.text = S(l["message"]);
  }
  if (doc["homelab"].is<JsonObjectConst>()) {
    JsonObjectConst h = doc["homelab"];
    r.hasHomelab = true; r.hlOnline = h["online"] | 0; r.hlTotal = h["total"] | 0;
    for (JsonObjectConst x : h["nodes"].as<JsonArrayConst>()) {
      if (r.nNodes >= MAX_NODES) break;
      Node& n = r.nodes[r.nNodes++];
      n.name = S(x["name"]); n.role = S(x["role"]); n.status = S(x["status"]); n.warn = S(x["warn"]);
      n.ram = I(x["ram_used_pct"]); n.disk = I(x["disk_free_pct"]); n.containers = I(x["containers"]);
    }
  }
  raw = r;
  return true;
}

// ---------------- Projektwahl ----------------
int projectList(String* out, int max) {
  int n = 0;
  for (int i = 0; i < raw.nProcs && n < max; i++) {
    bool dup = false;
    for (int k = 0; k < n; k++) if (out[k] == raw.procs[i].project) dup = true;
    if (!dup) out[n++] = raw.procs[i].project;
  }
  if (raw.hasHomelab && n < max) out[n++] = HL;   // Homelab-Seite immer als letzte
  return n;
}
const int LIST_MAX = MAX_PROCS + 1;                // Projekte + Homelab-Seite
void stepProject(int dir) {
  String list[LIST_MAX + 2]; list[0] = "";
  int n = 1 + projectList(list + 1, LIST_MAX);
  bool found = false;
  for (int k = 1; k < n; k++) if (list[k] == selected) found = true;
  if (!found && selected.length() && selected != HL) list[n++] = selected;
  int i = 0;
  for (int k = 0; k < n; k++) if (list[k] == selected) i = k;
  selected = list[(i + dir + n) % n];
  prefs.putString("project", selected);
}
int rankOf(const String& s) { return s == "wartet" ? 0 : s == "arbeitet" ? 1 : s == "bereit" ? 2 : 3; }

// Homelab-Seite gewählt und Daten vorhanden?
bool homelabSelected() { return selected == HL && raw.hasHomelab; }

// Ansicht für die aktuelle Auswahl
struct View {
  String state, project, model, task, sub, todoCurrent; uint16_t subColor = 0;
  int progress = -1, todoDone = -1, todoTotal = -1, ctx = -1, working = 0, waiting = 0;
  float cost = 0;
  int procIdx[MAX_PROCS]; int nProcs = 0;
  int noteIdx[MAX_NOTES]; int nNotes = 0;
};
View makeView() {
  View v;
  for (int i = 0; i < raw.nProcs; i++) {
    const Proc& p = raw.procs[i];
    if (selected.length() && p.project != selected) continue;
    v.procIdx[v.nProcs++] = i;
    if (p.status == "arbeitet") v.working++;
    if (p.status == "wartet") v.waiting++;
    v.cost += p.cost;
  }
  if (!selected.length()) {
    v.state = raw.state; v.project = raw.project; v.model = raw.model; v.task = raw.task;
    v.sub = raw.state == "wartet" ? raw.waiting : raw.tool; v.todoCurrent = raw.todoCurrent;
    v.progress = raw.progress; v.todoDone = raw.todoDone; v.todoTotal = raw.todoTotal; v.ctx = raw.ctx; v.cost = raw.cost;
    for (int i = 0; i < raw.nNotes; i++) v.noteIdx[v.nNotes++] = i;
  } else {
    int best = -1;
    for (int k = 0; k < v.nProcs; k++) { int i = v.procIdx[k]; if (best < 0 || rankOf(raw.procs[i].status) < rankOf(raw.procs[best].status)) best = i; }
    v.project = selected; v.state = best >= 0 ? raw.procs[best].status : String("bereit");
    if (best >= 0) {
      const Proc& p = raw.procs[best];
      v.model = p.model; v.task = p.task; v.sub = p.status == "wartet" ? p.waiting : p.tool; v.todoCurrent = p.todoCurrent;
      v.progress = p.progress; v.ctx = p.ctx;
      int slash = p.todo.indexOf('/');
      if (slash > 0) { v.todoDone = p.todo.substring(0, slash).toInt(); v.todoTotal = p.todo.substring(slash + 1).toInt(); }
    }
    for (int i = 0; i < raw.nNotes; i++) {
      bool mine = false;
      for (int k = 0; k < v.nProcs; k++) if (raw.notes[i].text.startsWith(raw.procs[v.procIdx[k]].name)) mine = true;
      if (mine) v.noteIdx[v.nNotes++] = i;
    }
  }
  return v;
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
String fit(const String& s, int w, int font) {
  tft.setTextFont(font);
  if (tft.textWidth(s) <= w) return s;
  String t = s;
  while (t.length() > 1 && tft.textWidth(t + "..") > w) t.remove(t.length() - 1);
  return t + "..";
}
int wrap(const String& s, int x, int y, int w, int font, uint16_t col, uint16_t bg, int maxLines) {
  tft.setTextFont(font); tft.setTextColor(col, bg); tft.setTextDatum(TL_DATUM);
  int lh = tft.fontHeight(font) + 1, lines = 0, i = 0, n = s.length();
  while (i < n && lines < maxLines) {
    int j = i, lastSpace = -1;
    while (j < n && tft.textWidth(s.substring(i, j + 1)) <= w) { if (s[j] == ' ') lastSpace = j; j++; }
    int end = j >= n ? n : (lastSpace > i ? lastSpace : j);
    if (end <= i) end = i + 1;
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

// Geometrie (wird in drawAll gesetzt, für Touch gebraucht)
int btnX = 0, btnW = 0, prevY = 0, powerY = 0, powerH = 0, nextY = 0, navH = 0;

void drawButtons(int x, int y, int w, int h) {
  btnX = x; btnW = w;
  tft.fillRoundRect(x, y, w, h, 6, C_CARD);
  tft.drawRoundRect(x, y, w, h, 6, C_LINE);
  int cx = x + w / 2, r = (w - 8) / 2;
  navH = 2 * r + 4;
  prevY = y + 4; nextY = y + h - navH - 4;
  powerH = 70; powerY = y + (h - powerH) / 2;
  tft.drawCircle(cx, prevY + r + 2, r, C_MUTED);
  tft.drawCircle(cx, nextY + r + 2, r, C_MUTED);
  tft.setTextFont(2); tft.setTextDatum(MC_DATUM); tft.setTextColor(C_TEXT, C_CARD);
  tft.drawString("<", cx, prevY + r + 2); tft.drawString(">", cx, nextY + r + 2);
  int px = x + 3, pw = w - 6;
  tft.fillRoundRect(px, powerY, pw, powerH / 2, 4, screenOn ? C_ACC : C_ITEM);
  tft.fillRoundRect(px, powerY + powerH / 2, pw, powerH / 2, 4, screenOn ? C_ITEM : C_ACC);
  tft.setTextFont(1);
  tft.setTextColor(screenOn ? C_BG : C_MUTED); tft.drawString("an", cx, powerY + powerH / 4);
  tft.setTextColor(screenOn ? C_MUTED : C_BG); tft.drawString("aus", cx, powerY + 3 * powerH / 4);
}

// Homelab-Seite: Status, Hinweise, Rechnerliste und Balken zeigen die Homelab-Knoten; Kontingent bleibt.
uint16_t nodeColor(const String& s) { return s == "online" ? C_OK : s == "offline" || s == "fehler" ? C_BAD : C_WARN; }
const char* roleLabel(const String& r) { return r == "server" ? "Server" : r == "ai-node" ? "KI-Knoten" : r == "pi" ? "Pi" : "PC"; }
void drawHomelab(int xL, int xM, int xR, int colL, int colM, int colR, int G, int rowH, int lowY, int lowH, int topH, int cw, int H, int barH) {
  int warn = 0;
  for (int i = 0; i < raw.nNodes; i++) if (raw.nodes[i].status != "online") warn++;
  // Status
  card(xL, G, colL, rowH, "HOMELAB");
  uint16_t sc = !raw.hlTotal ? C_FAINT : warn ? C_WARN : C_OK;
  tft.fillCircle(xL + 10, G + 24, 4, sc);
  tft.setTextFont(2); tft.setTextColor(C_TEXT, C_CARD); tft.setTextDatum(TL_DATUM);
  tft.drawString(raw.hlTotal ? String(raw.hlOnline) + "/" + String(raw.hlTotal) + " online" : String("keine"), xL + 18, G + 16);
  tft.setTextFont(1); tft.setTextColor(warn ? C_WARN : C_MUTED, C_CARD);
  tft.drawString(fit(warn ? String(warn) + " brauchen Blick" : String("alles in Ordnung"), colL - 12, 1), xL + 6, G + 35);

  // Hinweise = Warnungen der Knoten
  card(xM, lowY, colM, lowH, "HINWEISE");
  int y = lowY + 17, shown = 0;
  for (int i = 0; i < raw.nNodes && y < lowY + lowH - 24; i++) {
    const Node& n = raw.nodes[i];
    if (!n.warn.length()) continue;
    uint16_t lc = n.status == "offline" || n.status == "fehler" ? C_BAD : C_WARN;
    tft.fillRect(xM + 4, y, 2, 26, lc);
    tft.setTextFont(1); tft.setTextColor(C_FAINT, C_CARD); tft.setTextDatum(TL_DATUM); tft.drawString(roleLabel(n.role), xM + 9, y);
    wrap(n.name + ": " + n.warn, xM + 9, y + 9, colM - 15, 1, C_TEXT, C_CARD, 2);
    y += 32; shown++;
  }
  if (!shown) { tft.setTextDatum(MC_DATUM); tft.setTextColor(C_FAINT, C_CARD); tft.drawString("Alles in Ordnung", xM + colM / 2, lowY + lowH / 2); }

  // Rechnerliste
  card(xR, G, colR, topH, "RECHNER");
  tft.setTextDatum(TR_DATUM); tft.setTextColor(C_FAINT, C_CARD);
  if (raw.hlTotal) tft.drawString(String(raw.hlOnline) + "/" + String(raw.hlTotal), xR + colR - 6, G + 5);
  y = G + 17;
  for (int i = 0; i < raw.nNodes && y < G + topH - 30; i++) {
    const Node& n = raw.nodes[i];
    tft.fillRoundRect(xR + 4, y, colR - 8, 38, 4, C_ITEM);
    tft.fillCircle(xR + 10, y + 6, 3, nodeColor(n.status));
    tft.setTextFont(1); tft.setTextColor(C_TEXT, C_ITEM); tft.setTextDatum(TL_DATUM);
    tft.drawString(fit(n.name, colR - 24, 1), xR + 17, y + 3);
    tft.setTextColor(C_MUTED, C_ITEM);
    String l1 = String(roleLabel(n.role));
    if (n.containers >= 0) l1 += " - " + String(n.containers) + " Cont.";
    tft.drawString(fit(l1, colR - 14, 1), xR + 7, y + 14);
    String l2 = n.status == "offline" ? String("offline") : "";
    if (n.ram >= 0) l2 += "RAM " + String(n.ram) + "%";
    if (n.disk >= 0) l2 += (l2.length() ? " - " : "") + String("frei ") + String(n.disk) + "%";
    tft.setTextColor(C_FAINT, C_ITEM); tft.drawString(fit(l2, colR - 14, 1), xR + 7, y + 24);
    if (n.ram >= 0) meter(xR + 7, y + 34, colR - 14, 2, n.ram, n.ram > 92 ? C_BAD : C_ACC);
    y += 42;
  }
  if (!raw.nNodes) wrap("Noch kein Rechner aus dem Homelab-Kit", xR + 6, G + topH / 2 - 8, colR - 12, 1, C_FAINT, C_CARD, 3);

  // Balken: Anteil online
  int by = H - barH - G, bwid = cw - G;
  card(G, by, bwid, barH, nullptr);
  int pct = raw.hlTotal ? raw.hlOnline * 100 / raw.hlTotal : 0;
  tft.setTextFont(1); tft.setTextDatum(TL_DATUM); tft.setTextColor(C_MUTED, C_CARD);
  tft.drawString(raw.hlTotal ? String(raw.hlOnline) + " von " + String(raw.hlTotal) + " Rechnern online" : String("Homelab-Kit noch nicht eingerichtet"), G + 7, by + 5);
  if (raw.hlTotal) { tft.setTextFont(2); tft.setTextDatum(TR_DATUM); tft.setTextColor(warn ? C_WARN : C_OK, C_CARD); tft.drawString(String(pct) + " %", G + bwid - 7, by + 1); }
  meter(G + 7, by + 18, bwid - 14, 10, pct, warn ? C_WARN : C_OK);
}

void drawAll() {
  const int W = tft.width(), H = tft.height(), G = 4;
  const int bw = 26;                                   // Knopfspalte
  const int cw = W - bw - 2 * G;                       // Inhaltsbreite bis vor die Knöpfe
  const int colL = 88, colM = 96, colR = cw - colL - colM - 3 * G;
  const int xL = G, xM = xL + colL + G, xR = xM + colM + G;
  const int barH = 34, topH = H - barH - 3 * G;
  const int rowH = 62, lowY = G + rowH + G, lowH = topH - rowH - G;
  tft.fillScreen(C_BG);
  drawButtons(W - bw - G + 2, G, bw, H - 2 * G);

  if (!raw.ok) {
    card(G, G, cw - G, H - 2 * G, "CLAUDE-STATUS");
    tft.setTextDatum(MC_DATUM); tft.setTextFont(4); tft.setTextColor(C_BAD, C_CARD);
    tft.drawString("Keine Verbindung", (cw) / 2 + G / 2, H / 2 - 12);
    tft.setTextFont(2); tft.setTextColor(C_MUTED, C_CARD);
    tft.drawString(raw.error, cw / 2 + G / 2, H / 2 + 16);
    return;
  }
  if (selected == HL && !raw.hasHomelab) selected = "";   // API ohne Homelab-Daten → zurück zu „Alle“
  View v = makeView();

  // Status
  card(xL, G, colL, rowH, "STATUS");
  tft.fillCircle(xL + 10, G + 24, 4, stateColor(v.state));
  tft.setTextFont(2); tft.setTextColor(C_TEXT, C_CARD); tft.setTextDatum(TL_DATUM);
  tft.drawString(stateLabel(v.state), xL + 18, G + 16);
  tft.setTextFont(1); tft.setTextColor(C_MUTED, C_CARD);
  tft.drawString(fit(v.task.length() ? v.task : (v.project.length() ? v.project : String("keine Sitzung")), colL - 12, 1), xL + 6, G + 35);
  if (v.sub.length()) wrap(v.sub, xL + 6, G + 45, colL - 12, 1, v.state == "wartet" ? C_WARN : C_WORK, C_CARD, 2);

  // Ausgewähltes Projekt
  card(xM, G, colM, rowH, "PROJEKT");
  String list[LIST_MAX + 1]; list[0] = "";
  int n = 1 + projectList(list + 1, LIST_MAX), pos = 0;
  for (int k = 0; k < n; k++) if (list[k] == selected) pos = k;
  tft.setTextDatum(TR_DATUM); tft.setTextColor(C_FAINT, C_CARD); tft.drawString(String(pos + 1) + "/" + String(n), xM + colM - 6, G + 5);
  tft.setTextDatum(TL_DATUM); tft.setTextFont(2); tft.setTextColor(C_TEXT, C_CARD);
  tft.drawString(fit(homelabSelected() ? String("Homelab") : selected.length() ? selected : String("Alle Projekte"), colM - 12, 2), xM + 6, G + 16);
  tft.setTextFont(1); tft.setTextColor(C_MUTED, C_CARD);
  String meta = homelabSelected() ? String(raw.hlOnline) + "/" + String(raw.hlTotal) + " online" : String(v.nProcs) + (v.nProcs == 1 ? " Sitzung" : " Sitz.");
  if (v.working) meta += " - " + String(v.working) + " arb.";
  if (v.waiting) meta += " - " + String(v.waiting) + " wartet";
  tft.drawString(fit(meta, colM - 12, 1), xM + 6, G + 35);
  for (int k = 0; k < n && k < 12; k++) tft.fillCircle(xM + 9 + k * 8, G + rowH - 10, 2, k == pos ? C_ACC : C_LINE);

  // Kontingent (immer gesamt – das Kontingent gilt für das ganze Konto)
  card(xL, lowY, colL, lowH, "KONTINGENT");
  int cx = xL + 24, cy = lowY + 38, r = 17;
  tft.drawSmoothArc(cx, cy, r, r - 5, 0, 360, C_TRACK, C_CARD, false);
  if (raw.q5 > 0) {
    int end = 180 + (int)(360L * min(raw.q5, 100) / 100);
    uint16_t qc = raw.q5 >= 85 ? C_BAD : C_ACC;
    if (end <= 360) tft.drawSmoothArc(cx, cy, r, r - 5, 180, end, qc, C_CARD, true);
    else { tft.drawSmoothArc(cx, cy, r, r - 5, 180, 360, qc, C_CARD, false); tft.drawSmoothArc(cx, cy, r, r - 5, 0, end - 360, qc, C_CARD, true); }
  }
  tft.setTextDatum(MC_DATUM); tft.setTextFont(1); tft.setTextColor(C_TEXT, C_CARD);
  tft.drawString(raw.q5 >= 0 ? String(raw.q5) + "%" : String("-"), cx, cy);
  tft.setTextDatum(TL_DATUM); tft.setTextFont(2);
  tft.drawString(raw.q5 >= 0 ? String(raw.q5) + "%" : String("-"), xL + 47, lowY + 24);
  tft.setTextFont(1); tft.setTextColor(C_MUTED, C_CARD); tft.drawString("used 5h", xL + 47, lowY + 42);
  int y = lowY + 60;
  tft.drawFastHLine(xL + 6, y - 4, colL - 12, C_LINE);
  auto qrow = [&](const char* lbl, int used, long resetMin) {
    if (used < 0) return;
    tft.setTextFont(1); tft.setTextColor(C_MUTED, C_CARD); tft.setTextDatum(TL_DATUM); tft.drawString(lbl, xL + 6, y);
    tft.setTextColor(C_TEXT, C_CARD); tft.setTextDatum(TR_DATUM); tft.drawString(String(used) + "%/" + String(100 - used) + "% frei", xL + colL - 6, y);
    meter(xL + 6, y + 10, colL - 12, 4, used, used >= 85 ? C_BAD : C_ACC);
    if (resetMin >= 0) { tft.setTextDatum(TL_DATUM); tft.setTextColor(C_FAINT, C_CARD); tft.drawString(fit(fmtUntil(resetMin), colL - 12, 1), xL + 6, y + 17); }
    y += 27;
  };
  qrow("5 h", raw.q5, raw.q5ResetMin);
  qrow("7 Tage", raw.q7, raw.q7ResetMin);
  if (v.ctx >= 0 && y < lowY + lowH - 10) {
    tft.setTextDatum(TL_DATUM); tft.setTextColor(C_MUTED, C_CARD); tft.drawString("Kontext", xL + 6, y);
    tft.setTextDatum(TR_DATUM); tft.setTextColor(C_TEXT, C_CARD); tft.drawString(String(v.ctx) + " %", xL + colL - 6, y);
  }
  if (raw.q5 < 0 && raw.q7 < 0) wrap("Kommt mit der naechsten Antwort (Pro/Max)", xL + 6, y, colL - 12, 1, C_FAINT, C_CARD, 3);

  if (homelabSelected()) { drawHomelab(xL, xM, xR, colL, colM, colR, G, rowH, lowY, lowH, topH, cw, H, barH); return; }

  // Hinweise
  card(xM, lowY, colM, lowH, "HINWEISE");
  y = lowY + 17;
  const int bottomM = lowY + lowH - 4;
  if (v.state == "wartet" && v.sub.length()) {
    tft.fillRoundRect(xM + 4, y, colM - 8, 34, 4, C_WARNBG);
    tft.fillRect(xM + 4, y, 3, 34, C_WARN);
    wrap(v.sub, xM + 10, y + 3, colM - 16, 1, C_WARN, C_WARNBG, 3);
    y += 38;
  }
  for (int k = 0; k < v.nNotes && y < bottomM - 20; k++) {
    Note& nt = raw.notes[v.noteIdx[k]];
    uint16_t lc = nt.level == "warn" ? C_WARN : nt.level == "error" ? C_BAD : C_OK;
    tft.fillRect(xM + 4, y, 2, 26, lc);
    tft.setTextFont(1); tft.setTextColor(C_FAINT, C_CARD); tft.setTextDatum(TL_DATUM); tft.drawString(nt.time, xM + 9, y);
    wrap(nt.text, xM + 9, y + 9, colM - 15, 1, C_TEXT, C_CARD, 2);
    y += 32;
  }
  if (!v.nNotes && v.state != "wartet") { tft.setTextDatum(MC_DATUM); tft.setTextColor(C_FAINT, C_CARD); tft.drawString("Keine Hinweise", xM + colM / 2, lowY + lowH / 2); }

  // Laufende Prozesse
  card(xR, G, colR, topH, "PROZESSE");
  tft.setTextDatum(TR_DATUM); tft.setTextColor(C_FAINT, C_CARD);
  if (v.nProcs) tft.drawString(String(v.working) + "/" + String(v.nProcs), xR + colR - 6, G + 5);
  y = G + 17;
  for (int k = 0; k < v.nProcs && y < G + topH - 30; k++) {
    Proc& p = raw.procs[v.procIdx[k]];
    tft.fillRoundRect(xR + 4, y, colR - 8, 38, 4, C_ITEM);
    tft.fillCircle(xR + 10, y + 6, 3, stateColor(p.status));
    tft.setTextFont(1); tft.setTextColor(C_TEXT, C_ITEM); tft.setTextDatum(TL_DATUM);
    tft.drawString(fit(p.name, colR - 24, 1), xR + 17, y + 3);
    tft.setTextColor(C_MUTED, C_ITEM); tft.drawString(fit(p.task, colR - 14, 1), xR + 7, y + 14);
    String line = p.status == "wartet" ? p.waiting : p.tool;
    if (p.todo.length()) line += (line.length() ? " - " : "") + p.todo;
    tft.setTextColor(C_FAINT, C_ITEM); tft.drawString(fit(line, colR - 14, 1), xR + 7, y + 24);
    if (p.progress >= 0) meter(xR + 7, y + 34, colR - 14, 2, p.progress, C_ACC);
    y += 42;
  }
  if (!v.nProcs) { tft.setTextDatum(MC_DATUM); tft.setTextColor(C_FAINT, C_CARD); tft.drawString("Keine Sitzung", xR + colR / 2, G + topH / 2); }

  // Fortschritt
  int by = H - barH - G, bwid = cw - G;
  card(G, by, bwid, barH, nullptr);
  tft.setTextFont(1); tft.setTextDatum(TL_DATUM); tft.setTextColor(C_MUTED, C_CARD);
  String what;
  if (v.progress >= 0) what = String(v.todoDone) + "/" + String(v.todoTotal) + " Schritte" + (v.todoCurrent.length() ? " - " + v.todoCurrent : "");
  else if (v.state == "arbeitet") what = "Arbeitet - ohne Aufgabenliste kein Prozentwert";
  else what = v.state == "fertig" ? "Fertig" : "Kein laufender Auftrag";
  tft.drawString(fit(what, bwid - 60, 1), G + 7, by + 5);
  if (v.progress >= 0) { tft.setTextFont(2); tft.setTextDatum(TR_DATUM); tft.setTextColor(C_ACC, C_CARD); tft.drawString(String(v.progress) + " %", G + bwid - 7, by + 1); }
  int tx = G + 7, tw = bwid - 14, ty = by + 18, th = 10;
  tft.fillRoundRect(tx, ty, tw, th, th / 2, C_TRACK);
  int fw = v.progress >= 0 ? tw * v.progress / 100 : (v.state == "arbeitet" ? tw : 0);
  if (fw > 0) {
    tft.fillRoundRect(tx, ty, max(th, fw), th, th / 2, v.progress >= 0 ? C_ACC : C_CARD);
    uint16_t stripe = v.progress >= 0 ? 0xC44A : C_WORK;
    for (int sx = tx + 4; sx < tx + fw - 4; sx += 9) tft.drawLine(sx, ty + th - 2, sx + 5, ty + 1, stripe);
  }
}

// ---------------- LED, Bildschirm, Eingaben ----------------
void led(bool r, bool g, bool b) { digitalWrite(LED_R, !r); digitalWrite(LED_G, !g); digitalWrite(LED_B, !b); }
void updateLed(uint32_t t) {
  if (!screenOn) { led(false, false, false); return; }
  if (!raw.ok) { led(true, false, false); return; }
  if (raw.state == "wartet") { bool on = (t / 500) % 2; led(on, on, false); return; }
  if (raw.state == "arbeitet") { led(false, false, true); return; }
  if (raw.state == "fertig") { led(false, true, false); return; }
  led(false, false, false);
}
void setScreen(bool on) {
  screenOn = on;
  digitalWrite(BACKLIGHT, on ? HIGH : LOW);
  if (on) drawAll();
}

enum Action { NONE, PREV, POWER, NEXT, WAKE };
Action readTouch() {
  static uint32_t lastT = 0;
  if (!touch.tirqTouched() || !touch.touched()) return NONE;
  if (millis() - lastT < 350) return NONE;   // entprellen
  lastT = millis();
  if (!screenOn) return WAKE;                // aus: jeder Tipp schaltet ein
  TS_Point p = touch.getPoint();
  int x = map(p.x, TOUCH_X_MIN, TOUCH_X_MAX, 0, tft.width());
  int y = map(p.y, TOUCH_Y_MIN, TOUCH_Y_MAX, 0, tft.height());
  if (x < btnX - 6) return NONE;
  if (y < prevY + navH + 6) return PREV;
  if (y > nextY - 6) return NEXT;
  if (y >= powerY - 6 && y <= powerY + powerH + 6) return POWER;
  return NONE;
}
#ifdef USE_BUTTONS
Action readButtons() {
  static uint8_t prev = 0;
  static uint32_t lastT = 0;
  uint8_t now = (digitalRead(BTN_PREV) == LOW ? 1 : 0) | (digitalRead(BTN_POWER) == LOW ? 2 : 0) | (digitalRead(BTN_NEXT) == LOW ? 4 : 0);
  uint8_t pressed = now & ~prev;
  prev = now;
#ifdef POWER_SWITCH
  // Wippschalter (rastend) an GPIO 27: Stellung „an“ = Kontakt geschlossen = Bildschirm an
  static int lastSw = -1;
  int sw = digitalRead(BTN_POWER) == LOW ? 1 : 0;
  if (sw != lastSw) { lastSw = sw; if ((sw == 1) != screenOn) return POWER; }
  pressed &= ~2;
#endif
  if (!pressed || millis() - lastT < 200) return NONE;
  lastT = millis();
  if (!screenOn && !(pressed & 2)) return WAKE;
  if (pressed & 1) return PREV;
  if (pressed & 2) return POWER;
  return NEXT;
}
#endif

// ---------------- Ablauf ----------------
void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  if (screenOn) {
    tft.fillScreen(C_BG); tft.setTextDatum(MC_DATUM); tft.setTextFont(2); tft.setTextColor(C_MUTED, C_BG);
    tft.drawString("WLAN verbinden ...", tft.width() / 2, tft.height() / 2);
  }
  WiFi.mode(WIFI_STA);
  // Kein WLAN-Stromsparen: Der Akkuhalter (18650 Shield V8, Modus NORMAL) schaltet ab,
  // wenn das Geraet laenger als 10 s unter 30 mA zieht. So bleibt der Strom immer darueber.
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) delay(250);
  if (WiFi.status() == WL_CONNECTED) configTzTime(TZ_INFO, "pool.ntp.org", "time.google.com");
}

void setup() {
  pinMode(LED_R, OUTPUT); pinMode(LED_G, OUTPUT); pinMode(LED_B, OUTPUT); led(false, false, false);
#ifdef USE_BUTTONS
  pinMode(BTN_PREV, INPUT_PULLUP); pinMode(BTN_POWER, INPUT_PULLUP); pinMode(BTN_NEXT, INPUT);
#endif
  prefs.begin("claude-disp", false);
  selected = prefs.getString("project", "");
  tft.init();
  tft.setRotation(SCREEN_ROTATION);
  pinMode(BACKLIGHT, OUTPUT); digitalWrite(BACKLIGHT, HIGH);
  touchSpi.begin(T_CLK, T_MISO, T_MOSI, T_CS);
  touch.begin(touchSpi);
  touch.setRotation(SCREEN_ROTATION);
  tft.fillScreen(C_BG);
  connectWifi();
}

uint32_t lastPoll = 0, lastActive = 0;
bool first = true, autoOff = false;
void loop() {
  uint32_t t = millis();
  Action a = readTouch();
#ifdef USE_BUTTONS
  if (a == NONE) a = readButtons();
#endif
  if (a != NONE) { lastActive = t; autoOff = false; }
  if (a == WAKE) setScreen(true);
  else if (a == POWER) setScreen(!screenOn);
  else if (a == PREV || a == NEXT) { stepProject(a == PREV ? -1 : 1); drawAll(); }

  if (first || t - lastPoll >= POLL_MS) {
    first = false; lastPoll = t;
    connectWifi();
    bool changed;
    if (WiFi.status() != WL_CONNECTED) { changed = raw.ok || raw.error != "Kein WLAN"; raw.ok = false; raw.error = "Kein WLAN"; lastBody = ""; }
    else changed = fetchStatus();
    if (changed && screenOn) drawAll();
    // Automatik: aus, wenn nichts läuft; wieder an, sobald Claude arbeitet oder auf dich wartet
    bool busy = raw.ok && (raw.state == "arbeitet" || raw.state == "wartet");
    if (busy || !raw.ok) lastActive = t;
    if (busy && autoOff && !screenOn) { autoOff = false; setScreen(true); }
    if (AUTO_OFF_MIN > 0 && screenOn && !busy && raw.ok && t - lastActive > AUTO_OFF_MIN * 60000UL) { autoOff = true; setScreen(false); }
  }
  updateLed(t);
  delay(20);
}
