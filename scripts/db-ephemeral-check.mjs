#!/usr/bin/env node
/**
 * Harnais PostgreSQL éphémère reproductible (boucle UNIVIA, 2026-12-18).
 *
 * Applique `supabase/schema.sql` puis toutes les migrations dans l'ordre
 * sur une base PostgreSQL jetable locale (PGlite, WASM, devDependency
 * uniquement — jamais dans le bundle production), avec des stubs
 * `auth`/`storage`/rôles et des données 100 % fictives. Vérifie ensuite
 * l'inventaire RLS et des assertions d'isolation deux tenants.
 *
 * Usage : npm run db:check:ephemeral
 * Sortie non nulle et bruyante si une migration casse ou si une
 * assertion RLS échoue. Commande séparée de `npm test` (durée ~1 min).
 *
 * Limites honnêtes : stubs Auth/Storage, pas d'advisors Supabase, pas de
 * données ni volumes réels. Ce harnais ne remplace ni l'application
 * Production autorisée ni une recette métier.
 */
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATIONS_DIR = path.join(ROOT, "supabase", "migrations");
const SCHEMA_SQL = path.join(ROOT, "supabase", "schema.sql");

/**
 * Échecs tolérés et documentés : ces deux migrations recréent des objets
 * déjà présents dans le snapshot `schema.sql`. Toute autre erreur, ou
 * une erreur différente sur ces fichiers, fait échouer le harnais.
 */
const KNOWN_DUPLICATES = new Map([
  [
    "20261125020535_academic_management_dev_roles.sql",
    'policy "users can read own application role" for table "app_user_roles" already exists',
  ],
  [
    "20261130090000_teacher_class_attendance.sql",
    'constraint "teacher_activity_session_check" for relation "teacher_activities" already exists',
  ],
]);

const STUBS = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema storage;
create schema extensions;
create schema private;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}',
  raw_app_meta_data jsonb default '{}',
  aud text,
  role text,
  created_at timestamptz default now()
);
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
create or replace function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
create table storage.buckets (
  id text primary key, name text, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[],
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id), name text, owner uuid,
  metadata jsonb default '{}',
  created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[]
  language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
create or replace function storage.filename(name text) returns text
  language sql immutable as
  $$ select (string_to_array(name, '/'))[array_length(string_to_array(name, '/'), 1)] $$;
create or replace function storage.extension(name text) returns text
  language sql immutable as
  $$ select split_part((string_to_array(name, '/'))[array_length(string_to_array(name, '/'), 1)], '.', 2) $$;
grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant all on all tables in schema auth, storage to service_role;
grant select on auth.users to authenticated;
`;

let failures = 0;
function check(name, condition, detail = "") {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.error(`  FAIL ${name}${detail ? ` :: ${detail}` : ""}`);
  }
}

const db = new PGlite();

console.log("[1/4] Stubs auth/storage/rôles");
await db.exec(STUBS);

console.log("[2/4] schema.sql + migrations dans l'ordre");
await db.exec(fs.readFileSync(SCHEMA_SQL, "utf8"));
const files = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql") && !f.startsWith("_"))
  .sort();
let applied = 0;
const tolerated = [];
for (const file of files) {
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
  try {
    await db.exec(sql);
    applied += 1;
  } catch (error) {
    try {
      await db.exec("rollback");
    } catch {
      /* aucune transaction ouverte */
    }
    const message = String(error?.message ?? error);
    if (KNOWN_DUPLICATES.get(file) === message) {
      tolerated.push(file);
    } else {
      failures += 1;
      console.error(`  FAIL migration ${file} :: ${message.slice(0, 300)}`);
    }
  }
}
console.log(
  `  migrations appliquées : ${applied}/${files.length}` +
    (tolerated.length
      ? ` (doublons snapshot tolérés : ${tolerated.join(", ")})`
      : "")
);
check("toutes les migrations s'appliquent (hors doublons documentés)",
  applied + tolerated.length === files.length);

console.log("[3/4] Inventaire RLS");
const inventory = (
  await db.query(`
    select
      (select count(*) from pg_tables where schemaname = 'public') as tables,
      (select count(*) from pg_tables where schemaname = 'public' and rowsecurity) as rls_tables,
      (select count(*) from pg_policies where schemaname = 'public') as policies
  `)
).rows[0];
console.log(
  `  tables publiques=${inventory.tables} avec RLS=${inventory.rls_tables} policies=${inventory.policies}`
);
check("toutes les tables publiques ont RLS activé",
  Number(inventory.tables) > 0 &&
    Number(inventory.tables) === Number(inventory.rls_tables));
check("des policies RLS existent", Number(inventory.policies) > 0);

console.log("[4/4] Assertions RLS deux tenants (données fictives)");
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const dirA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const accA = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const dirB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const stuA = "a1111111-1111-1111-1111-111111111111";
const stuB = "b2222222-2222-2222-2222-222222222222";
const classA = "c1111111-1111-1111-1111-111111111111";
const classB = "c2222222-2222-2222-2222-222222222222";
const feeA = "f1111111-1111-1111-1111-111111111111";
const feeB = "f2222222-2222-2222-2222-222222222222";

await db.exec(`
  insert into auth.users(id, email) values
    ('${dirA}', 'dir-a@fictif.test'),
    ('${accA}', 'acc-a@fictif.test'),
    ('${dirB}', 'dir-b@fictif.test');
  insert into public.schools(id, name, slug) values
    ('${A}', 'École fictive A', 'fictive-a'),
    ('${B}', 'École fictive B', 'fictive-b');
  insert into public.school_memberships(school_id, user_id, role, status) values
    ('${A}', '${dirA}', 'director', 'active'),
    ('${A}', '${accA}', 'accountant', 'active'),
    ('${B}', '${dirB}', 'director', 'active');
  select set_config('request.jwt.claim.sub', '${dirA}', false);
  insert into public.classes(id, nom, school_id) values ('${classA}', 'Classe fictive A', '${A}');
  insert into public.students(id, nom, prenom, school_id, classe_id)
    values ('${stuA}', 'FictifA', 'Test', '${A}', '${classA}');
  insert into public.fees(id, classe_id, libelle, annee_scolaire, montant_gnf, school_id)
    values ('${feeA}', '${classA}', 'Frais fictif', '2026-2027', 1000, '${A}');
  insert into public.payments(student_id, fee_id, school_id, montant_gnf, validation_status)
    values ('${stuA}', '${feeA}', '${A}', 1000, 'pending');
  select set_config('request.jwt.claim.sub', '${dirB}', false);
  insert into public.classes(id, nom, school_id) values ('${classB}', 'Classe fictive B', '${B}');
  insert into public.students(id, nom, prenom, school_id, classe_id)
    values ('${stuB}', 'FictifB', 'Test', '${B}', '${classB}');
  insert into public.fees(id, classe_id, libelle, annee_scolaire, montant_gnf, school_id)
    values ('${feeB}', '${classB}', 'Frais fictif', '2026-2027', 2000, '${B}');
  insert into public.payments(student_id, fee_id, school_id, montant_gnf, validation_status)
    values ('${stuB}', '${feeB}', '${B}', 2000, 'pending');
`);

// Grants DML ajoutés par le harnais pour isoler le comportement RLS des
// privilèges de table (les policies restent celles des migrations).
await db.exec(`
  grant select, insert, update, delete
    on public.students, public.payments, public.school_memberships, public.attendance
    to authenticated;
