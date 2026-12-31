import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  catalogueState,
  isPubliclyListed,
  sanitizeRequiredDocuments,
  toPublicCatalogueEntry,
} from "../src/lib/public-catalogue.ts";

/**
 * #174 — catalogue public : états de publication contrôlés par le
 * serveur, projection liste blanche, version publiée.
 */

const NOW = new Date("2026-12-17T12:00:00.000Z");

test("publication states distinguish unpublished, open, closed and archived", () => {
  assert.equal(
    catalogueState({ is_published: false, application_opens_at: null, application_closes_at: null }, NOW),
    "non_publie"
  );
  assert.equal(
    catalogueState(
      { is_published: true, application_opens_at: "2027-01-01T00:00:00Z", application_closes_at: null },
      NOW
    ),
    "non_publie"
  );
  assert.equal(
    catalogueState(
      {
        is_published: true,
        application_opens_at: "2026-12-01T00:00:00Z",
        application_closes_at: "2027-01-15T00:00:00Z",
      },
      NOW
    ),
    "ouvert"
  );
  assert.equal(
    catalogueState(
      { is_published: true, application_opens_at: null, application_closes_at: "2026-12-01T00:00:00Z" },
      NOW
    ),
    "cloture"
  );
  assert.equal(
    catalogueState(
      {
        is_published: true,
        archived_at: "2026-12-10T00:00:00Z",
        application_opens_at: null,
        application_closes_at: null,
      },
      NOW
    ),
    "archive"
  );
});

test("only open programs are publicly listed", () => {
  assert.equal(
    isPubliclyListed({ is_published: true, application_opens_at: null, application_closes_at: null }, NOW),
    true
  );
  assert.equal(
    isPubliclyListed({ is_published: false, application_opens_at: null, application_closes_at: null }, NOW),
    false
  );
  assert.equal(
    isPubliclyListed(
      { is_published: true, archived_at: "2026-12-10T00:00:00Z", application_opens_at: null, application_closes_at: null },
      NOW
    ),
    false
  );
});

test("required documents keep only bounded text labels", () => {
  assert.deepEqual(
    sanitizeRequiredDocuments([
      "Diplôme du baccalauréat",
      { label: "Relevé de notes", internal_note: "ne doit pas sortir" },
      { secret: true },
      42,
      "Diplôme du baccalauréat",
      "x".repeat(200),
    ]),
    ["Diplôme du baccalauréat", "Relevé de notes"]
  );
  assert.deepEqual(sanitizeRequiredDocuments("pas un tableau"), []);
  assert.deepEqual(sanitizeRequiredDocuments(null), []);
});

test("public projection is a whitelist tied to the published version", () => {
  const entry = toPublicCatalogueEntry(
    {
      id: "prog-1",
      is_published: true,
      publication_version: 3,
      application_opens_at: "2026-12-01T00:00:00Z",
      application_closes_at: "2027-01-15T00:00:00Z",
      application_fee_gnf: 50000,
      required_documents: ["Diplôme"],
      prerequisites: "Baccalauréat",
      contact_email: "admissions@example.test",
      contact_phone: null,
      school: { id: "s1", name: "Université Alpha", slug: "universite-alpha" },
      program: { id: "p1", name: "Licence Informatique", code: "L-INFO", degree_type: "Licence" },
      academic_year: { id: "y1", label: "2026-2027" },
    },
    NOW
  );
  assert.equal(entry.etat, "ouvert");
  assert.equal(entry.version_publiee, 3);
  assert.deepEqual(Object.keys(entry).sort(), [
    "academic_year",
    "application_closes_at",
    "application_fee_gnf",
    "application_opens_at",
    "contact_email",
    "contact_phone",
    "etat",
    "id",
    "prerequisites",
    "program",
    "required_documents",
    "school",
    "version_publiee",
  ]);
  assert.equal("max_applications" in entry, false);
});

test("migration adds archiving and published version without candidate data", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261227000009_admission_program_publication.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql, /add column if not exists archived_at timestamptz/);
  assert.match(sql, /publication_version integer not null default 0/);
  assert.doesNotMatch(sql, /public\.candidates|public\.applications/);
});

test("public route no longer exposes internal capacity", () => {
  const route = readFileSync(
    new URL("../src/app/api/admissions/programs/route.ts", import.meta.url),
    "utf8"
  );
  assert.doesNotMatch(route, /max_applications/);
  assert.match(route, /isPubliclyListed/);
  assert.match(route, /PGRST204/); // repli propre avant application de la migration
});

import {
  canAdministerCatalogue,
  cataloguePublicationTransition,
  parseCatalogueAdminConfig,
  parseCataloguePublicationAction,
} from "../src/lib/public-catalogue.ts";

