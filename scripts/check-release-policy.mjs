import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const vercel = JSON.parse(readFileSync("vercel.json", "utf8"));
assert.equal(
  vercel.git?.deploymentEnabled?.main,
  false,
  "Vercel Git deployments from main must remain disabled",
);

const android = readFileSync(".github/workflows/build-apk.yml", "utf8");
assert.doesNotMatch(android, /contents:\s*write/);
assert.doesNotMatch(android, /softprops\/action-gh-release/);

for (const path of [
  ".github/workflows/ci.yml",
  ".github/workflows/desktop-windows.yml",
  ".github/workflows/build-apk.yml",
]) {
  const workflow = readFileSync(path, "utf8");
  assert.match(
    workflow,
    /^permissions:\s*\n\s+contents:\s+read/m,
    `${path} must default to read-only`,
  );
}

console.log("Release policy guardrails passed.");
