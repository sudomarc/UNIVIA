import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("rotation QR génère un nouveau code et invalide l'ancien", () => {
  const source = read("src/app/api/schools/[slug]/students/[id]/qr/rotate/route.ts");
  assert.match(source, /roleCanAccess\(access\.role,\s*"academic_write"\)/);
  assert.match(source, /codeQr\s*=\s*"UV-"\s*\+\s*crypto\.randomUUID\(\)/);
  assert.match(source, /previous_qr_revoked:\s*true/);
  assert.match(source, /\.eq\("school_id",\s*access\.school\.id\)/);
  assert.match(source, /\.eq\("is_demo",\s*access\.school\.is_demo\)/);
});

test("vérification QR journalise et distingue valide, révoqué, archivé et inconnu", () => {
  const source = read("src/app/api/schools/[slug]/students/verify-qr/route.ts");
  assert.match(source, /log_student_qr_scan/);
  assert.match(source, /is_student_qr_revoked/);
  assert.match(source, /qr_revoque/);
  assert.match(source, /qr_invalide/);
  assert.match(source, /etudiant_archive/);
  assert.match(source, /p_source:\s*source/);
});

test("scan QR invalide ou révoqué journalise l'issue et ne crée pas de présence", () => {
  const source = read("src/app/api/schools/[slug]/scan/route.ts");
  assert.match(source, /is_student_qr_revoked/);
  assert.match(source, /journalScan\(revoked \? "revoked" : "invalid"/);
  assert.match(source, /qr_revoque.*qr_invalide/);
  // Le doublon est géré par la contrainte unique serveur, pas par un insert aveugle
  assert.match(source, /insertError\.code === "23505"/);
});

test("les endpoints QR exigent l'authentification tenant et le rate limiting", () => {
  const rotate = read("src/app/api/schools/[slug]/students/[id]/qr/rotate/route.ts");
  const verify = read("src/app/api/schools/[slug]/students/verify-qr/route.ts");
  const scan = read("src/app/api/schools/[slug]/scan/route.ts");
  for (const source of [rotate, verify, scan]) {
    assert.match(source, /resolveSchoolAccess|authorizeAcademicRequest/);
    assert.match(source, /applyRateLimit/);
  }
});
