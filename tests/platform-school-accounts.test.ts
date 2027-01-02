import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  generateTemporaryPassword,
  isSchoolAccountRole,
  mustChangePassword,
  parseCreateSchoolAccount,
} from "../src/lib/platform-school-accounts.ts";

const SCHOOL = "123e4567-e89b-42d3-a456-426614174000";

test("phase 3 : mot de passe temporaire fort, unique, sans caractères ambigus", () => {
  const a = generateTemporaryPassword();
  const b = generateTemporaryPassword();
  assert.equal(a.length, 20);
  assert.notEqual(a, b);
  assert.doesNotMatch(a, /[0O1lI]/);
  assert.match(a, /^[A-Za-z2-9]+$/);
});

test("phase 3 : rôles d'école fermés, jamais dev/admin plateforme", () => {
  for (const role of ["director", "admin", "accountant", "registrar", "teacher", "admissions", "attendance_agent"]) {
    assert.equal(isSchoolAccountRole(role), true, role);
  }
  assert.equal(isSchoolAccountRole("dev"), false);
  assert.equal(isSchoolAccountRole("student"), false);
  assert.equal(isSchoolAccountRole("super_admin"), false);
});

test("phase 3 : validation création compte (email, rôle, école)", () => {
  const ok = parseCreateSchoolAccount({
    email: "  Directeur@Ecole-Test.gn ",
    full_name: "Awa Test",
    role: "director",
    school_id: SCHOOL,
  });
  assert.deepEqual(ok, {
    email: "directeur@ecole-test.gn",
    fullName: "Awa Test",
    role: "director",
    schoolId: SCHOOL,
    confirmSecondDirector: false,
  });
  assert.equal(parseCreateSchoolAccount({ email: "pas-un-email", role: "director", school_id: SCHOOL }), null);
  assert.equal(parseCreateSchoolAccount({ email: "a@b.gn", role: "dev", school_id: SCHOOL }), null);
  assert.equal(parseCreateSchoolAccount({ email: "a@b.gn", role: "director", school_id: "principal" }), null);
  assert.equal(
    parseCreateSchoolAccount({ email: "a@b.gn", role: "director", school_id: SCHOOL, confirm_second_director: true })
      ?.confirmSecondDirector,
    true,
  );
});

test("phase 3 : drapeau changement obligatoire lu dans app_metadata seulement", () => {
  assert.equal(mustChangePassword({ app_metadata: { must_change_password: true } }), true);
  assert.equal(mustChangePassword({ app_metadata: {} }), false);
  assert.equal(mustChangePassword(null), false);
  // user_metadata n'est jamais consulté : l'utilisateur peut l'éditer.
  const lib = readFileSync("src/lib/platform-school-accounts.ts", "utf8");
  assert.doesNotMatch(lib, /user_metadata\?\.\[MUST_CHANGE/);
});

test("phase 3 : routes comptes gardées, temporaire jamais journalisé", () => {
  const create = readFileSync("src/app/api/platform/accounts/route.ts", "utf8");
  assert.match(create, /requirePlatformAccess/);
  assert.match(create, /generateTemporaryPassword/);
  assert.match(create, /directeur_deja_existant/);
  assert.match(create, /ecole_archivee/);
  assert.match(create, /email_deja_utilise/);
  assert.match(create, /actor_role: guard\.actor\.role/);
  // L'audit ne contient jamais la valeur du temporaire.
  assert.doesNotMatch(create, /new_data: \{[^}]*temporaryPassword/);
  assert.match(create, /temporary_password: temporaryPassword/);

  const patch = readFileSync("src/app/api/platform/accounts/[userId]/route.ts", "utf8");
  assert.match(patch, /requirePlatformAccess/);
  assert.match(patch, /reset_password/);
  assert.match(patch, /generateTemporaryPassword/);
  assert.match(patch, /dernier_directeur_protege/);
  assert.doesNotMatch(patch, /new_data: \{[^}]*temporaryPassword/);
});

test("phase 3 : changement forcé au login, APIs école bloquées, drapeau levé", () => {
  const login = readFileSync("src/app/api/auth/login/route.ts", "utf8");
  assert.match(login, /changer-mot-de-passe/);
  assert.match(login, /must_change_password/);

  const access = readFileSync("src/lib/school-access.ts", "utf8");
  assert.match(access, /mot_de_passe_temporaire_a_changer/);

  const password = readFileSync("src/app/api/auth/password/route.ts", "utf8");
  assert.match(password, /delete appMetadata\[MUST_CHANGE_PASSWORD_KEY\]/);
  assert.match(password, /body\.new_password === body\.current_password/);

  const page = readFileSync("src/app/changer-mot-de-passe/ChangePasswordForm.tsx", "utf8");
  assert.match(page, /\/api\/auth\/password/);
});
