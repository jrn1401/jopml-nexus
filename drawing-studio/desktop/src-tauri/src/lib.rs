//! Nexus Drawing Studio – Desktop-Hülle (Tauri v2).
//! Die App selbst ist der Web-Build (dist-desktop), lokal eingebettet: kein Dev-Server, kein Netz nötig.
//! Netz wird nur für den Abgleich mit Nexus (Supabase) und die Update-Prüfung (GitHub) verwendet.

use std::path::Path;
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};

/// Größte Datei, die per Doppelklick geöffnet wird (wie die Inhaltsgrenze der App)
const MAX_BYTES: u64 = 12 * 1024 * 1024;

#[derive(Clone, serde::Serialize)]
struct OpenedFile {
    name: String,
    content: String,
}

/// Beim Start übergebene Dateien (Doppelklick auf .nexusdraw), bis das Fenster sie abholt
struct Pending(Mutex<Vec<OpenedFile>>);

/// Liest nur .nexusdraw-/.excalidraw-/.json-Dateien bis 12 MB aus den Startargumenten.
/// Die Web-Oberfläche erhält so den Inhalt, ohne allgemeine Leserechte auf das Dateisystem.
fn files_from_args<I: IntoIterator<Item = String>>(args: I) -> Vec<OpenedFile> {
    args.into_iter()
        .skip(1)
        .filter_map(|a| {
            let p = Path::new(&a);
            let ext = p.extension()?.to_str()?.to_ascii_lowercase();
            if !matches!(ext.as_str(), "nexusdraw" | "excalidraw" | "json") {
                return None;
            }
            let meta = std::fs::metadata(p).ok()?;
            if !meta.is_file() || meta.len() > MAX_BYTES {
                return None;
            }
            let content = std::fs::read_to_string(p).ok()?;
            let name = p.file_name()?.to_string_lossy().into_owned();
            Some(OpenedFile { name, content })
        })
        .collect()
}

#[tauri::command]
fn take_open_files(state: State<'_, Pending>) -> Vec<OpenedFile> {
    std::mem::take(&mut *state.0.lock().unwrap_or_else(|e| e.into_inner()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Zweiter Start (z. B. Doppelklick auf eine weitere Datei): offenes Fenster nach vorn, Datei übergeben
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let files = files_from_args(args);
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            if !files.is_empty() {
                let _ = app.emit("nexus-open-files", files);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Pending(Mutex::new(files_from_args(std::env::args()))))
        .invoke_handler(tauri::generate_handler![take_open_files])
        .run(tauri::generate_context!())
        .expect("Nexus Drawing Studio konnte nicht gestartet werden");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nimmt_nur_passende_dateien() {
        let dir = std::env::temp_dir().join("nds-test");
        std::fs::create_dir_all(&dir).unwrap();
        let ok = dir.join("plan.nexusdraw");
        let bad = dir.join("virus.exe");
        std::fs::write(&ok, "{\"type\":\"nexus-drawing\"}").unwrap();
        std::fs::write(&bad, "x").unwrap();
        let args = vec!["app".to_string(), ok.to_string_lossy().into(), bad.to_string_lossy().into(), "--flag".into()];
        let files = files_from_args(args);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].name, "plan.nexusdraw");
        assert!(files[0].content.contains("nexus-drawing"));
    }
}
