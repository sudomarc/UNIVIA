//! Shell Windows UNIVIA avec provisioning local explicite.
//!
//! La page distante n'obtient qu'une commande native étroitement limitée :
//! créer une seule installation locale pour l'école dont la licence signée
//! est vérifiée par le sidecar. Elle ne peut ni exécuter de commandes libres,
//! ni lire des fichiers, ni choisir un chemin exécutable.

const LOCAL_PORT: &str = "47821";
const SETUP_ORIGIN: &str = "https://univiaschool.vercel.app";
const REVOCATION_LIST_URL: &str = "https://univiaschool.vercel.app/api/license/revocation";

use serde::{Deserialize, Serialize};
use std::{
    fs::{self, OpenOptions},
    net::{TcpStream, ToSocketAddrs},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalInstallConfig {
    school_id: String,
    school_name: String,
    license_token: String,
    revocation_list_token: Option<String>,
    setup_token: String,
    installation_id: String,
    host: String,
    pfx_file: String,
    pfx_passphrase: String,
    ca_file: String,
    #[serde(default)]
    admin_bootstrap_pending: bool,
    #[serde(default)]
    firewall_configured: bool,
    #[serde(default)]
    cloud_sync_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    data_directory: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TlsProvisionResult {
    host: String,
    computer_name: String,
    pfx_file: String,
    pfx_passphrase: String,
    ca_file: String,
    setup_token: String,
    installation_id: String,
    firewall_configured: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalProvisionResponse {
    base_url: String,
    installation_id: String,
    setup_token: String,
    ca_certificate_url: String,
    firewall_configured: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeploymentSelection {
    mode: String,
    profile: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OfflineBootstrap {
    revocation_list_token: Option<String>,
    school_id: Option<String>,
    mode: Option<String>,
    profile: Option<String>,
    local_server_listening: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SourceMigrationRecord {
    school_id: String,
    from_mode: String,
    to_mode: String,
    manifest_sha256: String,
    backup_verified: bool,
    recorded_at_unix: u64,
}

fn data_directory(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|_| "app_data_unavailable".to_string())
}

fn local_install_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_directory(app)?.join("local-server").join("install.json"))
}

fn selection_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_directory(app)?.join("deployment-selection.json"))
}

fn read_local_install(app: &AppHandle) -> Result<Option<LocalInstallConfig>, String> {
    let path = local_install_path(app)?;
    if !path.exists() {
        return Ok(None);
    }
    let bytes = fs::read(path).map_err(|_| "local_install_config_unreadable".to_string())?;
    serde_json::from_slice(&bytes)
        .map(Some)
        .map_err(|_| "local_install_config_invalid".to_string())
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let parent = path.parent().ok_or_else(|| "config_path_invalid".to_string())?;
    fs::create_dir_all(parent).map_err(|_| "config_directory_unavailable".to_string())?;
    let bytes = serde_json::to_vec_pretty(value).map_err(|_| "config_serialize_failed".to_string())?;
    let temporary = path.with_extension("tmp");
    fs::write(&temporary, bytes).map_err(|_| "config_write_failed".to_string())?;
    fs::rename(temporary, path).map_err(|_| "config_commit_failed".to_string())
}

fn is_valid_school_id(value: &str) -> bool {
    (2..=128).contains(&value.len())
        && value
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || "._:-".contains(character))
}


fn is_valid_dns_name(value: &str) -> bool {
    if value.len() < 3 || value.len() > 253 || value.ends_with('.') {
        return false;
    }
    value.split('.').all(|label| {
        !label.is_empty()
            && label.len() <= 63
            && label.chars().all(|character| character.is_ascii_alphanumeric() || character == '-')
            && label.chars().next().is_some_and(|character| character.is_ascii_alphanumeric())
            && label.chars().last().is_some_and(|character| character.is_ascii_alphanumeric())
    }) && value.split('.').any(|label| !label.chars().all(|character| character.is_ascii_digit()))
}

