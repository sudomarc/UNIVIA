import test from "node:test";
import assert from "node:assert/strict";
import { schoolScopedApiPath } from "../src/lib/tenantRouting.ts";

test("legacy account without school membership keeps legacy endpoints", () => {
  assert.equal(schoolScopedApiPath("/api/scan/context", null), "/api/scan/context");
  assert.equal(schoolScopedApiPath("/api/scan", null), "/api/scan");
});

test("tenant accounts route scanner context and scan to their own slug", () => {
  const slug = "institut-horizon-conakry";
  assert.equal(
    schoolScopedApiPath("/api/scan/context", slug),
    "/api/schools/institut-horizon-conakry/scan/context"
  );
  assert.equal(
    schoolScopedApiPath("/api/scan", slug),
    "/api/schools/institut-horizon-conakry/scan"
  );
});

test("tenant dashboard preserves filters and never rewrites unrelated routes", () => {
  const slug = "institut-horizon-conakry";
  assert.equal(
    schoolScopedApiPath("/api/dashboard?classe=abc&date=2026-11-28", slug),
    "/api/schools/institut-horizon-conakry/scan/dashboard?classe=abc&date=2026-11-28"
  );
  assert.equal(
    schoolScopedApiPath("/api/scolarite?annee=2026", slug),
    "/api/scolarite?annee=2026"
  );
});

test("invalid tenant slug cannot alter the requested API path", () => {
  assert.equal(
    schoolScopedApiPath("/api/scan", "../another-school"),
    "/api/scan"
  );
});
