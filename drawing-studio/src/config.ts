// Öffentliche Konfiguration (wie config.js von Nexus). Der anon-Schlüssel ist bewusst öffentlich:
// ohne Anmeldung gibt er dank Row Level Security keine Zeichnungen frei.
export const CONFIG = {
  supabaseUrl: "https://qeomooxbfpwvcprvmows.supabase.co",
  supabaseKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFlb21vb3hiZnB3dmNwcnZtb3dzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwMzYyNjAsImV4cCI6MjEwODYxMjI2MH0.zMz_jQZKvLJlBrRFaZgGGdd_drllyoEyjTS7cnzGDGE",
  /** gleicher Schlüssel wie Nexus → eine Anmeldung gilt für beide (gleiche Herkunft) */
  authStorageKey: "cc-auth",
  nexusUrl: "../",
  webUrl: "https://jrn1401.github.io/jopml-nexus/draw/",
  releasesApi: "https://api.github.com/repos/jrn1401/jopml-nexus/releases?per_page=10",
  version: "1.0.0",
};
