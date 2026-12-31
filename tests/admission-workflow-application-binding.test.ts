import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import test from "node:test";

const alphaSchool = "10000000-0000-4000-8000-000000000001";
const alphaCandidate = "10000000-0000-4000-8000-000000000002";
const alphaAdmissions = "10000000-0000-4000-8000-000000000003";
const alphaDirector = "10000000-0000-4000-8000-000000000004";
const alphaAdmin = "10000000-0000-4000-8000-000000000005";
const alphaRegistrar = "10000000-0000-4000-8000-000000000006";
const workflowId = "10000000-0000-4000-8000-000000000010";
const versionOneId = "10000000-0000-4000-8000-000000000011";
const versionTwoId = "10000000-0000-4000-8000-000000000012";
const firstApplicationId = "10000000-0000-4000-8000-000000000021";
const secondApplicationId = "10000000-0000-4000-8000-000000000022";

const definitionV1 = {
  id: "admission-flow",
  caseType: "admissions",
  version: 1,
  initialState: "draft",
  states: ["draft", "submitted", "under_review", "accepted", "rejected", "converted"],
  transitions: [
    { id: "submit", from: "draft", to: "submitted", requiredPermission: "candidate.submit" },
    {
      id: "review",
      from: "submitted",
      to: "under_review",
      requiredPermission: "admissions.write",
      reasonRequired: true,
    },
    {
      id: "accept",
      from: "under_review",
      to: "accepted",
      requiredPermission: "admissions.decide",
      reasonRequired: true,
      condition: { path: "nom", operator: "equals", value: "Fictif" },
    },
    { id: "convert", from: "accepted", to: "converted", requiredPermission: "scolarite.convert" },
  ],
};

const definitionV2 = {
  ...definitionV1,
  version: 2,
  transitions: definitionV1.transitions.map((transition) =>
    transition.id === "review"
      ? { ...transition, requiredPermission: "admissions.decide" }
      : transition
  ),
};