fn is_valid_username(value: &str) -> bool {
    (3..=64).contains(&value.len())
        && value
            .chars()
            .all(|character| character.is_ascii_lowercase() || character.is_ascii_digit() || "._-".contains(character))
}

fn server_is_listening() -> bool {
    TcpStream::connect(("127.0.0.1", 47821)).is_ok()
}

fn verify_license_with_sidecar(
    app: &AppHandle,
    school_id: &str,
    license_token: &str,
    revocation_list_token: Option<&str>,
) -> Result<(), String> {
    let executable = sidecar_path(app)?;
    let mut command = Command::new(executable);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .env("UNIVIA_VERIFY_LICENSE_ONLY", "1")
        .env("UNIVIA_SCHOOL_ID", school_id)
        .env("UNIVIA_LICENSE_TOKEN", license_token)
        .env(
            "UNIVIA_REVOCATION_LIST_TOKEN",
            revocation_list_token.unwrap_or(""),
        );

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let status = command
        .status()
        .map_err(|_| "license_verification_unavailable".to_string())?;
    if !status.success() {
        return Err("license_invalid".to_string());
    }
    Ok(())
}

fn sidecar_path(app: &AppHandle) -> Result<PathBuf, String> {
    let path = app
        .path()
        .resource_dir()
        .map_err(|_| "resource_directory_unavailable".to_string())?
        .join("univia-local-server.exe");
    if !path.is_file() {
        return Err("local_server_package_missing".to_string());
    }
    Ok(path)
}

fn start_local_server(
    app: &AppHandle,
    config: &LocalInstallConfig,
    initial_admin: Option<(&str, &str)>,
) -> Result<u32, String> {
    if server_is_listening() {
        return Err("local_port_already_in_use".to_string());
    }

    let executable = sidecar_path(app)?;
    let ui_file = app
        .path()
        .resource_dir()
        .map_err(|_| "resource_directory_unavailable".to_string())?
        .join("ui")
        .join("index.html");
    if !ui_file.is_file() {
        return Err("local_server_ui_package_missing".to_string());
    }
    // Reuse the historical app_data_dir/univia.sqlite path. Older Tauri
    // builds stored the school's database directly in %APPDATA%\com.carbone.univia.
    // LocalEventStore verifies the embedded school_id before opening it.
    let data_dir = data_directory(app)?;
    fs::create_dir_all(&data_dir).map_err(|_| "local_data_directory_unavailable".to_string())?;

    let log_path = data_dir.join("server-runtime.log");
    let log_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|_| "local_server_log_unavailable".to_string())?;
    let stdout = log_file
        .try_clone()
        .map_err(|_| "local_server_log_unavailable".to_string())?;

    let mut command = Command::new(executable);
    command
        .stdin(Stdio::null())
        .env("UNIVIA_SIDECAR", "1")
        .env("UNIVIA_LOCAL_DATA_DIR", &data_dir)
        .env("UNIVIA_LOCAL_UI_FILE", &ui_file)
        .env("UNIVIA_SCHOOL_ID", &config.school_id)
        .env("UNIVIA_SCHOOL_NAME", &config.school_name)
        .env("UNIVIA_INSTALLATION_ID", &config.installation_id)
        .env("UNIVIA_LOCAL_PORT", LOCAL_PORT)
        .env("UNIVIA_TLS_PFX_FILE", &config.pfx_file)
        .env("UNIVIA_TLS_PFX_PASSPHRASE", &config.pfx_passphrase)
        .env("UNIVIA_TLS_CA_FILE", &config.ca_file)
        .env("UNIVIA_SETUP_TOKEN", &config.setup_token)
        .env("UNIVIA_CORS_ORIGINS", SETUP_ORIGIN)
        .env("UNIVIA_LICENSE_TOKEN", &config.license_token)
        .env("UNIVIA_REVOCATION_LIST_TOKEN", config.revocation_list_token.as_deref().unwrap_or(""))
        .env("UNIVIA_REVOCATION_LIST_URL", REVOCATION_LIST_URL)
        .env(
            "UNIVIA_CLOUD_SCHOOL_TOKEN",
            config.cloud_sync_token.as_deref().unwrap_or(""),
        )
        .stdout(Stdio::from(stdout))
        .stderr(Stdio::from(log_file));

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    if let Some((username, password)) = initial_admin {
        command
            .env("UNIVIA_ADMIN_USERNAME", username)
            .env("UNIVIA_ADMIN_PASSWORD", password);
    }

    let child = command.spawn().map_err(|_| "local_server_start_failed".to_string())?;
    let pid = child.id();
    drop(child);

    let deadline = Instant::now() + Duration::from_secs(20);
    while Instant::now() < deadline {
        if server_is_listening() {
            return Ok(pid);
        }
        thread::sleep(Duration::from_millis(250));
    }
    Err("local_server_start_timeout".to_string())
}