`);

async function asUser(uid, sql) {
  await db.exec(
    `reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`
  );
  try {
    const result = await db.query(sql);
    await db.exec("reset role;");
    return { rows: result.rows, error: null };
  } catch (error) {
    try {
      await db.exec("rollback");
    } catch {
      /* rien à annuler */
    }
    await db.exec("reset role;");
    return { rows: [], error: String(error?.message ?? error) };
  }
}

const names = (rows) => rows.map((r) => r.nom).join(",");
check("directeur A ne voit que l'élève A",
  names((await asUser(dirA, "select nom from public.students order by nom")).rows) === "FictifA");
check("directeur B ne voit que l'élève B",
  names((await asUser(dirB, "select nom from public.students order by nom")).rows) === "FictifB");
check("comptable A voit le paiement A seul",
  (await asUser(accA, "select montant_gnf from public.payments order by montant_gnf"))
    .rows.map((r) => Number(r.montant_gnf)).join(",") === "1000");
check("directeur A ne voit aucun paiement (comptable seul, #302/#304)",
  (await asUser(dirA, "select montant_gnf from public.payments")).rows.length === 0);
const crossInsert = await asUser(
  dirA,
  `insert into public.students(nom, school_id, classe_id)
   values ('Intrus', '${B}', '${classB}') returning nom`
);
check("insert croisé chez l'autre tenant refusé par RLS", crossInsert.error !== null,
  crossInsert.error ?? "aucune erreur");
const crossUpdate = await asUser(
  dirA,
  `update public.students set nom = 'Pirate' where id = '${stuB}' returning nom`
);
check("update croisé = 0 ligne", crossUpdate.rows.length === 0);
const intact = await db.query(`select nom from public.students where id = '${stuB}'`);
check("élève B intact après tentatives croisées", intact.rows[0]?.nom === "FictifB");
const memberships = await asUser(
  dirA,
  "select role, school_id from public.school_memberships"
);
check("directeur A ne voit que sa propre membership",
  memberships.rows.length === 1 && memberships.rows[0].school_id === A);

// Trigger #302 : un paiement naît pending/legacy, jamais validé d'emblée,
// et les transitions terminales sont gardées côté base.
async function expectRefused(name, sql, needle) {
  try {
    await db.exec(sql);
    check(name, false, "aucune erreur levée");
  } catch (error) {
    try {
      await db.exec("rollback");
    } catch {
      /* rien à annuler */
    }
    check(name, String(error?.message ?? error).includes(needle),
      String(error?.message ?? error).slice(0, 200));
  }
}
await expectRefused(
  "insert paiement déjà validé refusé (payment_must_start_pending)",
  `insert into public.payments(student_id, fee_id, school_id, montant_gnf, validation_status)
   values ('${stuA}', '${feeA}', '${A}', 500, 'validated')`,
  "payment_must_start_pending"
);
await expectRefused(
  "validation sans acteur refusée (payment_validation_actor_required)",
  `update public.payments set validation_status = 'validated'
   where school_id = '${A}' and validation_status = 'pending'`,
  "payment_validation_actor_required"
);
await db.exec(
  `update public.payments
   set validation_status = 'validated', validated_by = '${accA}'
   where school_id = '${A}' and validation_status = 'pending'`
);
const validated = await db.query(
  `select validation_status, validated_at is not null as stamped
   from public.payments where school_id = '${A}'`
);
check("validation attribuée et horodatée acceptée",
  validated.rows[0]?.validation_status === "validated" && validated.rows[0]?.stamped === true);
await expectRefused(
  "rejet après validation refusé (état terminal)",
  `update public.payments
   set validation_status = 'rejected', validated_by = '${accA}',
       rejection_reason = 'motif fictif'
   where school_id = '${A}'`,
  "payment_validation_transition_forbidden"
);

// Bloc B (#304/#308/#309) : état final après 20270101000000.
const blocB = (await db.query(`
  select
    (select count(*) from pg_policies where schemaname='public'
       and (coalesce(qual,'')||coalesce(with_check,'')) ilike '%is_platform_admin%') as platform_policies,
    (select count(*) from pg_policies where schemaname='public'
       and tablename='student_credit_usages'
       and policyname='finance roles manage credit usages') as credit_or_policy,
    (select count(*) from pg_policies where schemaname='public'
       and tablename='cash_closures' and cmd='INSERT'
       and coalesce(with_check,'') ilike '%admin%') as cash_admin_insert,
    (select count(*) from pg_policies where schemaname='public'
       and tablename='scholarship_documents'
       and coalesce(with_check,'') ilike '%s.school_id = s.school_id%') as scholarship_tautology,
    (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname in ('public','private') and p.prosecdef
       and (p.proconfig is null or not exists (
         select 1 from unnest(p.proconfig) c where c='search_path=""'))) as secdef_search_path,
    (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='public' and c.relkind in ('r','p','v','m','f')
       and (has_table_privilege('authenticated',c.oid,'TRUNCATE')
         or has_table_privilege('authenticated',c.oid,'REFERENCES')
         or has_table_privilege('authenticated',c.oid,'TRIGGER')
         or has_table_privilege('authenticated',c.oid,'MAINTAIN'))) as structural_grants,
    (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='public' and c.relkind in ('r','p','v','m','f')
       and has_table_privilege('anon',c.oid,'SELECT')) as anon_select
