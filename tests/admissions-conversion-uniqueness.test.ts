import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const migration = read(
  "supabase/migrations/20261205000000_harden_admissions_conversion_uniqueness.sql"
);

test("la conversion lie le dossier etudiant a sa candidature d'origine", () => {
  assert.match(migration, /alter table public\.students[\s\S]*?add column if not exists candidate_id/);
  assert.match(migration, /references public\.candidates\(id\) on delete restrict/);
});

test("un candidat ne peut etre converti qu'une fois par etablissement", () => {
  assert.match(migration, /create unique index if not exists students_school_candidate_unique/);
  assert.match(
    migration,
    /on public\.students \(school_id, candidate_id\)[\s\S]*?where candidate_id is not null/
  );
});

test("le RPC de conversion est idempotent entre candidatures d'un meme candidat", () => {
  assert.match(migration, /convert_application_to_student/);
  // Retour immediat si la candidature est deja convertie.
  assert.match(migration, /converted_student_id is not null/);
  assert.match(migration, /'idempotent', true/);
  // Verification d'un dossier etudiant deja cree pour ce candidat.
  assert.match(migration, /s\.candidate_id = v_application\.candidate_id/);
  // Gestion propre d'une insertion concurrente sur l'unicite candidat.
  assert.match(migration, /exception when unique_violation then/);
  assert.match(migration, /retourne le dossier existant/);
});

test("la conversion reste reservee a la scolarite et a un candidat accepte", () => {
  assert.match(migration, /scolarity permission required/);
  assert.match(migration, /only an accepted application can be converted/);
  assert.match(migration, /official decision required before conversion/);
  assert.match(migration, /required document not verified/);
});

test("le matricule reste attribue par la base et immuable (dependance #305)", () => {
  assert.match(migration, /insert into public\.students/);
  assert.match(migration, /returning id, matricule/);
  // Le matricule est genere par le trigger de 20261202120000, pas par ce RPC.
  assert.doesNotMatch(migration, /new\.matricule :=/);
});
