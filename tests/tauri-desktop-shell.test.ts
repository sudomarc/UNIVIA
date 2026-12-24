import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as {
  version: string;
  build: { frontendDist: string; devUrl: string };
  app: {
    security: { capabilities: string[]; csp: string };
    windows: Array<{ label: string; title: string }>;
  };
  bundle: {
    targets: string[];
    externalBin: string[];
    createUpdaterArtifacts: boolean;
    windows: { webviewInstallMode: { type: string }; nsis: { languages: string[] } };
  };
  plugins: { updater: { endpoints: string[]; pubkey: string } };
};

test("Windows shell bundles the local UI, no remote cloud frontend", () => {
  assert.equal(config.build.frontendDist, "../desktop/ui");
  assert.ok(existsSync("desktop/ui/index.html"));
  assert.equal(config.app.windows[0]?.label, "main");
  assert.match(config.app.security.csp, /connect-src 'self' http:\/\/127\.0\.0\.1:47821/);
});

test("local UI capabilities are narrow: sidecar + updater only", () => {
  assert.deepEqual(config.app.security.capabilities, ["default"]);
  const capability = JSON.parse(readFileSync("src-tauri/capabilities/default.json", "utf8")) as {
    permissions: unknown[];
  };
  const text = JSON.stringify(capability.permissions);
  assert.match(text, /shell:allow-execute/);
  assert.match(text, /univia-local-server/);
  assert.match(text, /updater:default/);
  assert.doesNotMatch(text, /fs:|http:|opener/);
});

test("NSIS + MSI, embedded WebView2, sidecar declared, updater prepared without private key", () => {
  assert.deepEqual(config.bundle.targets, ["nsis", "msi"]);
  assert.deepEqual(config.bundle.externalBin, ["binaries/univia-local-server"]);
  assert.equal(config.bundle.windows.webviewInstallMode.type, "embedBootstrapper");
  assert.deepEqual(config.bundle.windows.nsis.languages, ["French"]);
  assert.equal(config.bundle.createUpdaterArtifacts, true);
  assert.match(config.plugins.updater.endpoints[0], /^https:\/\//);
  // Placeholder explicite : la vraie clé publique est générée chez Patrick.
  assert.equal(config.plugins.updater.pubkey, "REMPLACER_PAR_LA_CLE_PUBLIQUE_UPDATER_TAURI");
  assert.ok(existsSync("src-tauri/icons/icon.ico"));

  const workflow = readFileSync(".github/workflows/desktop-windows.yml", "utf8");
  assert.match(workflow, /windows-latest/);
  assert.match(workflow, /nsis,msi/);
  assert.match(workflow, /unsigned/);
  assert.doesNotMatch(workflow, /TAURI_SIGNING_PRIVATE_KEY\s*[:=]\s*\S/);

  const cargo = readFileSync("src-tauri/Cargo.toml", "utf8");
  assert.match(cargo, /tauri-plugin-shell/);
  assert.match(cargo, /tauri-plugin-updater/);
  const lib = readFileSync("src-tauri/src/lib.rs", "utf8");
  assert.match(lib, /sidecar\("univia-local-server"\)/);
  assert.ok(existsSync("scripts/build-windows.ps1"));
  assert.ok(existsSync("docs/INSTALLATION-WINDOWS.md"));
});