`)).rows[0];
check("aucune policy is_platform_admin (#309)", Number(blocB.platform_policies) === 0);
check("student_credit_usages sans policy OR director/admin (#304)", Number(blocB.credit_or_policy) === 0);
check("cash_closures insert sans admin", Number(blocB.cash_admin_insert) === 0);
check("scholarship_documents sans tautologie cross-tenant", Number(blocB.scholarship_tautology) === 0);
check("SECURITY DEFINER toutes search_path vide", Number(blocB.secdef_search_path) === 0,
  `restantes=${blocB.secdef_search_path}`);
check("aucun privilège structurel authenticated (#308)", Number(blocB.structural_grants) === 0);
check("aucun SELECT anon sur les tables publiques", Number(blocB.anon_select) === 0);

// Bloc métier (#314/#313) : révisions traçables prouvées en base éphémère.
const schA = "5c111111-1111-1111-1111-111111111111";
const feeA2 = "f3333333-3333-3333-3333-333333333333";
await db.exec(`
  reset role;
  insert into public.scholarships(
    id, school_id, student_id, kind, type, amount_gnf, status, reason,
    decided_by, decided_at
  ) values (
    '${schA}', '${A}', '${stuA}', 'bourse', 'fee_specific', 200, 'active',
    'Décision fictive', '${dirA}', now()
  );
  insert into public.fees(id, classe_id, libelle, annee_scolaire, montant_gnf, school_id)
    values ('${feeA2}', '${classA}', 'Frais échéancier fictif', '2026-2027', 3000, '${A}');
  insert into public.installments(
    school_id, fee_id, student_id, installment_number, total_installments,
    amount_gnf, due_date, status
  ) values
    ('${A}', '${feeA2}', '${stuA}', 1, 3, 1000, '2027-01-01', 'pending'),
    ('${A}', '${feeA2}', '${stuA}', 2, 3, 1000, '2027-02-01', 'pending'),
    ('${A}', '${feeA2}', '${stuA}', 3, 3, 1000, '2027-03-01', 'pending');
  insert into public.payments(student_id, fee_id, school_id, montant_gnf, validation_status)
    values ('${stuA}', '${feeA2}', '${A}', 1000, 'pending');
  update public.payments
     set validation_status = 'validated', validated_by = '${accA}'
   where school_id = '${A}' and fee_id = '${feeA2}';
`);
const schRefused = await asUser(
  accA,
  `select public.modify_scholarship_decision(
     '${schA}', 'bourse', null, 300, 'Motif fictif', 'Modification fictive',
     null, null, null) as result`
);
check("comptable ne modifie pas une décision de bourse (#314)",
  String(schRefused.error ?? "").includes("permission_direction_requise"),
  schRefused.error ?? "aucune erreur");
const schModified = await asUser(
  dirA,
  `select public.modify_scholarship_decision(
     '${schA}', 'bourse', null, 300, 'Motif fictif révisé',
     'Modification fictive', null, null, null) as result`
);
check("Direction modifie en nouvelle révision (#314)",
  schModified.error === null &&
    Number(schModified.rows[0]?.result?.revision) === 2 &&
    schModified.rows[0]?.result?.supersedes_id === schA,
  schModified.error ?? JSON.stringify(schModified.rows[0] ?? {}));
const schOld = await db.query(
  `select status, superseded_by_id is not null as linked
     from public.scholarships where id = '${schA}'`
);
check("ancienne décision superseded et conservée (#314)",
  schOld.rows[0]?.status === "superseded" && schOld.rows[0]?.linked === true);
const newSchId = schModified.rows[0]?.result?.id;
await db.exec(`
  reset role;
  insert into public.scholarship_applications(
    school_id, scholarship_id, student_id, fee_id, initial_amount_gnf,
    advantage_amount_gnf, remaining_amount_gnf, applied_by
  ) values ('${A}', '${newSchId}', '${stuA}', '${feeA2}', 3000, 300, 2700, '${accA}');
