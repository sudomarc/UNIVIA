import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Import du helper après avoir défini les variables d'environnement requises par src/env.ts.
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test";

import {
  classifyAuthError,
  isLeakedPasswordError,
  leakedPasswordUserMessage,
} from "../src/lib/auth-error.ts";

const read = (path: string) => readFileSync(path, "utf8");

test("helper: isLeakedPasswordError détecte le code weak_password de Supabase", () => {
  assert.ok(isLeakedPasswordError({ code: "weak_password" }));
  assert.ok(isLeakedPasswordError({ code: "weak_password", message: "anything" }));
});

test("helper: isLeakedPasswordError détecte les codes variantes de compromission", () => {
  for (const code of ["password_leaked", "leaked_password", "compromised_password"]) {
    assert.ok(isLeakedPasswordError({ code }), `code ${code} doit être détecté`);
  }
});

test("helper: isLeakedPasswordError détecte un libellé HaveIBeenPwned sur HTTP 400/422", () => {
  assert.ok(isLeakedPasswordError({ status: 400, message: "Password found in a data breach" }));
  assert.ok(isLeakedPasswordError({ status: 422, message: "leaked password" }));
  assert.ok(isLeakedPasswordError({ status: 400, message: "compromised" }));
});

test("helper: isLeakedPasswordError rejette les erreurs sans rapport avec une compromission", () => {
  assert.ok(!isLeakedPasswordError({ code: "invalid_credentials" }));
  assert.ok(!isLeakedPasswordError({ code: "email_not_confirmed" }));
  assert.ok(!isLeakedPasswordError({ code: "user_already_exists" }));
  assert.ok(!isLeakedPasswordError({ status: 400, message: "champ requis" }));
  assert.ok(!isLeakedPasswordError(null));
  assert.ok(!isLeakedPasswordError(undefined));
  assert.ok(!isLeakedPasswordError("une erreur"));
});

test("helper: classifyAuthError retourne null pour une erreur non compromission", () => {
  assert.strictEqual(classifyAuthError({ code: "invalid_credentials" }), null);
});

test("helper: classifyAuthError retourne { leakedPassword: true } pour une erreur de compromission", () => {
  const result = classifyAuthError({ code: "weak_password" });
  assert.ok(result);
  assert.strictEqual(result?.leakedPassword, true);
});

test("helper: le message utilisateur est en français et explicite", () => {
  const message = leakedPasswordUserMessage();
  assert.ok(typeof message === "string" && message.length > 0);
  assert.ok(message.includes("fuite") || message.includes("compromis"), "le message doit évoquer la fuite / la compromission");
});

test("toutes les routes de création/changement de mot de passe gèrent mot_de_passe_compromis", () => {
  const routes = [
    "src/app/api/admissions/candidates/auth/register/route.ts",
    "src/app/api/auth/password/route.ts",
    "src/app/api/admissions/candidates/auth/password/route.ts",
  ];
  for (const route of routes) {
    const source = read(route);
    assert.match(source, /mot_de_passe_compromis/, `${route} doit gérer le code mot_de_passe_compromis`);
    assert.match(source, /leakedPasswordUserMessage\(\)/, `${route} doit utiliser le message utilisateur explicite`);
    assert.match(source, /classifyAuthError\(/, `${route} doit classer l'erreur Supabase`);
  }
});

test("aucune route n'expose le mot de passe dans un log ou une réponse JSON", () => {
  const routes = [
    "src/app/api/admissions/candidates/auth/register/route.ts",
    "src/app/api/auth/password/route.ts",
    "src/app/api/admissions/candidates/auth/password/route.ts",
  ];
  for (const route of routes) {
    const source = read(route);
    // Aucun log ne doit afficher le mot de passe.
    assert.doesNotMatch(source, /console\.log\([^)]*password/);
    assert.doesNotMatch(source, /console\.log\([^)]*mot_de_passe/);
    // Le mot de passe lu depuis le corps de requête ne doit pas être renvoyé dans une réponse JSON.
    assert.doesNotMatch(source, /NextResponse\.json\([^)]*body\.password/);
    assert.doesNotMatch(source, /NextResponse\.json\([^)]*body\.new_password/);
    assert.doesNotMatch(source, /NextResponse\.json\([^)]*body\.current_password/);
  }
});
