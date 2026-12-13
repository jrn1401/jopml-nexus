// Kurze Einführung beim ersten Öffnen (4 Schritte, jederzeit überspringbar).
import { useState } from "react";
import { MousePointer2, PanelRight, PenLine, Bot } from "lucide-react";
import { setPrefs } from "../lib/prefs.ts";
import { isIPad, isTouch } from "../lib/platform.ts";
import { Button } from "./ui.tsx";

const STEPS = [
  { icon: <MousePointer2 size={22} />, title: "Werkzeuge links", text: "Stift, Formen, Pfeile, Text, Haftnotiz und Bild. Unter „Mehr“ findest du Raute, Dreieck, Doppelpfeil, Seiten und „Diagramm aus Text“." },
  { icon: <PanelRight size={22} />, title: "Eigenschaften rechts", text: "Farben und Strich stellst du in der Stil-Palette ein. Rechts: Position, Ebenen, Seiten, Ausrichten und Auto-Layout. Pfeile, die du von Form zu Form ziehst, bleiben verbunden." },
  { icon: <PenLine size={22} />, title: isIPad() || isTouch() ? "Apple Pencil" : "Stift & Tablet", text: "Mit dem Stift zeichnen, mit zwei Fingern zoomen und verschieben. Sobald ein Stift erkannt wird, zeichnet nur noch der Stift – der Handballen stört nicht." },
  { icon: <Bot size={22} />, title: "Speichern & Claude", text: "Alles speichert automatisch – auch offline – und synchronisiert mit Nexus. „Export › Für Claude kopieren“ liefert Claude die Zeichnung als verständliche Struktur." },
];

export function Onboarding() {
  const [i, setI] = useState(0);
  const done = () => setPrefs({ onboardingDone: true });
  const s = STEPS[i];
  return (
    <div className="ds-onb" role="dialog" aria-label="Einführung">
      <div className="ds-onb-icon">{s.icon}</div>
      <div className="ds-onb-text"><strong>{s.title}</strong><p>{s.text}</p></div>
      <div className="ds-onb-foot">
        <span className="ds-onb-dots" aria-label={`Schritt ${i + 1} von ${STEPS.length}`}>{STEPS.map((_, k) => <i key={k} className={k === i ? "is-on" : ""} />)}</span>
        <Button variant="ghost" onClick={done}>Überspringen</Button>
        {i < STEPS.length - 1 ? <Button variant="primary" onClick={() => setI(i + 1)}>Weiter</Button> : <Button variant="primary" onClick={done}>Los geht’s</Button>}
      </div>
    </div>
  );
}
