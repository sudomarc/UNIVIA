import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

const MARK_FILES = [
  "src/components/landing/Header.tsx",
  "src/components/landing/Footer.tsx",
  "src/components/dashboard/Shell.tsx",
  "src/components/platform/PlatformShell.tsx",
  "src/components/schools/SchoolShell.tsx",
  "src/components/dashboard/DirectorDashboardPreview.tsx",
  "src/app/login/LoginForm.tsx",
  "src/app/auth/complete/AuthCompleteClient.tsx",
];

test("une seule source de logo : UniviaLogo utilisé partout, anciennes marques absentes", () => {
  for (const file of MARK_FILES) {
    const source = read(file);
    assert.match(source, /UniviaLogo/, file);
    assert.doesNotMatch(source, /M8 16L14 22L24 10/, file);
    assert.doesNotMatch(source, /styles\.(logoMark|brandMark|logoIcon)/, file);
  }
  assert.doesNotMatch(read("mobile/App.tsx"), />UV</);
  assert.doesNotMatch(read("public/scanner/index.html"), /class="dot"/);
});

test("favicon, icônes et metadata pointent sur le nouveau logo", () => {
  assert.ok(existsSync("src/app/icon.svg"));
  assert.ok(existsSync("src/app/apple-icon.png"));
  assert.match(read("src/app/icon.svg"), /#173b68/);
  assert.match(read("src/app/layout.tsx"), /\/brand\/univia-logo-512\.png/);
  assert.match(read("public/scanner/manifest.webmanifest"), /#173b68/);
  assert.match(read("mobile/app.json"), /#122b49/);
});

test("loader premium minimal branché, reduced-motion respecté", () => {
  assert.match(read("src/app/loading.tsx"), /UniviaLoader/);
  assert.match(read("src/app/[slug]/loading.tsx"), /UniviaLoader/);
  const css = read("src/components/brand/UniviaLoader.module.css");
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /3\.2s/);
  assert.doesNotMatch(css, /@keyframes (spring|ring|orbit|beam|spark|pop)/);
});