fn provision_local_tls(app: &AppHandle, data_dir: &Path, host_name: &str) -> Result<TlsProvisionResult, String> {
    let script = app
        .path()
        .resource_dir()
        .map_err(|_| "resource_directory_unavailable".to_string())?
        .join("provision-local-tls.ps1");
    if !script.is_file() {
        return Err("local_tls_provisioner_missing".to_string());
    }

    let mut command = Command::new("powershell.exe");
    command
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(script)
        .arg("-DataDirectory")
        .arg(data_dir)
        .arg("-HostName")
        .arg(host_name);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let output = command
        .output()
        .map_err(|_| "local_tls_provisioning_failed".to_string())?;
    if !output.status.success() {
        // Keep PowerShell output out of the UI: it may contain machine details.
        return Err("local_tls_provisioning_failed".to_string());
    }
    serde_json::from_slice(&output.stdout)
        .map_err(|_| "local_tls_provisioning_invalid".to_string())
}

fn provision_response(config: &LocalInstallConfig, firewall_configured: bool) -> LocalProvisionResponse {
    let base_url = format!("https://{}:{}", config.host, LOCAL_PORT);
    LocalProvisionResponse {
        ca_certificate_url: format!("{}/.well-known/univia/ca.cer", base_url),
        base_url,
        installation_id: config.installation_id.clone(),
        setup_token: config.setup_token.clone(),
        firewall_configured,
    }
}

fn source_migration_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_directory(app)?.join("source-migration.json"))
}

fn read_source_migration(app: &AppHandle) -> Option<SourceMigrationRecord> {
    let bytes = fs::read(source_migration_path(app).ok()?).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}

/// Bootstrap du shell hors ligne bundlé : liste de révocation déjà
/// vérifiée lors du provisioning et sélection persistée. Aucun secret
/// métier n'est exposé (le jeton de révocation est public et signé).
#[tauri::command]
fn get_offline_bootstrap(app: AppHandle) -> Result<OfflineBootstrap, String> {
    let install = read_local_install(&app)?;
    let selection = selection_path(&app)
        .ok()
        .and_then(|path| fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice::<DeploymentSelection>(&bytes).ok());
    Ok(OfflineBootstrap {
        revocation_list_token: install
            .as_ref()
            .and_then(|config| config.revocation_list_token.clone()),
        school_id: install.map(|config| config.school_id),
        mode: selection.as_ref().map(|value| value.mode.clone()),
        profile: selection.and_then(|value| value.profile),
        local_server_listening: server_is_listening(),
    })
}