test("catalogue administration is limited to director/admin/admissions", () => {
  assert.equal(canAdministerCatalogue("director"), true);
  assert.equal(canAdministerCatalogue("admin"), true);
  assert.equal(canAdministerCatalogue("admissions"), true);
  assert.equal(canAdministerCatalogue("registrar"), false);
  assert.equal(canAdministerCatalogue("accountant"), false);
  assert.equal(canAdministerCatalogue("teacher"), false);
  assert.equal(canAdministerCatalogue("attendance_agent"), false);
});

test("publication transitions are explicit and replay-safe", () => {
  assert.deepEqual(
    cataloguePublicationTransition(
      { is_published: false, archived_at: null },
      "publish",
      NOW
    ),
    { is_published: true, archived_at: null, unchanged: false }
  );
  assert.equal(
    cataloguePublicationTransition(
      { is_published: true, archived_at: null },
      "publish",
      NOW
    ).unchanged,
    true
  );
  assert.deepEqual(
    cataloguePublicationTransition(
      { is_published: true, archived_at: "2026-12-10T00:00:00Z" },
      "archive",
      NOW
    ),
    {
      is_published: false,
      archived_at: "2026-12-10T00:00:00Z",
      unchanged: false,
    }
  );
  assert.equal(parseCataloguePublicationAction("publish").ok, true);
  assert.equal(parseCataloguePublicationAction("delete").ok, false);
});

test("admin config validates period, fee, capacity and contacts", () => {
  const ok = parseCatalogueAdminConfig({
    application_opens_at: "2026-12-01T00:00:00Z",
    application_closes_at: "2027-01-15T00:00:00Z",
    application_fee_gnf: 50_000,
    max_applications: 120,
    required_documents: ["Diplôme", "Diplôme"],
    contact_email: "admissions@example.test",
  });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.config.required_documents, ["Diplôme"]);
  assert.equal(
    parseCatalogueAdminConfig({
      application_opens_at: "2027-02-01T00:00:00Z",
      application_closes_at: "2027-01-01T00:00:00Z",
    }).ok,
    false
  );
  assert.equal(parseCatalogueAdminConfig({ application_fee_gnf: -1 }).ok, false);
  assert.equal(parseCatalogueAdminConfig({ max_applications: 0 }).ok, false);
  assert.equal(
    parseCatalogueAdminConfig({ contact_email: "pas-un-email" }).ok,
    false
  );
});

test("admin routes enforce role, tenant and not-deployed fallback", () => {
  const route = readFileSync(
    new URL(
      "../src/app/api/schools/[slug]/admissions/programs/route.ts",
      import.meta.url
    ),
    "utf8"
  );
  const patch = readFileSync(
    new URL(
      "../src/app/api/schools/[slug]/admissions/programs/[id]/route.ts",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(route, /canAdministerCatalogue\(auth\.access\.role\)/);
  assert.match(route, /requireModuleAccessFromSchoolAccess\(auth\.access,\s*"admissions"\)/);
  assert.match(route, /\.eq\("school_id", access\.school\.id\)/);
  assert.match(route, /is_published: false/);
  assert.match(route, /fonctionnalite_non_deployee/);
  assert.match(patch, /canAdministerCatalogue\(access\.role\)/);
  assert.match(patch, /requireAdmissionsEntitlement\(access\)/);
  assert.equal(patch.split("requireAdmissionsEntitlement(access)").length - 1, 3);
  assert.match(patch, /cataloguePublicationTransition/);
  assert.match(patch, /\.eq\("publication_version", current\.publication_version\)/);
  assert.doesNotMatch(route + patch, /service_role|SUPABASE_SERVICE/);
});

test("admin migration grants writes, adds admissions role and version trigger", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261227000034_admission_catalogue_admin.sql",
      import.meta.url
    ),
    "utf8"
  );
  assert.match(sql, /grant insert, update on public\.admission_programs to authenticated/);
  assert.match(sql, /'director', 'admin', 'registrar', 'admissions'/);
  assert.match(sql, /guard_admission_program_publication/);
  assert.match(sql, /new\.publication_version := old\.publication_version \+ 1/);
  assert.match(sql, /new\.is_published := false/);
});

test("admin screen exposes publish/unpublish/archive and explicit states", () => {
  const component = readFileSync(
    new URL("../src/components/schools/CataloguePublicationAdmin.tsx", import.meta.url),
    "utf8"
  );
  const workspace = readFileSync(
    new URL("../src/components/schools/AdmissionsWorkspace.tsx", import.meta.url),
    "utf8"
  );
  assert.match(component, /Publier/);
  assert.match(component, /Dépublier/);
  assert.match(component, /Archiver/);
  assert.match(component, /Fonctionnalité non déployée/);
  assert.match(component, /Accès refusé/);
  assert.match(component, /Chargement du catalogue/);
  assert.match(component, /Aucune entrée de catalogue/);
  assert.match(workspace, /CataloguePublicationAdmin/);
});
