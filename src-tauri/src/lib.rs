/// Desktop shell only. The remote web application receives no Tauri IPC
/// capabilities until a narrowly-scoped native operation is required.
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("UNIVIA desktop shell failed to start");
}
