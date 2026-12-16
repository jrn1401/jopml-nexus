// Spenden-Knopf („Nexus unterstützen“): erscheint nur, wenn CONFIG.donateUrl eine https-Adresse ist.
import { h, icon } from "./ui.js";
import { CONFIG } from "../config.js";

export const donateUrl = () => (/^https:\/\/[^\s"'<>]+$/.test(CONFIG.donateUrl || "") ? CONFIG.donateUrl : null);

// Eintrag für Navigation/Seitenleiste
export function donateNavLink() {
  const u = donateUrl();
  return u ? h("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, icon("heart"), h("span.label", "Nexus unterstützen")) : null;
}
// Listeneintrag (Schnellzugriff)
export function donateListItem() {
  const u = donateUrl();
  return u ? h("a.list-item", { href: u, target: "_blank", rel: "noopener noreferrer" }, icon("heart"),
    h("div.li-main", h("div.li-title", "Nexus unterstützen"), h("div.li-sub", "Freiwillige Spende – Nexus bleibt kostenlos"))) : null;
}
