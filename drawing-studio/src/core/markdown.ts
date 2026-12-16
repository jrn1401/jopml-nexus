// Kleiner, sicherer Markdown-Renderer für Vault-Notizen (ohne Bibliothek).
// Zuerst wird ALLES HTML-maskiert, danach werden nur bekannte Muster in feste Tags umgewandelt.
// Links nur http(s)/mailto, [[Wikilinks]] und #Schlagwörter werden zu Knöpfen mit data-Attributen.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export interface RenderOpts {
  /** gibt es eine Notiz mit diesem Titel? (fehlende Links werden anders dargestellt) */
  exists?: (title: string) => boolean;
}

function inline(raw: string, o: RenderOpts): string {
  // Code zuerst herausnehmen, damit darin nichts umgewandelt wird
  const codes: string[] = [];
  let s = raw.replace(/`([^`]+)`/g, (_m, c: string) => { codes.push(`<code>${esc(c)}</code>`); return `\uE000${codes.length - 1}\uE000`; });
  s = esc(s);
  s = s.replace(/\[\[([^\]|#]{1,120})(?:#[^\]|]*)?(?:\|([^\]]{1,120}))?\]\]/g, (_m, t: string, alias?: string) => {
    const title = t.trim();
    const miss = o.exists && !o.exists(title) ? " is-missing" : "";
    return `<button type="button" class="md-wikilink${miss}" data-wikilink="${title}">${alias ?? title}</button>`;
  });
  s = s.replace(/\[([^\]]{1,200})\]\(((?:https?:\/\/|mailto:)[^\s)]{1,500})\)/g, (_m, text: string, url: string) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`);
  s = s.replace(/(^|[\s(])((?:https?:\/\/)[^\s<)]{3,500})/g, (_m, pre: string, url: string) => `${pre}<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>").replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(/==([^=]+)==/g, "<mark>$1</mark>");
  s = s.replace(/(^|\s)#([\p{L}\d_-]{2,30})/gu, (_m, pre: string, tag: string) => `${pre}<button type="button" class="md-tag" data-tag="${tag.toLowerCase()}">#${tag}</button>`);
  return s.replace(/\uE000(\d+)\uE000/g, (_m, i: string) => codes[Number(i)]);
}

export function renderMarkdown(md: string, o: RenderOpts = {}): string {
  const lines = md.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  let para: string[] = [];
  let code: string[] | null = null;
  const flushPara = () => { if (para.length) { out.push(`<p>${para.map((l) => inline(l, o)).join("<br>")}</p>`); para = []; } };
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of lines) {
    if (code) {
      if (/^```/.test(line)) { out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`); code = null; } else code.push(line);
      continue;
    }
    if (/^```/.test(line)) { flushPara(); closeList(); code = []; continue; }
    const h = line.match(/^(#{1,4})\s+(.+)$/);
    const task = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/);
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const quote = line.match(/^>\s?(.*)$/);
    if (h) { flushPara(); closeList(); out.push(`<h${h[1].length + 1}>${inline(h[2], o)}</h${h[1].length + 1}>`); }
    else if (task) { flushPara(); if (list !== "ul") { closeList(); out.push("<ul>"); list = "ul"; } out.push(`<li class="md-task${task[1] !== " " ? " is-done" : ""}"><input type="checkbox" disabled${task[1] !== " " ? " checked" : ""}> ${inline(task[2], o)}</li>`); }
    else if (ul) { flushPara(); if (list !== "ul") { closeList(); out.push("<ul>"); list = "ul"; } out.push(`<li>${inline(ul[1], o)}</li>`); }
    else if (ol) { flushPara(); if (list !== "ol") { closeList(); out.push("<ol>"); list = "ol"; } out.push(`<li>${inline(ol[1], o)}</li>`); }
    else if (quote) { flushPara(); closeList(); out.push(`<blockquote>${inline(quote[1], o)}</blockquote>`); }
    else if (/^\s*(---|\*\*\*)\s*$/.test(line)) { flushPara(); closeList(); out.push("<hr>"); }
    else if (!line.trim()) { flushPara(); closeList(); }
    else { closeList(); para.push(line); }
  }
  if (code) out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
  flushPara(); closeList();
  return out.join("");
}

/** Text vor dem Cursor endet auf „[[abc“ → Suchtext für Wikilink-Vorschläge, sonst null. */
export function wikilinkQuery(textBeforeCursor: string): string | null {
  const m = textBeforeCursor.match(/\[\[([^\]\n[]{0,60})$/);
  return m ? m[1] : null;
}
