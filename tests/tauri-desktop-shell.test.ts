import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as {
  build: { devUrl: string; frontendDist: string; beforeDevCommand: string };
  app: {
    withGlobalTauri: boolean;
    security: { capabilities: string[]; csp: string };
    windows: Array<{ label: string; title: string; url?: string; visible?: boolean }>;
  };
  bundle: {
    targets: string[];
    resources?: Record<string, string>;
    createUpdaterArtifacts: boolean;
    windows: { webviewInstallMode: { type: string }; nsis: { languages: string[] } };
  };
  plugins: { updater: { endpoints: string[]; pubkey: string } };
};

const setupUrl = "https://univiaschool.vercel.app/setup";
const developmentUrl = "http://localhost:3000/setup";

test("Windows opens the official shared setup route", () => {
  assert.equal(config.app.windows.length, 1);
  const main = config.app.windows[0];
  assert.equal(main?.label, "main");
  assert.equal(main?.url, undefined);
  assert.equal(config.build.frontendDist, setupUrl);
  assert.equal(config.build.beforeDevCommand, "npm run dev");
  assert.equal(main?.visible, true);
  assert.equal(main?.title, "UNIVIA");
  assert.equal(config.build.devUrl, developmentUrl);
  assert.equal(config.app.withGlobalTauri, true);
  assert.ok(config.app.security.csp.includes("connect-src"));
  assert.ok(config.app.security.csp.includes("127.0.0.1:47821"));
  assert.ok(config.app.security.csp.includes("https:"));
  assert.ok(config.app.security.csp.includes("https://univiaschool.vercel.app"));
});

test("the remote setup receives only scoped provisioning commands", () => {
  assert.deepEqual(config.app.security.capabilities, ["default", "development", "offline", "updater"]);
  const capability = JSON.parse(readFileSync("src-tauri/capabilities/default.json", "utf8")) as {
    permissions: string[];
    local?: boolean;
    remote?: { urls?: string[] };
  };
  assert.deepEqual(capability.permissions, [
    "$APP/allow-provision-local-server",
    "$APP/allow-set-deployment-mode",
    "$APP/allow-get-offline-bootstrap",
    "$APP/allow-record-source-migration",
    "$APP/allow-register-autonomous-startup",
  ]);
  assert.equal(capability.local, false);
  assert.deepEqual(capability.remote?.urls, ["https://univiaschool.vercel.app/setup*"]);
  assert.ok(!capability.remote?.urls?.some((url) => url.startsWith("http://localhost")));
  assert.doesNotMatch(
    JSON.stringify(capability.permissions.filter((permission) => !permission.startsWith("updater:"))),
    /core:|shell:|fs:|http:|opener|updater:/,
  );

  const offlineCapability = JSON.parse(readFileSync("src-tauri/capabilities/offline.json", "utf8")) as {
    permissions: string[];
  };
  assert.ok(!offlineCapability.permissions.some((permission) => permission.startsWith("updater:")));

  const updaterCapability = JSON.parse(readFileSync("src-tauri/capabilities/updater.json", "utf8")) as {
    identifier: string;
    permissions: string[];
    local?: boolean;
    remote?: { urls?: string[] };
  };
  assert.equal(updaterCapability.identifier, "updater");
  assert.equal(updaterCapability.local, false);
  assert.deepEqual(updaterCapability.remote?.urls, ["https://univiaschool.vercel.app/*"]);
  assert.deepEqual(updaterCapability.permissions, [
    "updater:allow-check",
    "updater:allow-download",
    "updater:allow-install",
  ]);
  assert.ok(!updaterCapability.permissions.includes("updater:allow-download-and-install"));

  const permissions = readFileSync("src-tauri/permissions/local-provision.toml", "utf8");
  assert.ok(permissions.includes('commands.allow = ["provision_local_server"]'));
  assert.ok(permissions.includes('commands.allow = ["set_deployment_mode"]'));
});

