//! Shell Windows UNIVIA local-first.
//!
//! Démarre le sidecar serveur local (`univia-local-server`, Node SEA) avec le
//! dossier de données de l'école, puis affiche l'interface bundlée
//! (`desktop/ui`), qui parle au sidecar sur 127.0.0.1:47821. Les autres
//! postes de l'école utilisent leur navigateur sur le réseau local (TLS).
//! Aucun contenu distant ne reçoit de capacité IPC.
//!
//! Auto-update : plugin updater Tauri, manifeste signé obligatoire
//! (voir tauri.conf.json > plugins.updater ; clé publique à renseigner par
//! Patrick, clé privée jamais dans le dépôt).

use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;
use tauri::Manager;
use tauri_plugin_shell::ShellExt;

fn wait_for_server(port: u16, tries: u32) -> bool {
    for _ in 0..tries {
        if let Ok(mut stream) = TcpStream::connect(("127.0.0.1", port)) {
            let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
            let _ = stream.write_all(
                b"GET /.well-known/univia/health HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n",
            );
            let mut buf = [0u8; 64];
            if let Ok(n) = stream.read(&mut buf) {
                if n > 0 && buf[..n].starts_with(b"HTTP/") {
                    return true;
                }
            }
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    false
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            // Données de l'école : %APPDATA%\com.carbone.univia\
            // Survivent aux mises à jour et à la désinstallation (voir guide).
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("dossier de données UNIVIA introuvable");
            std::fs::create_dir_all(&data_dir).ok();

            // La configuration de l'école (école, licence, TLS, cloud) est
            // fournie par variables d'environnement du service / fichier de
            // configuration installé par l'installateur ; le shell ne contient
            // aucun secret. En l'absence de TLS, le sidecar n'écoute que
            // 127.0.0.1 (poste serveur seul) : le LAN exige le certificat.
            let mut command = app
                .shell()
                .sidecar("univia-local-server")
                .expect("sidecar univia-local-server introuvable dans l'installeur")
                .env("UNIVIA_LOCAL_DATA_DIR", data_dir.to_string_lossy().to_string())
                .env("UNIVIA_LOCAL_PORT", "47821")
                .env("UNIVIA_SIDECAR", "1");
            for key in [
                "UNIVIA_SCHOOL_ID",
                "UNIVIA_SCHOOL_NAME",
                "UNIVIA_TLS_CERT_FILE",
                "UNIVIA_TLS_KEY_FILE",
                "UNIVIA_SETUP_TOKEN",
                "UNIVIA_LICENSE_STATE",
                "UNIVIA_CLOUD_SYNC_URL",
                "UNIVIA_CLOUD_SCHOOL_TOKEN",
                "UNIVIA_CORS_ORIGINS",
                "UNIVIA_ADMIN_USERNAME",
                "UNIVIA_ADMIN_PASSWORD",
            ] {
                if let Ok(value) = std::env::var(key) {
                    command = command.env(key, value);
                }
            }
            if std::env::var("UNIVIA_TLS_CERT_FILE").is_err() {
                command = command.env("UNIVIA_ALLOW_INSECURE_LOOPBACK", "1");
            }
            let (_rx, _child) = command
                .spawn()
                .expect("démarrage du serveur local UNIVIA impossible");

            // Démarrage natif : le splash est déjà à l'écran, la fenêtre
            // principale n'apparaît qu'une fois le serveur local prêt,
            // sans flash blanc ni fenêtre vide.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                if !wait_for_server(47821, 60) {
                    eprintln!("Le serveur local UNIVIA n'a pas répondu sur le port 47821.");
                }
                if let Some(main) = handle.get_webview_window("main") {
                    let _ = main.show();
                    let _ = main.set_focus();
                }
                if let Some(splash) = handle.get_webview_window("splash") {
                    let _ = splash.close();
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("UNIVIA desktop shell failed to start");
}
