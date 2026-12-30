import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as {
  version: string;
  build: { frontendDist: string; devUrl: string };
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

const SETUP_URL = "https://univiaschool.vercel.app/setup";

test("Windows opens the official shared setup route", () => {
  assert.equal(config.app.windows.length, 1);
  const main = config.app.windows[0];
  assert.equal(main?.label, "main");
  assert.equal(main?.url, SETUP_URL);
  assert.equal(main?.visible, true);
  assert.equal(main?.title, "UNIVIA");
  assert.equal(config.build.devUrl, SETUP_URL);
  assert.equal(config.app.withGlobalTauri, true);
  assert.match(config.app.security.csp, /connect-src[^;]*https:/);
  assert.match(config.app.security.csp, /127\\.0\\.0\\.1:47821/);
});

test("the remote setup receives only the two scoped setup commands", () => {
  assert.deepEqual(config.app.security.capabilities, ["default"]);
  const capability = JSON.parse(readFileSync("src-tauri/capabilities/default.json", "utf8")) as {
    permissions: string[];
    remote?: { urls?: string[] };
  };
  assert.deepEqual(capability.permissions, [
    "core:default",
    "local-provision:allow-provision-local-server",
    "local-provision:allow-set-deployment-mode",
  ]);
  assert.deepEqual(capability.remote?.urls, ["https://univiaschool.vercel.app/setup*"]);
  assert.doesNotMatch(JSON.stringify(capability), /shell:|fs:|http:|opener|updater:/);

  const permissions = readFileSync("src-tauri/permissions/local-provision.toml", "utf8");
  assert.match(permissions, /commands\.allow = \["provision_local_server"\]/);
  assert.match(permissions, /commands\.allow = \["set_deployment_mode"\]/);
});

test("Cloud starts no local database; Local / this computer provisions only on explicit command", () => {
  const lib = readFileSync("src-tauri/src/lib.rs", "utf8");
  assert.match(lib, /fn provision_local_server/);
  assert.match(lib, /fn set_deployment_mode/);
  assert.match(lib, /local_profile\.as_deref\(\) == Some\("this_computer"\)/);
  assert.match(lib, /selection\.mode == "local"/);
  assert.match(lib, /start_local_server\(&app, &config, Some\(/);
  assert.match(lib, /local_data_migration_required/);
  assert.doesNotMatch(lib, /tauri_plugin_shell|shell\(\)\.command|Command::new\("cmd/);

  const server = readFileSync("desktop/local-server.ts", "utf8");
  assert.match(server, /verifyLicenseToken\(licenseToken, licensePublicKey/);
  assert.match(server, /UNIVIA_TLS_PFX_FILE/);
  assert.match(server, /\.well-known\/univia\/ca\.cer/);
  assert.match(server, /credentials|setupToken/);

  assert.equal(config.bundle.resources?.["../scripts/provision-local-tls.ps1"], "provision-local-tls.ps1");
  assert.equal(config.bundle.resources?.["binaries/univia-local-server-x86_64-pc-windows-msvc.exe"], "univia-local-server.exe");
});

test("NSIS + MSI bundle the fixed Windows server package and TLS helper", () => {
  assert.deepEqual(config.bundle.targets, ["nsis", "msi"]);
  assert.equal(config.bundle.windows.webviewInstallMode?.type, "embedBootstrapper");
  assert.deepEqual(config.bundle.windows.nsis.languages, ["French"]);
  assert.equal(config.bundle.createUpdaterArtifacts, true);
  assert.match(config.plugins.updater.endpoints[0], /^https:\\/\\//);
  const pubkey = Buffer.from(config.plugins.updater.pubkey, "base64").toString("utf8");
  assert.match(pubkey, /^untrusted comment: minisign public key: [0-9A-F]+\\nRW[0-9A-Za-z+/=]+/);

  const workflow = readFileSync(".github/workflows/desktop-windows.yml", "utf8");
  assert.match(workflow, /windows-latest/);
  assert.match(workflow, /postject/);
  assert.match(workflow, /univia-local-server-x86_64-pc-windows-msvc\.exe/);
  assert.match(workflow, /npx tauri build --bundles nsis,msi/);

  const script = readFileSync("scripts/build-windows.ps1", "utf8");
  assert.match(script, /postject/);
  assert.match(script, /npm run tauri:build:windows/);
  assert.match(script, /univia-local-server-x86_64-pc-windows-msvc\.exe/);
  assert.ok(readFileSync("scripts/provision-local-tls.ps1", "utf8").includes("New-SelfSignedCertificate"));
});
