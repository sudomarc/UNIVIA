//! Shell Windows UNIVIA.
//!
//! The desktop shell opens the same hosted first-run setup page as the web
//! application. The selected Cloud or Local mode is handled by that shared
//! onboarding flow. This client must not start a local SQLite server before
//! the user has selected a deployment mode.
//!
//! The remote webview receives no Tauri IPC capability. Native updater
//! configuration remains separate from the web application's permissions.

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .run(tauri::generate_context!())
        .expect("UNIVIA desktop shell failed to start");
}