`);
const schAppliedRefused = await asUser(
  dirA,
  `select public.modify_scholarship_decision(
     '${newSchId}', 'bourse', null, 400, 'Motif fictif',
     'Modification fictive', null, null, null) as result`
);
check("décision déjà appliquée non modifiable (#314)",
  String(schAppliedRefused.error ?? "").includes(
    "avantage_deja_applique_modification_refusee"
  ),
  schAppliedRefused.error ?? "aucune erreur");

const planRefused = await asUser(
  dirA,
  `select public.modify_installment_plan(
     '${stuA}', '${feeA2}', 2, '2027-02-01', 30, 'Motif fictif') as result`
);
check("Direction ne modifie pas un échéancier (#313)",
  String(planRefused.error ?? "").includes("permission_finance_requise"),
  planRefused.error ?? "aucune erreur");
const planModified = await asUser(
  accA,
  `select public.modify_installment_plan(
     '${stuA}', '${feeA2}', 2, '2027-02-01', 30, 'Report fictif') as result`
);
const planResult = planModified.rows[0]?.result ?? {};
check("échéancier révisé sur reste dû exact 1700 (#313)",
  planModified.error === null &&
    Number(planResult.remaining_gnf) === 1700 &&
    Number(planResult.coverage_gnf) === 1300 &&
    Number(planResult.plan_revision) === 2 &&
    (planResult.installments ?? []).reduce(
      (sum, entry) => sum + Number(entry.amount_gnf), 0
    ) === 1700,
  planModified.error ?? JSON.stringify(planResult));
const planCancelled = await asUser(
  accA,
  `select public.cancel_installment_plan(
     '${stuA}', '${feeA2}', 'Annulation fictive') as result`
);
check("échéancier annulé avec historique (#313)",
  planCancelled.error === null &&
    Number(planCancelled.rows[0]?.result?.cancelled_count) === 2,
  planCancelled.error ?? JSON.stringify(planCancelled.rows[0] ?? {}));
const planHistory = await db.query(`
  select
    (select count(*) from public.installments
      where school_id = '${A}' and fee_id = '${feeA2}'
        and status = 'superseded') as superseded,
    (select count(*) from public.installments
      where school_id = '${A}' and fee_id = '${feeA2}'
        and status = 'cancelled') as cancelled,
    (select count(*) from public.installment_plan_changes
      where school_id = '${A}' and fee_id = '${feeA2}') as changes
`);
check("historique échéancier conservé, rien supprimé (#313)",
  Number(planHistory.rows[0]?.superseded) === 3 &&
    Number(planHistory.rows[0]?.cancelled) === 2 &&
    Number(planHistory.rows[0]?.changes) === 2,
  JSON.stringify(planHistory.rows[0] ?? {}));

// Crédit étudiant (#303) : les caractères LIKE dans une clé opaque ne
// doivent pas faire rejouer l'opération d'une autre clé.
const creditApplyFee = "f4444444-4444-4444-4444-444444444444";
const creditApplyClass = "c4444444-4444-4444-4444-444444444444";
const creditApplyStudent = "a4444444-4444-4444-4444-444444444444";
await db.exec(`
  reset role;
  insert into public.classes(id, nom, school_id)
    values ('${creditApplyClass}', 'Classe crédit fictive', '${A}');
  insert into public.students(id, nom, prenom, school_id, classe_id)
    values ('${creditApplyStudent}', 'CréditFictif', 'Test', '${A}', '${creditApplyClass}');
  insert into public.fees(id, classe_id, libelle, annee_scolaire, montant_gnf, school_id)
    values ('${creditApplyFee}', '${creditApplyClass}', 'Frais crédit fictif', '2026-2027', 5000, '${A}');
  insert into public.student_credit_ledger(
    school_id, student_id, entry_type, amount_gnf, fee_id, idempotency_key, created_by
  ) values
    ('${A}', '${creditApplyStudent}', 'credit_created', 500, '${creditApplyFee}', 'credit:fixture:303a', '${accA}');
