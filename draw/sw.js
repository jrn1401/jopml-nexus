/* global __PRECACHE__ */
// Service Worker von Drawing Studio: App-Dateien vorab laden → startet und zeichnet auch offline.
// Daten (Supabase) werden nie gecacht. Die Vorab-Liste setzt der Build ein (vite.config.ts).
const VERSION = "ds-29be0dd13958";
const PRECACHE = ["./","apple-touch-icon.png","asset-path.js","assets/Assistant-Bold-gm-uSS1B.woff2","assets/Assistant-Medium-DrcxCXg3.woff2","assets/Assistant-Regular-DVxZuzxb.woff2","assets/Assistant-SemiBold-SCI4bEL9.woff2","assets/de-DE-XR44H4JA-DtOKqIUb.js","assets/index-B9GMeYLt.js","assets/index-CRkZLP4e.css","fonts/Assistant/Assistant-Bold.woff2","fonts/Assistant/Assistant-Medium.woff2","fonts/Assistant/Assistant-Regular.woff2","fonts/Assistant/Assistant-SemiBold.woff2","fonts/Cascadia/CascadiaCode-Regular.woff2","fonts/ComicShanns/ComicShanns-Regular-279a7b317d12eb88de06167bd672b4b4.woff2","fonts/ComicShanns/ComicShanns-Regular-6e066e8de2ac57ea9283adb9c24d7f0c.woff2","fonts/ComicShanns/ComicShanns-Regular-dc6a8806fa96795d7b3be5026f989a17.woff2","fonts/ComicShanns/ComicShanns-Regular-fcb0fc02dcbee4c9846b3e2508668039.woff2","fonts/Excalifont/Excalifont-Regular-349fac6ca4700ffec595a7150a0d1e1d.woff2","fonts/Excalifont/Excalifont-Regular-3f2c5db56cc93c5a6873b1361d730c16.woff2","fonts/Excalifont/Excalifont-Regular-41b173a47b57366892116a575a43e2b6.woff2","fonts/Excalifont/Excalifont-Regular-623ccf21b21ef6b3a0d87738f77eb071.woff2","fonts/Excalifont/Excalifont-Regular-a88b72a24fb54c9f94e3b5fdaa7481c9.woff2","fonts/Excalifont/Excalifont-Regular-b9dcf9d2e50a1eaf42fc664b50a3fd0d.woff2","fonts/Excalifont/Excalifont-Regular-be310b9bcd4f1a43f571c46df7809174.woff2","fonts/Liberation/LiberationSans-Regular.woff2","fonts/Lilita/Lilita-Regular-i7dPIFZ9Zz-WBtRtedDbYE98RXi4EwSsbg.woff2","fonts/Lilita/Lilita-Regular-i7dPIFZ9Zz-WBtRtedDbYEF8RXi4EwQ.woff2","fonts/Nunito/Nunito-Regular-XRXI3I6Li01BKofiOc5wtlZ2di8HDIkhdTA3j6zbXWjgevT5.woff2","fonts/Nunito/Nunito-Regular-XRXI3I6Li01BKofiOc5wtlZ2di8HDIkhdTQ3j6zbXWjgeg.woff2","fonts/Nunito/Nunito-Regular-XRXI3I6Li01BKofiOc5wtlZ2di8HDIkhdTk3j6zbXWjgevT5.woff2","fonts/Nunito/Nunito-Regular-XRXI3I6Li01BKofiOc5wtlZ2di8HDIkhdTo3j6zbXWjgevT5.woff2","fonts/Nunito/Nunito-Regular-XRXI3I6Li01BKofiOc5wtlZ2di8HDIkhdTs3j6zbXWjgevT5.woff2","fonts/Virgil/Virgil-Regular.woff2","icon-192.png","icon-512.png","icon-maskable-512.png","icon.svg","index.html","manifest.webmanifest"];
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