test("active published Admissions versions bind immutably and gate actual application transitions", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create schema private;
      create table auth.users (id uuid primary key);
      create table public.schools (id uuid primary key);
      create table public.school_entitlements (
        school_id uuid primary key references public.schools(id),
        active_modules text[] not null
      );
      create table public.school_subscriptions (
        school_id uuid not null references public.schools(id),
        status text not null,
        current_period_end timestamptz not null
      );
      create table public.applications (
        id uuid primary key,
        school_id uuid not null references public.schools(id),
        candidate_id uuid not null references auth.users(id),
        status text not null,
        form_data jsonb not null default '{}'::jsonb,
        workflow_version_id uuid,
        decision_reason text,
        updated_at timestamptz not null default now()
      );
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function private.current_school_id() returns uuid language sql stable
        as $$ select nullif(current_setting('test.school_id', true), '')::uuid $$;
      create function private.current_school_role() returns text language sql stable
        as $$ select nullif(current_setting('test.school_role', true), '') $$;
      grant usage on schema auth, private to authenticated;
      grant execute on function auth.uid(), private.current_school_id(), private.current_school_role()
        to authenticated;
      grant select on public.school_entitlements, public.school_subscriptions to authenticated;
      grant select, insert, update on public.applications to authenticated;
      alter table public.applications enable row level security;
      create policy "test school staff and candidate access" on public.applications
        for all to authenticated
        using (
          school_id = (select private.current_school_id())
          or candidate_id = (select auth.uid())
        )
        with check (
          school_id = (select private.current_school_id())
          or candidate_id = (select auth.uid())
        );
      insert into public.schools values ('${alphaSchool}');
      insert into auth.users values
        ('${alphaCandidate}'), ('${alphaAdmissions}'), ('${alphaDirector}'),
        ('${alphaAdmin}'), ('${alphaRegistrar}');
      insert into public.school_entitlements values
        ('${alphaSchool}', array['admissions']);
      insert into public.school_subscriptions values
        ('${alphaSchool}', 'active', now() + interval '1 year');
    `);

    await db.exec(readFileSync("supabase/migrations/20270107000000_admission_workflow_versions.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20270108000000_admission_workflow_application_binding.sql", "utf8"));

    await db.query(
      `insert into public.admission_workflows
         (id, school_id, workflow_key, draft_definition, draft_updated_by)
       values ($1, $2, 'admission-flow', $3::jsonb, $4)`,
      [workflowId, alphaSchool, JSON.stringify(definitionV1), alphaDirector],
    );
    await db.query(
      `insert into public.admission_workflow_versions
         (id, workflow_id, school_id, version, definition, published_by)
       values ($1, $2, $3, 1, $4::jsonb, $5)`,
      [versionOneId, workflowId, alphaSchool, JSON.stringify(definitionV1), alphaDirector],
    );
    await db.query(
      `insert into public.admission_workflow_versions
         (id, workflow_id, school_id, version, definition, published_by)
       values ($1, $2, $3, 2, $4::jsonb, $5)`,
      [versionTwoId, workflowId, alphaSchool, JSON.stringify(definitionV2), alphaDirector],
    );

    const asActor = async (userId: string, role: string | null) => {
      await db.exec(`
        reset role;
        select set_config('request.jwt.claim.sub', '${userId}', false);
        select set_config('test.school_id', '${role === "candidate" ? "" : alphaSchool}', false);
        select set_config('test.school_role', '${role ?? ""}', false);
        set role authenticated;
      `);
    };

    await asActor(alphaAdmissions, "admissions");
    const activation = await db.query<{ result: { version: number; active: boolean } }>(
      `select public.activate_admission_workflow($1, $2) as result`,
      [workflowId, versionOneId],
    );
    assert.deepEqual(activation.rows[0]?.result, {
      workflow_id: workflowId,
      workflow_version_id: versionOneId,
      version: 1,
      active: true,
    });
    await assert.rejects(
      db.query(
        `update public.admission_workflows set active_version_id = $1 where id = $2`,
        [versionTwoId, workflowId],
      ),
      /permission denied/,
    );

    await db.exec("reset role");
    await db.query(
      `insert into public.applications (id, school_id, candidate_id, status, form_data)
       values ($1, $2, $3, 'draft', '{"nom":"Fictif"}'::jsonb)`,
      [firstApplicationId, alphaSchool, alphaCandidate],
    );
    const firstBinding = await db.query<{ workflow_version_id: string }>(
      "select workflow_version_id from public.applications where id = $1",
      [firstApplicationId],
    );
    assert.equal(firstBinding.rows[0]?.workflow_version_id, versionOneId);

    await asActor(alphaCandidate, "candidate");
    await db.query(
      `update public.applications set status = 'submitted'
       where id = $1 and candidate_id = $2`,
      [firstApplicationId, alphaCandidate],
    );
    await asActor(alphaAdmissions, "admissions");
    await assert.rejects(
      db.query(
        `update public.applications set status = 'under_review'
         where id = $1 and school_id = $2`,
        [firstApplicationId, alphaSchool],
      ),
      /workflow transition reason required/,
    );
    await db.exec(`select set_config('univia.admission_reason', 'Vérification initiale', false)`);
    await db.query(
      `update public.applications set status = 'under_review'
       where id = $1 and school_id = $2`,
      [firstApplicationId, alphaSchool],
    );

    await asActor(alphaAdmin, "admin");
    await assert.rejects(
      db.query(
        `update public.applications set status = 'accepted', decision_reason = 'Décision fictive'
         where id = $1`,
        [firstApplicationId],
      ),
      /only the institutional authority may decide/,
    );
    await asActor(alphaDirector, "director");
    await db.exec(`select set_config('univia.admission_reason', 'Décision fictive', false)`);
    await db.query(
      `update public.applications set status = 'accepted', decision_reason = 'Décision fictive'
       where id = $1`,
      [firstApplicationId],
    );
    await assert.rejects(
      db.query(
        `update public.applications set status = 'converted' where id = $1`,
        [firstApplicationId],
      ),
      /workflow permission required/,
    );
    await asActor(alphaRegistrar, "registrar");
    await db.query(
      `update public.applications set status = 'converted' where id = $1`,
      [firstApplicationId],
    );

    // Changer de version active ne réécrit pas le snapshot déjà lié au premier dossier.
    await asActor(alphaDirector, "director");
    const switched = await db.query<{ result: { version: number } }>(
      `select public.activate_admission_workflow($1, $2) as result`,
      [workflowId, versionTwoId],
    );
    assert.equal(switched.rows[0]?.result.version, 2);
    await db.exec("reset role");
    await db.query(
      `insert into public.applications (id, school_id, candidate_id, status, form_data)
       values ($1, $2, $3, 'draft', '{"nom":"Autre"}'::jsonb)`,
      [secondApplicationId, alphaSchool, alphaCandidate],
    );
    const bindings = await db.query<{ id: string; workflow_version_id: string }>(
      `select id, workflow_version_id from public.applications
       where id in ($1, $2) order by id`,
      [firstApplicationId, secondApplicationId],
    );
    assert.deepEqual(bindings.rows, [
      { id: firstApplicationId, workflow_version_id: versionOneId },
      { id: secondApplicationId, workflow_version_id: versionTwoId },
    ]);

    await asActor(alphaCandidate, "candidate");
    await db.query(
      `update public.applications set status = 'submitted'
       where id = $1 and candidate_id = $2`,
      [secondApplicationId, alphaCandidate],
    );
    await asActor(alphaAdmissions, "admissions");
    await assert.rejects(
      db.query(
        `update public.applications set status = 'under_review'
         where id = $1 and school_id = $2`,
        [secondApplicationId, alphaSchool],
      ),
      /workflow permission required/,
    );
    await asActor(alphaDirector, "director");
    await db.exec(`select set_config('univia.admission_reason', 'Vérification version 2', false)`);
    await db.query(
      `update public.applications set status = 'under_review'
       where id = $1 and school_id = $2`,
      [secondApplicationId, alphaSchool],
    );
    await assert.rejects(
      db.query(
        `update public.applications
         set status = 'accepted', decision_reason = 'Décision fictive'
         where id = $1 and school_id = $2`,
        [secondApplicationId, alphaSchool],
      ),
      /workflow transition condition not satisfied/,
    );

    await asActor(alphaAdmissions, "admissions");
    await assert.rejects(
      db.query(
        `update public.applications set workflow_version_id = $1 where id = $2`,
        [versionTwoId, firstApplicationId],
      ),
      /application workflow version is immutable/,
    );
    const firstSnapshot = await db.query<{ definition: typeof definitionV1 }>(
      `select definition from public.admission_workflow_versions where id = $1`,
      [versionOneId],
    );
    assert.deepEqual(firstSnapshot.rows[0]?.definition, definitionV1);
  } finally {
    await db.close();
  }
});
