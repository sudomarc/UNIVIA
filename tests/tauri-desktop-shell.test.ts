import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as {
  build: { frontendDist: string; devUrl: string };
  app: { security: { capabilities: string[] }; windows: Array<{ label: string; title: string }> };
  bundle: { targets: string[]; windows: { webviewInstallMode: { type: string } } };
};

test("Windows shell opens the existing cloud onboarding without bundling a fake local UI", () => {
  assert.equal(config.build.frontendDist, "https://univiaschool.vercel.app/setup");
  assert.equal(config.build.devUrl, "http://localhost:3000/setup");
  assert.equal(config.app.windows[0]?.label, "main");
  assert.equal(config.app.windows[0]?.title, "UNIVIA");
});

test("remote cloud content has no native IPC capability", () => {
  assert.deepEqual(config.app.security.capabilities, []);
});

test("Windows package is an MSI and does not claim signed distribution", () => {
  assert.deepEqual(config.bundle.targets, ["msi"]);
  assert.equal(config.bundle.windows.webviewInstallMode.type, "downloadBootstrapper");
  assert.ok(existsSync("src-tauri/icons/icon.ico"));
  assert.ok(existsSync("src-tauri/icons/32x32.png"));

  const workflow = readFileSync(".github/workflows/desktop-windows.yml", "utf8");
  assert.match(workflow, /windows-latest/);
  assert.match(workflow, /npm run tauri:build:windows/);
  assert.match(workflow, /unsigned Windows MSI/);
  assert.doesNotMatch(workflow, /TAURI_SIGNING_PRIVATE_KEY/);
});