`);
const creditApplyFirst = await asUser(
  accA,
  `select fee_id, applied_gnf, remaining_due_gnf from public.apply_student_credit('${creditApplyStudent}', 'wildXcard')`
);
const creditApplyReplay = await asUser(
  accA,
  `select fee_id, applied_gnf, remaining_due_gnf from public.apply_student_credit('${creditApplyStudent}', 'wildXcard')`
);
await db.exec(`
  reset role;
  insert into public.student_credit_ledger(
    school_id, student_id, entry_type, amount_gnf, fee_id, idempotency_key, created_by
  ) values ('${A}', '${creditApplyStudent}', 'correction', 125, '${creditApplyFee}', 'credit:fixture:303b', '${accA}');
`);
const creditApplyDifferentKey = await asUser(
  accA,
  `select fee_id, applied_gnf from public.apply_student_credit('${creditApplyStudent}', 'wild_card')`
);
await db.exec(`
  reset role;
  insert into public.student_credit_ledger(
    school_id, student_id, entry_type, amount_gnf, fee_id, idempotency_key, created_by
  ) values ('${A}', '${creditApplyStudent}', 'correction', 75, '${creditApplyFee}', 'credit:fixture:303c', '${accA}');
`);
const creditApplyPercentKey = await asUser(
  accA,
  `select fee_id, applied_gnf from public.apply_student_credit('${creditApplyStudent}', 'wild%card')`
);
const creditApplyWrites = await db.query(`
  select count(*) as count, coalesce(sum(amount_gnf), 0) as total
  from public.student_credit_ledger
  where school_id = '${A}' and student_id = '${creditApplyStudent}'
    and fee_id = '${creditApplyFee}' and entry_type = 'credit_applied'