test("Cloud starts no local database; Local / this computer provisions only on explicit command", () => {
  const native = readFileSync("src-tauri/src/lib.rs", "utf8");
  assert.ok(native.includes("fn provision_local_server"));
  assert.ok(native.includes("fn is_valid_dns_name"));
  assert.ok(native.includes('"-HostName"'));
  assert.ok(native.includes("fn set_deployment_mode"));
  assert.ok(native.includes('local_profile.as_deref() == Some("this_computer")'));
  assert.ok(native.includes('selection.mode != "local"'));
  assert.ok(native.includes("start_local_server(&app, &config, Some("));
  assert.ok(native.includes("local_data_migration_required"));
  assert.ok(native.includes("admin_bootstrap_pending"));
  assert.ok(native.includes("!config.admin_bootstrap_pending"));
  assert.ok(native.includes('data_directory(&app)?.join("univia.sqlite").is_file()'));
  assert.ok(native.includes("installation_config_exists"));
  assert.ok(native.includes("if server_is_listening() {"));
  assert.ok(native.includes(".stdin(Stdio::null())"));
  assert.ok(native.includes("CREATE_NO_WINDOW"));
  assert.ok(native.includes('Command::new("powershell.exe")'));
  assert.ok(native.includes("let data_dir = data_directory(app)?;"));
  assert.ok(native.includes("%APPDATA%\\com.carbone.univia"));
  assert.doesNotMatch(native, /tauri_plugin_shell|shell\(\)\.command|Command::new\("cmd/);

  const server = readFileSync("desktop/local-server.ts", "utf8");
  assert.ok(server.includes("verifyLicenseToken(licenseToken, licensePublicKey"));
  assert.ok(server.includes("UNIVIA_VERIFY_LICENSE_ONLY"));
  assert.ok(native.includes("verify_license_with_sidecar("));
  assert.ok(server.includes("UNIVIA_TLS_PFX_FILE"));
  assert.ok(server.includes("/.well-known/univia/ca.cer"));
  assert.ok(server.includes("UNIVIA_CORS_ORIGINS"));
  assert.ok(server.includes("UNIVIA_LOCAL_UI_FILE"));
  assert.ok(server.includes('join(process.cwd(), "desktop", "ui", "index.html")'));
  assert.ok(native.includes('.env("UNIVIA_LOCAL_UI_FILE", &ui_file)'));
  assert.ok(native.includes('.env("UNIVIA_INSTALLATION_ID", &config.installation_id)'));
  assert.ok(native.includes("firewall_configured: tls.firewall_configured"));
  assert.ok(server.includes("installationId: installationId || undefined"));
  assert.ok(!server.includes("import.meta.dirname"));

  assert.equal(config.bundle.resources?.["../scripts/provision-local-tls.ps1"], "provision-local-tls.ps1");
  assert.equal(config.bundle.resources?.["../desktop/ui"], "ui");
  assert.equal(
    config.bundle.resources?.["binaries/univia-local-server-x86_64-pc-windows-msvc.exe"],
    "univia-local-server.exe",
  );
});

test("NSIS + MSI bundle the fixed Windows server package and TLS helper", () => {
  assert.deepEqual(config.bundle.targets, ["nsis", "msi"]);
  assert.equal(config.bundle.windows.webviewInstallMode.type, "embedBootstrapper");
  assert.deepEqual(config.bundle.windows.nsis.languages, ["French"]);
  assert.equal(config.bundle.createUpdaterArtifacts, true);
  assert.ok(config.plugins.updater.endpoints[0].startsWith("https://"));

  const publicKey = Buffer.from(config.plugins.updater.pubkey, "base64").toString("utf8");
  assert.ok(publicKey.startsWith("untrusted comment: minisign public key: "));
  assert.ok(publicKey.includes(String.fromCharCode(10) + "RW"));

  const workflow = readFileSync(".github/workflows/desktop-windows.yml", "utf8");
  assert.ok(workflow.includes("windows-latest"));
  assert.ok(workflow.includes("postject@1.0.0-alpha.6"));
  assert.ok(workflow.includes("esbuild@0.28.2"));
  assert.ok(workflow.includes("postject"));
  assert.ok(workflow.includes("setup-dedicated-server.ps1"));
  assert.ok(workflow.includes("univia-local-server-x86_64-pc-windows-msvc.exe"));
  assert.ok(workflow.includes("npx tauri build --bundles nsis,msi"));

  const buildScript = readFileSync("scripts/build-windows.ps1", "utf8");
  assert.ok(buildScript.includes("postject@1.0.0-alpha.6"));
  assert.ok(buildScript.includes("esbuild@0.28.2"));
  assert.ok(buildScript.includes("postject"));
  assert.ok(buildScript.includes("setup-dedicated-server.ps1"));
  assert.ok(buildScript.includes("npm run tauri:build:windows"));
  assert.ok(buildScript.includes("univia-local-server-x86_64-pc-windows-msvc.exe"));
  const dedicatedSetup = readFileSync("scripts/setup-dedicated-server.ps1", "utf8");
  assert.ok(dedicatedSetup.includes("$env:UNIVIA_VERIFY_LICENSE_ONLY = \"1\""));
  assert.ok(dedicatedSetup.indexOf("$env:UNIVIA_VERIFY_LICENSE_ONLY") < dedicatedSetup.indexOf("$tlsJson ="));
  const dedicatedLauncher = readFileSync("scripts/start-local-server.ps1", "utf8");
  assert.ok(dedicatedSetup.includes('Test-Path (Join-Path $root "data\\univia.sqlite")'));
  assert.ok(dedicatedSetup.includes("$licenseToken = $null"));
  assert.ok(dedicatedSetup.includes("$tls = $null"));
  assert.ok(dedicatedSetup.includes('$portProbe.Connect("127.0.0.1", 47821)'));
  assert.ok(dedicatedSetup.includes("$secure.Dispose()"));
  assert.ok(dedicatedLauncher.includes("Start-Process -FilePath"));
  assert.ok(dedicatedLauncher.includes("$config = $null"));
  assert.ok(dedicatedLauncher.includes('Remove-Item "Env:\\$name"'));
  const tlsScript = readFileSync("scripts/provision-local-tls.ps1", "utf8");
  assert.ok(tlsScript.includes("New-SelfSignedCertificate"));
  assert.ok(tlsScript.includes("$hostName"));
  assert.ok(tlsScript.includes("-DnsName $dnsNames"));
  assert.ok(tlsScript.includes("$hasAlphabeticLabel"));
  assert.ok(tlsScript.includes("$rootTrusted = $true"));
  assert.ok(tlsScript.includes("$pfxExported = $true"));
  assert.ok(workflow.includes('Copy-Item "desktop/ui" "dist/univia-dedicated-server/ui" -Recurse -Force'));
  assert.ok(buildScript.includes('Copy-Item "desktop/ui" "dist/univia-dedicated-server/ui" -Recurse -Force'));
});

test("the dedicated-server pairing flow gates local network fetches on user action", () => {
  const setup = readFileSync("src/app/setup/SetupClient.tsx", "utf8");
  assert.ok(setup.includes('name: "local-network"'));
  assert.ok(setup.includes('localNetworkPermission === "denied"'));
  assert.ok(setup.includes("this explicit form submission"));
  assert.ok(setup.includes("autorisez-la pour continuer"));
  const nextConfig = readFileSync("next.config.mjs", "utf8");
  assert.ok(nextConfig.includes("local-network=(self)"));
});

test("Tauri development uses a separate local-only capability with the same narrow commands", () => {
  const capability = JSON.parse(readFileSync("src-tauri/capabilities/development.json", "utf8")) as {
    permissions: string[];
    local?: boolean;
    remote?: { urls?: string[] };
  };
  assert.equal(capability.local, true);
  assert.equal(capability.remote, undefined);
  assert.deepEqual(capability.permissions, [
    "$APP/allow-provision-local-server",
    "$APP/allow-set-deployment-mode",
    "$APP/allow-get-offline-bootstrap",
    "$APP/allow-record-source-migration",
    "$APP/allow-register-autonomous-startup",
  ]);
});
