/* global __PRECACHE__ */
// Service Worker von Drawing Studio: App-Dateien vorab laden → startet und zeichnet auch offline.
// Daten (Supabase) werden nie gecacht. Die Vorab-Liste setzt der Build ein (vite.config.ts).
const VERSION = "ds-__VERSION__";
const PRECACHE = __PRECACHE__;
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("message", (e) => { if (e.data === "skipWaiting") self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("ds-") && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const scope = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scope.pathname)) return;
  const isPage = e.request.mode === "navigate" || url.pathname === scope.pathname || url.pathname.endsWith("/index.html");
  if (isPage) {
    // Seite: Netzwerk zuerst (Updates), offline aus dem Cache
    e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => { if (r.ok) { const c = r.clone(); caches.open(VERSION).then((x) => x.put("./", c)); } return r; })
      .catch(() => caches.match("./").then((m) => m || caches.match("index.html"))));
    return;
  }
  // Dateien mit Hash im Namen und Schriften: Cache zuerst
  e.respondWith(caches.match(e.request).then((m) => m || fetch(e.request).then((r) => {
    if (r.ok && (url.pathname.includes("/assets/") || url.pathname.includes("/fonts/"))) { const c = r.clone(); caches.open(VERSION).then((x) => x.put(e.request, c)); }
    return r;
  })));
});
