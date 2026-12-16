import { assertEquals, assert } from "jsr:@std/assert@1";
import { autoModel, LEGAL_HINT } from "./autopick.ts";

Deno.test("kurze Frage → Lite", () => assertEquals(autoModel("Wie spät ist es in Tokio?").id, "gemini:gemini-flash-lite-latest"));
Deno.test("Planen/Rechnen/Code → GPT-OSS", () => {
  for (const q of ["Plane mein Event am 6. März mit Budget 2000 €", "Rechne den Break-even für 200 Gäste", "Warum wirft mein JavaScript eine Exception?"])
    assertEquals(autoModel(q).id, "groq:openai/gpt-oss-120b", q);
});
Deno.test("Texte → Flash", () => assertEquals(autoModel("Schreib mir eine Instagram-Caption für die Party").id, "gemini:gemini-flash-latest"));
Deno.test("Recht erkannt", () => {
  const a = autoModel("Brauche ich ein Impressum für meine Event-Website?");
  assert(a.legal); assertEquals(a.id, "gemini:gemini-flash-latest");
  assert(autoModel("Was steht in § 312g BGB zum Widerruf?").legal);
  assert(autoModel("Darf ein 16-Jähriger nach Mitternacht auf die Party? Jugendschutz").legal);
  assert(!autoModel("Wie wird das Wetter morgen?").legal);
  assert(LEGAL_HINT.includes("#/recht"));
});
Deno.test("lange Anfrage oder langer Verlauf → gründlich", () => {
  assertEquals(autoModel("x".repeat(1500)).id, "groq:openai/gpt-oss-120b");
  assertEquals(autoModel("Und jetzt?", { historyLen: 8 }).id, "groq:openai/gpt-oss-120b");
});