`);
check("crédit: clé identique rejouée une seule fois (#303)",
  creditApplyFirst.error === null &&
    creditApplyReplay.error === null &&
  creditApplyDifferentKey.error === null &&
    creditApplyPercentKey.error === null &&
    Number(creditApplyFirst.rows[0]?.applied_gnf) === 500 &&
    Number(creditApplyFirst.rows[0]?.remaining_due_gnf) === 4500 &&
    Number(creditApplyReplay.rows[0]?.applied_gnf) === 500 &&
    Number(creditApplyWrites.rows[0]?.count) === 3 &&
    Number(creditApplyWrites.rows[0]?.total) === 700,
  `first=${creditApplyFirst.error ?? JSON.stringify(creditApplyFirst.rows)}, replay=${creditApplyReplay.error ?? JSON.stringify(creditApplyReplay.rows)}, underscore=${creditApplyDifferentKey.error ?? JSON.stringify(creditApplyDifferentKey.rows)}, percent=${creditApplyPercentKey.error ?? JSON.stringify(creditApplyPercentKey.rows)}, writes=${JSON.stringify(creditApplyWrites.rows[0] ?? {})}`);
check("crédit: le rejeu conserve le reliquat dû (#303)",
  creditApplyReplay.error === null &&
    Number(creditApplyReplay.rows[0]?.remaining_due_gnf) === 4500,
  creditApplyReplay.error ?? JSON.stringify(creditApplyReplay.rows));
check("crédit: underscore littéral ne rejoue pas une autre clé (#303)",
  creditApplyDifferentKey.error === null &&
    Number(creditApplyDifferentKey.rows[0]?.applied_gnf) === 125,
  creditApplyDifferentKey.error ?? JSON.stringify(creditApplyDifferentKey.rows));
check("crédit: pourcentage littéral ne rejoue pas une autre clé (#303)",
  creditApplyPercentKey.error === null &&
    Number(creditApplyPercentKey.rows[0]?.applied_gnf) === 75,
  creditApplyPercentKey.error ?? JSON.stringify(creditApplyPercentKey.rows));
const creditLedgerAccountantRead = await asUser(
  accA,
  `select count(*) as count from public.student_credit_ledger
   where school_id = '${A}' and student_id = '${creditApplyStudent}'`
);
const creditLedgerDirectorRead = await asUser(
  dirA,
  `select count(*) as count from public.student_credit_ledger
   where school_id = '${A}' and student_id = '${creditApplyStudent}'`
);
const creditLedgerOtherTenantRead = await asUser(
  dirB,
  `select count(*) as count from public.student_credit_ledger
   where school_id = '${A}' and student_id = '${creditApplyStudent}'`
);
check("crédit: comptable lit le ledger de son établissement (#303)",
  creditLedgerAccountantRead.error === null &&
    Number(creditLedgerAccountantRead.rows[0]?.count) === 6,
  creditLedgerAccountantRead.error ?? JSON.stringify(creditLedgerAccountantRead.rows));
check("crédit: direction ne lit pas le ledger détaillé (#303)",
  creditLedgerDirectorRead.error === null &&
    Number(creditLedgerDirectorRead.rows[0]?.count) === 0,
  creditLedgerDirectorRead.error ?? JSON.stringify(creditLedgerDirectorRead.rows));
check("crédit: autre établissement ne lit pas le ledger (#303)",
  creditLedgerOtherTenantRead.error === null &&
    Number(creditLedgerOtherTenantRead.rows[0]?.count) === 0,
  creditLedgerOtherTenantRead.error ?? JSON.stringify(creditLedgerOtherTenantRead.rows));
const creditLedgerDirectorInsert = await asUser(
  dirA,
  `insert into public.student_credit_ledger(
     school_id, student_id, entry_type, amount_gnf, fee_id, idempotency_key, created_by
   ) values (
     '${A}', '${creditApplyStudent}', 'correction', 1, '${creditApplyFee}',
     'credit:denied:303', '${dirA}'
   ) returning id`
);
check("crédit: rôle non comptable ne peut pas écrire le ledger (#303)",
  creditLedgerDirectorInsert.error !== null,
  creditLedgerDirectorInsert.error ?? "aucune erreur levée");

// Une échéance facultative plus proche ne doit jamais passer devant un frais
// obligatoire lors de l'affectation automatique du crédit.
const creditPriorityStudent = "a4444444-4444-4444-4444-444444444445";
const creditPriorityClass = "c4444444-4444-4444-4444-444444444445";
const creditMandatoryFee = "f4444444-4444-4444-4444-444444444445";
const creditOptionalFee = "f4444444-4444-4444-4444-444444444446";
await db.exec(`
  reset role;
  insert into public.classes(id, nom, school_id)
    values ('${creditPriorityClass}', 'Classe priorité fictive', '${A}');
  insert into public.students(id, nom, prenom, school_id, classe_id)
    values ('${creditPriorityStudent}', 'PrioritéFictive', 'Test', '${A}', '${creditPriorityClass}');
  insert into public.fees(id, classe_id, libelle, annee_scolaire, montant_gnf, school_id, echeance, category)
    values
      ('${creditMandatoryFee}', '${creditPriorityClass}', 'Frais obligatoire fictif', '2026-2027', 5000, '${A}', '2027-02-01', 'mandatory'),
      ('${creditOptionalFee}', '${creditPriorityClass}', 'Frais facultatif fictif', '2026-2027', 5000, '${A}', '2027-01-01', 'optional');
  insert into public.student_credit_ledger(
    school_id, student_id, entry_type, amount_gnf, fee_id, idempotency_key, created_by
  ) values
    ('${A}', '${creditPriorityStudent}', 'credit_created', 6000, '${creditMandatoryFee}', 'credit:fixture:303-priority', '${accA}');
`);
const creditPriorityAllocations = await asUser(
  accA,
  `select fee_id, applied_gnf, remaining_due_gnf
   from public.apply_student_credit('${creditPriorityStudent}', 'priority-key')`
);
check("crédit: les frais obligatoires précèdent les facultatifs (#303)",
  creditPriorityAllocations.error === null &&
    creditPriorityAllocations.rows[0]?.fee_id === creditMandatoryFee &&
    Number(creditPriorityAllocations.rows[0]?.applied_gnf) === 5000 &&
    creditPriorityAllocations.rows[1]?.fee_id === creditOptionalFee &&
    Number(creditPriorityAllocations.rows[1]?.applied_gnf) === 1000,
  creditPriorityAllocations.error ?? JSON.stringify(creditPriorityAllocations.rows));

await db.close();

if (failures > 0) {
  console.error(`\nÉCHEC harnais PG éphémère : ${failures} problème(s).`);
  process.exit(1);
}
console.log("\nHarnais PG éphémère : tout est vert.");
