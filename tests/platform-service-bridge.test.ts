import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  SERVICE_ACTOR_ROLE,
  isServiceScopeAllowed,
  isValidServiceToken,
} from "../src/lib/platform-service-token.ts";

const TOKEN = "jeton-de-test-synthetique-0123456789abcdef";

test("#693 pont admin : jeton valide accepté, absent/faux/court refusés", () => {
  assert.equal(isValidServiceToken(`Bearer ${TOKEN}`, TOKEN), true);
  assert.equal(isValidServiceToken(`bearer ${TOKEN}`, TOKEN), true);
  assert.equal(isValidServiceToken(null, TOKEN), false);
  assert.equal(isValidServiceToken("", TOKEN), false);
  assert.equal(isValidServiceToken("Bearer mauvais-jeton-0123456789abcdef00", TOKEN), false);
  assert.equal(isValidServiceToken(TOKEN, TOKEN), false);
  // Pont inactif sans secret configuré, ou secret trop faible.
  assert.equal(isValidServiceToken(`Bearer ${TOKEN}`, undefined), false);
  assert.equal(isValidServiceToken("Bearer court", "court"), false);
});

test("#693 pont admin : périmètre limité aux routes plateforme écoles/comptes", () => {
  assert.equal(isServiceScopeAllowed("GET", "/api/platform/schools"), true);
  assert.equal(isServiceScopeAllowed("POST", "/api/platform/schools"), true);
  assert.equal(
    isServiceScopeAllowed("PATCH", "/api/platform/schools/123e4567-e89b-12d3-a456-426614174000"),
    true,
  );
  assert.equal(isServiceScopeAllowed("GET", "/api/platform/accounts"), true);
  assert.equal(isServiceScopeAllowed("POST", "/api/platform/accounts"), true);
  assert.equal(
    isServiceScopeAllowed("PATCH", "/api/platform/accounts/123e4567-e89b-12d3-a456-426614174000"),
    true,
  );
  // Hors périmètre : aucune autre route ne s'ouvre au jeton.
  assert.equal(isServiceScopeAllowed("DELETE", "/api/platform/schools"), false);
  assert.equal(isServiceScopeAllowed("DELETE", "/api/platform/accounts"), false);
  assert.equal(isServiceScopeAllowed("DELETE", "/api/platform/accounts/123e4567-e89b-12d3-a456-426614174000"), false);
  assert.equal(isServiceScopeAllowed("GET", "/api/platform/plans"), false);
  assert.equal(isServiceScopeAllowed("GET", "/api/platform/subscriptions/transition"), false);
  assert.equal(isServiceScopeAllowed("GET", "/api/students"), false);
  assert.equal(isServiceScopeAllowed("GET", "/api/schools/principal/settings"), false);
  assert.equal(isServiceScopeAllowed("GET", "/api/platform/schools/extra/deep"), false);
});

test("#693 pont admin : garde branchée sur les routes, session dev préservée, audit service", () => {
  const auth = readFileSync("src/lib/platform-service-auth.ts", "utf8");
  assert.match(auth, /UNIVIA_ADMIN_SERVICE_TOKEN/);
  assert.match(auth, /jeton_service_hors_perimetre/);
  assert.match(auth, /account\.role !== "dev"/);
  assert.equal(SERVICE_ACTOR_ROLE, "service:carbone-admin");

  for (const route of [
    "src/app/api/platform/schools/route.ts",
    "src/app/api/platform/schools/[schoolId]/route.ts",
    "src/app/api/platform/accounts/route.ts",
  ]) {
    const source = readFileSync(route, "utf8");
    assert.match(source, /requirePlatformAccess/, route);
    assert.doesNotMatch(source, /UNIVIA_ADMIN_SERVICE_TOKEN/, route);
  }

  const patch = readFileSync("src/app/api/platform/schools/[schoolId]/route.ts", "utf8");
  assert.match(patch, /"suspended"/);
  assert.match(patch, /actor_role: guard\.actor\.role/);
  assert.doesNotMatch(patch, /\.delete\(/);

  const schools = readFileSync("src/app/api/platform/schools/route.ts", "utf8");
  assert.match(schools, /actor_role: guard\.actor\.role/);
  assert.match(schools, /applyRateLimit/);
});
