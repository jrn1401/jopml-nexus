// Öffentliche Konfiguration. Der anon-Schlüssel ist bewusst öffentlich (er gibt ohne Admin-Anmeldung
// dank RLS keinerlei Control-Center-Daten frei). Geheime Schlüssel gehören NIE hierher.
export const CONFIG = {
  appName: "JOPML Nexus",
  supabaseUrl: "https://qeomooxbfpwvcprvmows.supabase.co",
  supabaseKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFlb21vb3hiZnB3dmNwcnZtb3dzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwMzYyNjAsImV4cCI6MjEwODYxMjI2MH0.zMz_jQZKvLJlBrRFaZgGGdd_drllyoEyjTS7cnzGDGE",
  // Öffentliche Google-Client-ID (keine geheime Angabe) – für den Google-Anmeldeknopf
  googleClientId: "1074605193535-edplvmfud08vo1lebb2vb82s64r9m4aq.apps.googleusercontent.com",
  // Weitere Anmeldewege, die in Supabase › Authentication › Providers eingerichtet sind (z. B. ["github", "discord"]).
  // E-Mail-Link funktioniert immer und braucht keinen Eintrag.
  loginProviders: [],
  // Spenden-Link (Ko-fi, PayPal.me o. Ä.). Leer = kein Spenden-Knopf. Nur https-Adressen werden angezeigt.
  donateUrl: "",
  pollSeconds: 60,
  version: "2.0.0",
};
