import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

/**
 * Vérifie que les routes de données scolaires résolvent l'établissement
 * depuis le contexte authentifié (jamais depuis un identifiant client) et
 * l'appliquent à chaque requête base de données.
 *
 * Ce test est une analyse statique du code source ; il ne s'exécute pas
 * contre une base de données. Les tests comportementaux PostgreSQL/RLS
 * sont dans supabase/tests/ et exécutés par les jobs CI postgres-*.
 */

test("dashboard résout le tenant depuis l'entitlement et l'applique aux requêtes", () => {
  const src = read("src/app/api/dashboard/route.ts");
  assert.match(src, /entitlementsResult\.schoolId/);
  assert.match(src, /\.eq\("school_id", schoolId\)/);
  assert.doesNotMatch(src, /school_id.*request\.nextUrl\.searchParams\.get\("school_id"/);
});

test("scolarite résout le tenant depuis l'entitlement et l'applique aux requêtes", () => {
  const src = read("src/app/api/scolarite/route.ts");
  assert.match(src, /schoolId/);
  assert.match(src, /\.eq\("school_id", schoolId\)/);
});

test("comptabilite résout le tenant depuis l'entitlement et l'applique aux requêtes", () => {
  const src = read("src/app/api/comptabilite/route.ts");
  assert.match(src, /schoolId/);
  assert.match(src, /\.eq\("school_id", schoolId\)/);
});

test("comptabilite depense résout le tenant depuis l'entitlement", () => {
  const src = read("src/app/api/comptabilite/depense/route.ts");
  assert.match(src, /schoolId/);
  assert.match(src, /school_id:\s*schoolId/);
});

test("etudiants (legacy) résout le tenant depuis l'entitlement", () => {
  const src = read("src/app/api/students/route.ts");
  assert.match(src, /entitlementsResult\.schoolId/);
  assert.match(src, /\.eq\("school_id", schoolId\)/);
});

test("etudiants (schools/[slug]) résout le tenant depuis l'entitlement", () => {
  const src = read("src/app/api/schools/[slug]/students/route.ts");
  assert.match(src, /access\.school\.id/);
  assert.match(src, /\.eq\("school_id", access\.school\.id\)/);
});

test("cours résout le tenant depuis l'entitlement", () => {
  const src = read("src/app/api/courses/route.ts");
  assert.match(src, /entitlementsResult\.schoolId/);
  assert.match(src, /\.eq\("school_id", schoolId\)/);
});

test("presence (legacy) résout le tenant depuis l'entitlement", () => {
  const src = read("src/app/api/attendance/route.ts");
  assert.match(src, /entitlementsResult\.schoolId/);
  assert.match(src, /\.eq\("school_id", schoolId\)/);
});

test("aucune route de données n'accepte un school_id fourni par le client", () => {
  const routes = [
    "src/app/api/dashboard/route.ts",
    "src/app/api/scolarite/route.ts",
    "src/app/api/comptabilite/route.ts",
    "src/app/api/comptabilite/depense/route.ts",
    "src/app/api/students/route.ts",
    "src/app/api/courses/route.ts",
    "src/app/api/attendance/route.ts",
  ];
  for (const route of routes) {
    const src = read(route);
    // Un code malveillant chercherait à lire school_id depuis les query params
    // ou le corps pour l'utiliser directement dans une requête.
    assert.doesNotMatch(
      src,
      /school_id.*=.*request\.(nextUrl\.searchParams\.get|body|\.json\(\))/,
      `${route} accepte un school_id provenant du client`
    );
  }
});
