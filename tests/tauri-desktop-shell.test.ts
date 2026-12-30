import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as {
  version: string;
  build: { frontendDist: string; devUrl: string };
  app: {
    security: { capabilities: string[]; csp: string };
    windows: Array<{ label: string; title: string; url?: string; visible?: boolean }>;
  };
  bundle: {
    targets: string[];
    externalBin?: string[];
    resources?: Record<string, string>;
    createUpdaterArtifacts: boolean;
    windows: { webviewInstallMode: { type: string }; nsis: { languages: string[] } };
  };
  plugins: { updater: { endpoints: string[]; pubkey: string } };
};

const SETUP_URL = "https://univiaschool.vercel.app/setup";

test("Windows opens the exact same first-run setup route as the web app", () => {
  assert.equal(config.app.windows.length, 1);
  const main = config.app.windows[0];
  assert.equal(main?.label, "main");
  assert.equal(main?.url, SETUP_URL);
  assert.equal(main?.visible, true);
  assert.equal(main?.title, "UNIVIA");
  assert.equal(config.build.devUrl, SETUP_URL);
});

test("the hosted setup webview receives no native shell or filesystem permissions", () => {
  assert.deepEqual(config.app.security.capabilities, ["default"]);
  const capability = JSON.parse(readFileSync("src-tauri/capabilities/default.json", "utf8")) as {
    permissions: string[];
    remote?: { urls?: string[] };
  };
  assert.deepEqual(capability.permissions, ["core:default"]);
  assert.equal(capability.remote, undefined, "remote website must not receive Tauri IPC capabilities");
  assert.doesNotMatch(JSON.stringify(capability), /shell:allow-execute|fs:allow|http:default|updater:default/);
});

test("Cloud and Local are selected by the existing web onboarding; the shell starts no local database", () => {
  const lib = readFileSync("src-tauri/src/lib.rs", "utf8");
  assert.doesNotMatch(lib, /sidecar\(|UNIVIA_SIDECAR|LocalEventStore|createLocalServer/);
  assert.doesNotMatch(lib, /tauri_plugin_shell/);
  const workflow = readFileSync(".github/workflows/desktop-windows.yml", "utf8");
  assert.doesNotMatch(workflow, /Build local server sidecar|postject|univia-local-server-x86_64/);
  assert.equal(config.bundle.externalBin, undefined);
  assert.equal(config.bundle.resources, undefined);
});

test("NSIS + MSI and embedded WebView2 remain configured; updater key is public only", () => {
  assert.deepEqual(config.bundle.targets, ["nsis", "msi"]);
  assert.equal(config.bundle.windows.webviewInstallMode.type, "embedBootstrapper");
  assert.deepEqual(config.bundle.windows.nsis.languages, ["French"]);
  assert.equal(config.bundle.createUpdaterArtifacts, true);
  assert.match(config.plugins.updater.endpoints[0], /^https:\/\//);
  const pubkey = Buffer.from(config.plugins.updater.pubkey, "base64").toString("utf8");
  assert.match(pubkey, /^untrusted comment: minisign public key: [0-9A-F]+\nRW[0-9A-Za-z+/=]+/);
  assert.ok(readFileSync("src-tauri/icons/icon.ico"));

  const script = readFileSync("scripts/build-windows.ps1", "utf8");
  assert.match(script, /npm run tauri:build:windows/);
  assert.doesNotMatch(script, /postject|univia-local-server-x86_64/);
});