/// Migration explicite entre sources de vérité (#639) : enregistre la
/// preuve (manifeste SHA-256 + sauvegarde vérifiée) qui seule autorise
/// ensuite un changement de mode. Jamais automatique, jamais sur panne
/// réseau. L'enregistrement expire après 7 jours.
#[tauri::command]
fn record_source_migration(
    app: AppHandle,
    school_id: String,
    from_mode: String,
    to_mode: String,
    manifest_sha256: String,
    backup_verified: bool,
) -> Result<(), String> {
    if !is_valid_school_id(&school_id)
        || !["cloud", "local"].contains(&from_mode.as_str())
        || !["cloud", "local"].contains(&to_mode.as_str())
        || from_mode == to_mode
        || manifest_sha256.len() != 64
        || !manifest_sha256.chars().all(|c| c.is_ascii_hexdigit())
        || !backup_verified
    {
        return Err("source_migration_invalid".to_string());
    }
    if let Some(install) = read_local_install(&app)? {
        if install.school_id != school_id {
            return Err("source_migration_school_mismatch".to_string());
        }
    }
    let record = SourceMigrationRecord {
        school_id,
        from_mode,
        to_mode,
        manifest_sha256: manifest_sha256.to_lowercase(),
        backup_verified,
        recorded_at_unix: now_unix(),
    };
    write_json(&source_migration_path(&app)?, &record)
}

