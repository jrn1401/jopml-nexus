// GitHub Pages kennt keine SPA-Routen: Tiefe Links ins Creator-Suite-Studio (studio/…) landen auf 404.html.
// Dieses Skript schickt sie als ?route=/pfad an studio/ zurück; das Studio stellt die Adresse wieder her (ADR-0012).
(function () {
  var base = "/jopml-nexus/studio/";
  var p = location.pathname;
  if (p.indexOf(base) !== 0 || p === base) return;
  var rest = "/" + p.slice(base.length);
  var q = new URLSearchParams(location.search);
  q.set("route", rest);
  location.replace(base + "?" + q.toString() + location.hash);
})();
