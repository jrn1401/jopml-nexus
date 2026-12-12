// Läuft vor der App: Excalidraw legt seine Schriften schon beim Laden an.
// Schriften kommen lokal aus ./fonts/ (kein CDN); die CSP blockiert Excalidraws CDN-Ersatzadresse.
window.EXCALIDRAW_ASSET_PATH = new URL("./", location.href).href;