/// Démarrage autonome Windows (#639) : tâche système au boot, sans
/// session utilisateur. Déclenché uniquement par un clic explicite ;
/// l'élévation administrateur est demandée par Windows (UAC).
#[tauri::command]
fn register_autonomous_startup(app: AppHandle) -> Result<(), String> {
    if !cfg!(target_os = "windows") {
        return Err("autonomous_startup_windows_only".to_string());
    }
    let install = read_local_install(&app)?
        .ok_or_else(|| "local_install_required".to_string())?;
    let selection_bytes = fs::read(selection_path(&app)?)
        .map_err(|_| "choose_local_this_computer_first".to_string())?;
    let selection: DeploymentSelection = serde_json::from_slice(&selection_bytes)
        .map_err(|_| "deployment_selection_invalid".to_string())?;
    if selection.mode != "local" || selection.profile.as_deref() != Some("this_computer") {
        return Err("choose_local_this_computer_first".to_string());
    }
    let _ = install;
    let resource_dir = app
        .path()
        .resource_dir()
        .map_err(|_| "resource_directory_unavailable".to_string())?;
    let script = resource_dir.join("install-univia-service.ps1");
    if !script.is_file() {
        return Err("autonomous_startup_script_missing".to_string());
    }
    let config_path = local_install_path(&app)?;
    let executable = sidecar_path(&app)?;
    let ui_file = resource_dir.join("ui").join("index.html");
    let arguments = format!(
        "-NoProfile -ExecutionPolicy Bypass -File \"{}\" -InstallDirectory \"{}\" -ConfigPath \"{}\" -ExecutablePath \"{}\" -UiFile \"{}\"",
        script.display(),
        resource_dir.display(),
        config_path.display(),
        executable.display(),
        ui_file.display()
    );
    let mut command = Command::new("powershell.exe");
    command.args([
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        &format!(
            "Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList '{}'",
            arguments.replace('\'', "''")
        ),
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let status = command
        .status()
        .map_err(|_| "autonomous_startup_failed".to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("autonomous_startup_failed".to_string())
    }
}

#[tauri::command]
fn set_deployment_mode(
    app: AppHandle,
    mode: String,
    local_profile: Option<String>,
) -> Result<(), String> {
    if mode != "cloud" && mode != "local" {
        return Err("deployment_mode_invalid".to_string());
    }
    if mode == "cloud" && local_profile.is_some() {
        return Err("deployment_profile_invalid".to_string());
    }
    if mode == "local"
        && local_profile.as_deref() != Some("this_computer")
        && local_profile.as_deref() != Some("dedicated_server")
    {
        return Err("deployment_profile_required".to_string());
    }

    // A configured local data source is never silently replaced by Cloud or
    // by another server. An explicit backup/verified migration is required.
    let legacy_database_exists = data_directory(&app)?.join("univia.sqlite").is_file();
    let installation_config_exists = read_local_install(&app)?.is_some();
    if (legacy_database_exists || installation_config_exists)
        && !(mode == "local" && local_profile.as_deref() == Some("this_computer"))
    {
        // Seule une migration explicite, sauvegardée et vérifiée,
        // enregistrée il y a moins de 7 jours pour ce mode cible et
        // cette école, autorise le changement de source de vérité.
        let install_school = read_local_install(&app)?.map(|config| config.school_id);
        let migration_authorized = read_source_migration(&app).is_some_and(|record| {
            record.to_mode == mode
                && record.backup_verified
                && now_unix().saturating_sub(record.recorded_at_unix) <= 7 * 24 * 60 * 60
                && install_school
                    .as_ref()
                    .is_none_or(|school| school == &record.school_id)
        });
        if !migration_authorized {
            return Err("local_data_migration_required".to_string());
        }
    }

    let selection = DeploymentSelection {
        mode,
        profile: local_profile,
    };
    write_json(&selection_path(&app)?, &selection)
}

#[tauri::command]
fn provision_local_server(
    app: AppHandle,
    school_id: String,
    school_name: String,
    license_token: String,
    admin_username: String,
    admin_password: String,
    host_name: String,
    revocation_list_token: Option<String>,
    cloud_sync_token: Option<String>,
) -> Result<LocalProvisionResponse, String> {
    if !cfg!(target_os = "windows") {
        return Err("local_provisioning_windows_only".to_string());
    }
    if !is_valid_school_id(&school_id)
        || school_name.trim().len() < 2
        || school_name.len() > 200
        || !is_valid_username(&admin_username)
        || !is_valid_dns_name(&host_name)
        || admin_password.len() < 10
        || admin_password.len() > 200
        || license_token.is_empty()
        || license_token.len() > 4096
        || revocation_list_token.as_ref().is_some_and(|token| token.len() > 262144)
        || cloud_sync_token.as_ref().is_some_and(|token| {
            !token.starts_with("univia_sync_") || token.len() != 72
        })
    {
        return Err("local_provision_input_invalid".to_string());
    }

    verify_license_with_sidecar(
        &app,
        &school_id,
        &license_token,
        revocation_list_token.as_deref(),
    )?;

    let selection_file = selection_path(&app)?;
    let selection_bytes = fs::read(&selection_file).map_err(|_| "choose_local_this_computer_first".to_string())?;
    let selection: DeploymentSelection = serde_json::from_slice(&selection_bytes)
        .map_err(|_| "deployment_selection_invalid".to_string())?;
    if selection.mode != "local" || selection.profile.as_deref() != Some("this_computer") {
        return Err("choose_local_this_computer_first".to_string());
    }

    let install_path = local_install_path(&app)?;
    if install_path.exists() {
        let mut existing = read_local_install(&app)?
            .ok_or_else(|| "local_install_config_invalid".to_string())?;
        if existing.school_id != school_id {
            return Err("another_school_already_installed".to_string());
        }
        if existing.license_token != license_token
            || existing.revocation_list_token != revocation_list_token
            || (cloud_sync_token.is_some() && existing.cloud_sync_token != cloud_sync_token)
        {
            if server_is_listening() {
                return Err("local_server_restart_required_for_license_update".to_string());
            }
            existing.license_token = license_token;
            existing.revocation_list_token = revocation_list_token;
            if cloud_sync_token.is_some() {
                existing.cloud_sync_token = cloud_sync_token;
            }
        }

        if server_is_listening() {
            // A previous start may have created the first Direction account
            // before the process/config write completed. The setup verifies
            // that account with LocalAuth before it can proceed.
            existing.admin_bootstrap_pending = false;
            let _ = write_json(&install_path, &existing);
            return Ok(provision_response(&existing, existing.firewall_configured));
        }

        // If the first start failed, retry with the password now supplied by
        // the user. LocalAuth only creates the bootstrap user if none exists.
        existing.admin_bootstrap_pending = true;
        write_json(&install_path, &existing)?;
        start_local_server(&app, &existing, Some((&admin_username, &admin_password)))?;
        existing.admin_bootstrap_pending = false;
        write_json(&install_path, &existing)?;
        return Ok(provision_response(&existing, false));
    }

    if server_is_listening() {
        return Err("local_port_already_in_use".to_string());
    }
    let data_dir = install_path
        .parent()
        .ok_or_else(|| "local_data_path_invalid".to_string())?;
    fs::create_dir_all(data_dir).map_err(|_| "local_data_directory_unavailable".to_string())?;
    let tls = provision_local_tls(&app, data_dir, &host_name)?;

    let config = LocalInstallConfig {
        school_id,
        school_name: school_name.trim().to_string(),
        license_token,
        revocation_list_token,
        setup_token: tls.setup_token,
        installation_id: tls.installation_id,
        host: tls.host,
        pfx_file: tls.pfx_file,
        pfx_passphrase: tls.pfx_passphrase,
        ca_file: tls.ca_file,
        admin_bootstrap_pending: true,
        firewall_configured: tls.firewall_configured,
        cloud_sync_token,
        data_directory: Some(data_directory(&app)?.to_string_lossy().to_string()),
    };
    write_json(&install_path, &config)?;

    match start_local_server(&app, &config, Some((&admin_username, &admin_password))) {
        Ok(_) => {
            let mut completed = config.clone();
            completed.admin_bootstrap_pending = false;
            write_json(&install_path, &completed)?;
            Ok(provision_response(&completed, completed.firewall_configured))
        },
        // Keep config and TLS material after a transient boot failure. A retry
        // can safely start the same installation; LocalAuth bootstraps only
        // when the local user table is empty.
        Err(error) => Err(error)
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            set_deployment_mode,
            provision_local_server,
            get_offline_bootstrap,
            record_source_migration,
            register_autonomous_startup
        ])
        .setup(|app| {
            // Only a persisted Local / this-computer deployment starts SQLite.
            // A Cloud or dedicated-server client never launches a local DB.
            // Shell hors ligne complet (#639) : si le setup hébergé est
            // injoignable, basculer vers le parcours bundlé équivalent.
            // Le mode Cloud n'y est jamais simulé et aucune source de
            // vérité ne change automatiquement.
            {
                let handle = app.handle().clone();
                thread::spawn(move || {
                    let reachable = "univiaschool.vercel.app:443"
                        .to_socket_addrs()
                        .ok()
                        .and_then(|mut addresses| addresses.next())
                        .is_some_and(|address| {
                            TcpStream::connect_timeout(&address, Duration::from_secs(3)).is_ok()
                        });
                    if !reachable {
                        if let Ok(resource_dir) = handle.path().resource_dir() {
                            let offline = resource_dir.join("ui").join("offline.html");
                            if offline.is_file() {
                                if let Some(window) = handle.get_webview_window("main") {
                                    let url = format!(
                                        "file:///{}",
                                        offline
                                            .to_string_lossy()
                                            .replace('\\', "/")
                                            .replace(' ', "%20")
                                    );
                                    let _ = window.eval(&format!(
                                        "window.location.replace({url:?})"
                                    ));
                                }
                            }
                        }
                    }
                });
            }
            if let Some(config) = read_local_install(app.handle()).ok().flatten() {
                let selection = selection_path(app.handle())
                    .ok()
                    .and_then(|path| fs::read(path).ok())
                    .and_then(|bytes| serde_json::from_slice::<DeploymentSelection>(&bytes).ok());
                if selection.as_ref().is_some_and(|value| {
                    value.mode == "local" && value.profile.as_deref() == Some("this_computer")
                }) && !config.admin_bootstrap_pending && !server_is_listening()
                {
                    if let Err(error) = start_local_server(app.handle(), &config, None) {
                        eprintln!("UNIVIA local server restart failed: {error}");
                    }
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("UNIVIA desktop shell failed to start");
}
