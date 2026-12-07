// Betrieb (Heim-PC): zeigt die per Push gemeldete Übersicht der Creator Suite (nur lesend, nur eigenes Konto per RLS).
import { sb, q } from "../lib/api.js";
import { h, icon, meter, fmtAgo, fmtNum, fmtPct, empty, stat } from "../lib/ui.js";

const STALE_MS = 5 * 60_000;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const pct = (a, b) => (num(a) !== null && num(b) ? (Number(a) / Number(b)) * 100 : null);
const gb = (mb) => (num(mb) === null ? "–" : (Number(mb) / 1024).toFixed(1).replace(".", ",") + " GB");
const dot = (ok) => h("span.dot", { class: ok === "ok" ? "ok" : ok === "warn" ? "idle" : "bad" });

export default async function betriebView() {
  const rows = await q(sb.from("nx_ops_snapshots").select("connection_id,fetched_at,ok,error,data"));
  if (!rows.length) return h("div", h("div.page-head", h("div", h("h1", "Betrieb"))),
    h("div.card", empty("server", "Noch keine Betriebsdaten", "Unter Verbindungen „Betrieb (Heim-PC)“ anlegen und den Push auf dem PC einschalten.")));
  return h("div", ...rows.map(card));
}

function card(r) {
  const o = r.data?.data ?? {};
  const age = Date.now() - new Date(r.fetched_at).getTime();
  const live = r.ok && age < STALE_MS;
  const name = r.data?.instance?.name ?? "Heim-PC";
  const res = o.resources ?? {}, gpu = res.gpu ?? null, eng = o.engine ?? {}, ts = o.tailscale ?? {}, dk = o.docker ?? {};
  const ram = pct(res.memoryUsedMb, res.memoryTotalMb), vram = gpu ? pct(gpu.memoryUsedMb, gpu.memoryTotalMb) : null;
  const svc = Array.isArray(o.services) ? o.services : [];
  const bad = svc.filter((s) => s.status !== "ok");
  const errs = Array.isArray(o.errors) ? o.errors : [];
  const users = Array.isArray(o.users) ? o.users : [];
  const procs = (Array.isArray(o.processes) ? o.processes : []).slice().sort((a, b) => (num(b.memoryMb) ?? 0) - (num(a.memoryMb) ?? 0)).slice(0, 10);

  return h("div.stack", { style: { gap: "16px" } },
    h("div.page-head", h("div", h("h1", `Betrieb · ${name}`),
      h("p", live ? `Live · zuletzt gemeldet ${fmtAgo(r.fetched_at)}` : `Keine frische Meldung (zuletzt ${fmtAgo(r.fetched_at)}) – PC aus, im Standby oder Push gestoppt`))),
    !live ? h("div.banner.bad", icon("alert"), h("div", r.error || "Der PC meldet sich nicht. Die angezeigten Werte sind veraltet.")) : null,
    bad.length ? h("div.banner.bad", icon("alert"), h("div", h("strong", "Achtung: "), bad.map((s) => `${s.name} (${s.detail})`).join(", "))) : null,
    h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 200px), 1fr))" } },
      stat("Engine", eng.version ? `v${eng.version}` : "–", { ic: "box", sub: eng.uptimeSeconds ? `läuft seit ${Math.round(eng.uptimeSeconds / 60)} Min.` : "" }),
      stat("Dienste", `${svc.length - bad.length} / ${svc.length}`, { ic: "check", sub: bad.length ? `${bad.length} mit Problem` : "alle ok" }),
      stat("Docker", Array.isArray(dk.containers) ? `${dk.containers.length} Container` : "–", { ic: "server", sub: dk.available === false ? "nicht verfügbar" : "" }),
      stat("Tailscale", ts.online ? "verbunden" : "getrennt", { ic: "link", sub: ts.peers != null ? `${ts.peers} Geräte` : "" }),
      stat("KI-Kosten Monat", o.costs ? `${fmtNum(o.costs.monthUsd)} $` : "–", { ic: "chart", sub: o.costs ? `${o.costs.calls} Aufrufe · ${o.costs.errorsLast24h} Fehler/24 h` : "" })),
    h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 340px), 1fr))" } },
      h("section.card", h("div.card-head", h("h3", "Dienste")), h("div.card-body.list", svc.map((s) =>
        h("div.list-item", dot(s.status), h("div.li-main", h("div.li-title", s.name), h("div.li-sub", s.detail ?? "")))))),
      h("section.card", h("div.card-head", h("h3", "Ressourcen")), h("div.card-body.stack", { style: { gap: "12px" } },
        row("RAM", `${gb(res.memoryUsedMb)} von ${gb(res.memoryTotalMb)}`, ram),
        gpu ? row(gpu.name ?? "GPU", `${gb(gpu.memoryUsedMb)} von ${gb(gpu.memoryTotalMb)} · Last ${fmtPct(gpu.utilizationPct)}`, vram) : h("div.faint", "Keine GPU gemeldet"),
        h("div.faint", { style: { fontSize: "12.5px" } }, `${res.cpuCores ?? "–"} CPU-Kerne · PC läuft seit ${res.uptimeHours ?? "–"} Std.`))),
      h("section.card", h("div.card-head", h("h3", "Docker")), h("div.card-body.list", (dk.containers ?? []).map((c) =>
        h("div.list-item", dot(/healthy|Up/.test(c.status) ? "ok" : "bad"), h("div.li-main", h("div.li-title", c.name), h("div.li-sub", c.status))))))),
    h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 340px), 1fr))" } },
      h("section.card", h("div.card-head", h("h3", "Letzte Meldungen")), h("div.card-body.list", errs.length ? errs.map((e) =>
        h("div.list-item", icon("info"), h("div.li-main", h("div.li-title", String(e.message ?? "").slice(0, 200)), h("div.li-sub", `${e.source ?? ""} · ${fmtAgo(e.at)}`)))) : [h("div.faint", "Keine")])),
      h("section.card", h("div.card-head", h("h3", "Nutzer")), h("div.card-body.list", users.length ? users.map((u) =>
        h("div.list-item", dot(u.suspended ? "bad" : "ok"), h("div.li-main", h("div.li-title", `${u.displayName ?? "?"} · ${u.role ?? ""}`),
          h("div.li-sub", [`${u.projects ?? 0} Projekte`, `${u.rendersLast7Days ?? 0} Renders/7 Tage`, `${fmtNum(u.costMonthUsd)} $ Monat`, u.suspended ? "gesperrt" : null].filter(Boolean).join(" · "))))) : [h("div.faint", "Keine")])),
      h("section.card", h("div.card-head", h("h3", "Größte Prozesse")), h("div.card-body.list", procs.map((p) =>
        h("div.list-item", icon("activity"), h("div.li-main", h("div.li-title", String(p.name ?? "")), h("div.li-sub", `${fmtNum(p.memoryMb)} MB`))))))));
}

function row(label, detail, p) {
  return h("div", h("div.row.between", { style: { fontSize: "12.5px" } }, h("span.muted", label, h("span.faint", ` · ${detail}`)), h("span", p === null ? "–" : fmtPct(p))), meter(p ?? 0, [70, 90]));
}
