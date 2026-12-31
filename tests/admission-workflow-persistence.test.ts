import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import test from "node:test";
import {
  canonicalAdmissionWorkflowDefinition,
  parseAdmissionWorkflowDefinition,
  readAdmissionWorkflowBody,
} from "../src/lib/admission-workflow-definition.ts";
import { createAdmissionWorkflowPublicationIdentity } from "../src/lib/admission-workflow-publication-key.ts";

const migrationPath = "supabase/migrations/20270107000000_admission_workflow_versions.sql";
const alphaSchool = "00000000-0000-4000-8000-000000000001";
const betaSchool = "00000000-0000-4000-8000-000000000002";
const alphaUser = "00000000-0000-4000-8000-000000000011";
const betaUser = "00000000-0000-4000-8000-000000000012";
const workflowId = "00000000-0000-4000-8000-000000000021";

const definition = {
  id: "admission-review",
  caseType: "admissions",
  version: 1,
  initialState: "draft",
  states: ["draft", "submitted", "under_review", "accepted"],
  transitions: [{
    id: "accept",
    from: "under_review",
    to: "accepted",
    requiredPermission: "admissions.decide",
  }],
};

test("admissions workflow API parser permits only bounded Admissions definitions", () => {
  assert.deepEqual(parseAdmissionWorkflowDefinition(definition), { ok: true, definition });
  assert.deepEqual(
    parseAdmissionWorkflowDefinition({ ...definition, caseType: "finance" }),
    { ok: false, error: "type_dossier_non_compatible" },
  );
  assert.deepEqual(
    parseAdmissionWorkflowDefinition({ ...definition, initialState: "submitted" }),
    { ok: false, error: "etat_initial_admissions_non_compatible" },
  );
  assert.deepEqual(
    parseAdmissionWorkflowDefinition({ ...definition, id: "Bad Key" }),
    { ok: false, error: "definition_invalide" },
  );
  assert.deepEqual(
    parseAdmissionWorkflowDefinition({
      ...definition,
      transitions: [{
        ...definition.transitions[0],
        requiredPermission: "finance.approve",
      }],
    }),
    { ok: false, error: "permission_admissions_non_compatible" },
  );
  assert.deepEqual(
    parseAdmissionWorkflowDefinition({
      ...definition,
      transitions: [
        definition.transitions[0],
        { ...definition.transitions[0], id: "accept-again" },
      ],
    }),
    { ok: false, error: "transition_admissions_ambigue" },
  );
  assert.deepEqual(
    parseAdmissionWorkflowDefinition({
      ...definition,
      transitions: [{
        id: "submit",
        from: "draft",
        to: "submitted",
        requiredPermission: "candidate.submit",
        reasonRequired: true,
      }],
    }),
    { ok: false, error: "motif_transition_non_supporte" },
  );
  assert.deepEqual(
    parseAdmissionWorkflowDefinition({
      ...definition,
      transitions: [{
        ...definition.transitions[0],
        requiredPermission: "admissions.write",
      }],
    }),
    { ok: false, error: "transition_admissions_non_compatible" },
  );
  assert.deepEqual(
    parseAdmissionWorkflowDefinition({
      ...definition,
      states: ["submitted", ...Array.from({ length: 128 }, (_, i) => `state_${i}`)],
    }),
    { ok: false, error: "definition_invalide" },
  );
  assert.deepEqual(
    parseAdmissionWorkflowDefinition({
      ...definition,
      details: "x".repeat(256_001),
    }),
    { ok: false, error: "definition_workflow_trop_volumineuse" },
  );
});

test("workflow publication fingerprints ignore version and object-key order, not semantics", () => {
  const withCondition = {
    ...definition,
    transitions: [{
      ...definition.transitions[0],
      condition: { path: "documents.complete", operator: "equals", value: true },
    }],
  };
  const reordered = JSON.parse(JSON.stringify(withCondition)) as Record<string, unknown>;
  reordered.version = 9;
  const transition = (reordered.transitions as Array<Record<string, unknown>>)[0]!;
  transition.condition = { value: true, operator: "equals", path: "documents.complete" };

  assert.equal(
    canonicalAdmissionWorkflowDefinition(withCondition),
    canonicalAdmissionWorkflowDefinition(reordered),
  );
  assert.notEqual(
    canonicalAdmissionWorkflowDefinition(withCondition),
    canonicalAdmissionWorkflowDefinition({
      ...withCondition,
      transitions: [{
        ...withCondition.transitions[0],
        condition: { path: "documents.approved", operator: "equals", value: true },
      }],
    }),
  );
  assert.equal(canonicalAdmissionWorkflowDefinition({ ...definition, caseType: "finance" }), null);
});

test("workflow publication identity is deterministic per tenant workflow and semantic draft", async () => {
  const reordered = {
    transitions: [{
      requiredPermission: "admissions.decide",
      to: "accepted",
      from: "under_review",
      id: "accept",
    }],
    states: definition.states,
    initialState: "draft",
    version: 7,
    caseType: "admissions",
    id: "admission-review",
  };
  const identity = await createAdmissionWorkflowPublicationIdentity(workflowId, definition);
  assert.ok(identity);
  assert.match(identity.idempotencyKey, /^[a-f0-9]{64}$/);
  assert.match(identity.contentHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(await createAdmissionWorkflowPublicationIdentity(workflowId, reordered), identity);
  assert.notDeepEqual(await createAdmissionWorkflowPublicationIdentity(`${workflowId}-other`, definition), identity);
  assert.notDeepEqual(await createAdmissionWorkflowPublicationIdentity(workflowId, {
    ...definition,
    transitions: [{
      ...definition.transitions[0],
      to: "rejected",
    }],
  }), identity);
});

test("workflow request parser bounds the body before JSON parsing", async () => {
  const valid = await readAdmissionWorkflowBody(new Request("https://example.test", {
    method: "POST",
    body: JSON.stringify({ definition }),
  }));
  assert.deepEqual(valid, { definition });

  const oversized = await readAdmissionWorkflowBody(new Request("https://example.test", {
    method: "POST",
    body: JSON.stringify({ padding: "x".repeat(512_001) }),
  }));
  assert.equal(oversized, null);
});

test("admissions workflow routes authorize role and entitlement before tenant data access", () => {
  const files = [
    "src/app/api/schools/[slug]/admissions/workflows/route.ts",
    "src/app/api/schools/[slug]/admissions/workflows/[workflowId]/route.ts",
    "src/app/api/schools/[slug]/admissions/workflows/[workflowId]/publish/route.ts",
    "src/app/api/schools/[slug]/admissions/workflows/[workflowId]/activate/route.ts",
    "src/app/api/schools/[slug]/admissions/workflows/[workflowId]/simulate/route.ts",
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /authorizeAdmissionWorkflowRequest\(request,\s*slug\)/, file);
    if (file.endsWith("/activate/route.ts")) {
      assert.match(source, /\.rpc\("activate_admission_workflow"/, file);
    } else {
      assert.match(source, /school\.id/, file);
      assert.match(source, /\.eq\("school_id", access\.school\.id\)/, file);
    }
  }

  const helper = readFileSync("src/lib/admission-workflow-route.ts", "utf8");
  assert.match(helper, /authorizeAcademicRequestAny\(request,\s*slug,\s*\["admissions_write"\]\)/);
  assert.match(helper, /requireModuleAccessFromSchoolAccess\(auth\.access,\s*"admissions"\)/);

  const publish = readFileSync(
    "src/app/api/schools/[slug]/admissions/workflows/[workflowId]/publish/route.ts",
    "utf8",
  );
  assert.match(publish, /idempotency-key/i);
  assert.match(publish, /publish_idempotency_key/);
  assert.match(publish, /publish_request_hash/);
  assert.match(publish, /x-workflow-content-hash/i);
  assert.match(publish, /brouillon_modifie_recharger/);
  assert.match(publish, /idempotent:\s*true/);
  assert.ok(
    publish.indexOf(".eq(\"publish_idempotency_key\", idempotencyKey)")
      < publish.indexOf("const version = (latest?.version ?? 0) + 1"),
    "publication retries must be looked up before allocating another version",
  );
  assert.ok(
    publish.indexOf("if (previousPublication)")
      < publish.indexOf("if (expectedRequestHash && expectedRequestHash !== currentDraftHash)"),
    "an exact retry must return its published snapshot even if a newer draft now exists",
  );
  assert.match(publish, /cle_idempotence_reutilisee/);
});

test("workflow editor uses guarded tenant APIs and stays out of the demo", () => {
  const editor = readFileSync("src/components/schools/AdmissionWorkflowAdmin.tsx", "utf8");
  assert.match(editor, /\/publish/);
  assert.match(editor, /Idempotency-Key/);
  assert.match(editor, /X-Workflow-Content-Hash/);
  assert.match(editor, /\/activate/);
  assert.match(editor, /\/simulate/);
  assert.match(editor, /capacités hypothétiques/i);

  const workspace = readFileSync("src/components/schools/AdmissionsWorkspace.tsx", "utf8");
  assert.match(workspace, /!isDemo\s*&&\s*roleCanAccess\(role,\s*"admissions_write"\)/);
  assert.match(workspace, /<AdmissionWorkflowAdmin slug=\{slug\}\s*\/>/);
});

test("migration enforces tenant RLS, subscription and module entitlement, immutable version ACL", async () => {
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
      insert into public.schools values ('${alphaSchool}'), ('${betaSchool}');
      insert into auth.users values ('${alphaUser}'), ('${betaUser}');
      insert into public.school_entitlements values
        ('${alphaSchool}', array['admissions']),
        ('${betaSchool}', array['core']);
      insert into public.school_subscriptions values
        ('${alphaSchool}', 'active', now() + interval '1 year'),
        ('${betaSchool}', 'active', now() + interval '1 year');
    `);
    await db.exec(readFileSync(migrationPath, "utf8"));
    await db.exec(readFileSync(
      "supabase/migrations/20270109000000_admission_workflow_publish_idempotency.sql",
      "utf8",
    ));

    const asAlpha = async (role = "admissions") => db.exec(`
      reset role;
      select set_config('request.jwt.claim.sub', '${alphaUser}', false);
      select set_config('test.school_id', '${alphaSchool}', false);
      select set_config('test.school_role', '${role}', false);
      set role authenticated;
    `);
    await asAlpha();
    await db.query(
      `insert into public.admission_workflows
         (id, school_id, workflow_key, draft_definition, draft_updated_by)
       values ($1, $2, 'admission-review', $3::jsonb, $4)`,
      [workflowId, alphaSchool, JSON.stringify(definition), alphaUser],
    );
    await db.query(
      `insert into public.admission_workflow_versions
         (workflow_id, school_id, version, definition, published_by)
       values ($1, $2, 1, $3::jsonb, $4)`,
      [workflowId, alphaSchool, JSON.stringify(definition), alphaUser],
    );
    const changedDraft = {
      ...definition,
      transitions: [{
        ...definition.transitions[0],
        requiredPermission: "admissions.review",
      }],
    };
    await db.query(
      `update public.admission_workflows
       set draft_definition = $1::jsonb, updated_at = now()
       where id = $2 and school_id = $3`,
      [JSON.stringify(changedDraft), workflowId, alphaSchool],
    );
    const snapshot = await db.query<{ definition: typeof definition }>(
      `select definition from public.admission_workflow_versions
       where workflow_id = $1 and school_id = $2 and version = 1`,
      [workflowId, alphaSchool],
    );
    assert.deepEqual(snapshot.rows[0]?.definition, definition);
    await assert.rejects(
      db.query(
        `insert into public.admission_workflow_versions
           (workflow_id, school_id, version, definition, published_by)
         values ($1, $2, 2, $3::jsonb, $4)`,
        [workflowId, alphaSchool, JSON.stringify(definition), alphaUser],
      ),
      /check constraint/,
    );
    await db.query(
      `insert into public.admission_workflow_versions
         (workflow_id, school_id, version, definition, published_by,
          publish_idempotency_key, publish_request_hash)
       values ($1, $2, 2, $3::jsonb, $4, 'retry-publication-001', repeat('a', 64))`,
      [workflowId, alphaSchool, JSON.stringify({ ...definition, version: 2 }), alphaUser],
    );
    await assert.rejects(
      db.query(
        `insert into public.admission_workflow_versions
           (workflow_id, school_id, version, definition, published_by,
            publish_idempotency_key, publish_request_hash)
         values ($1, $2, 3, $3::jsonb, $4, 'retry-publication-001', repeat('a', 64))`,
        [workflowId, alphaSchool, JSON.stringify({ ...definition, version: 3 }), alphaUser],
      ),
      /duplicate key value violates unique constraint/,
    );
    await assert.rejects(
      db.query(
        `insert into public.admission_workflow_versions
           (workflow_id, school_id, version, definition, published_by,
            publish_idempotency_key, publish_request_hash)
         values ($1, $2, 3, $3::jsonb, $4, 'missing-hash-001', null)`,
        [workflowId, alphaSchool, JSON.stringify({ ...definition, version: 3 }), alphaUser],
      ),
      /check constraint/,
    );
    await assert.rejects(
      db.query(
        `insert into public.admission_workflow_versions
           (workflow_id, school_id, version, definition, published_by)
         values ($1, $2, 2, $3::jsonb, $4)`,
        [workflowId, alphaSchool, JSON.stringify({ ...definition, id: "another-flow", version: 2 }), alphaUser],
      ),
      /row-level security policy/,
    );

    const alphaRows = await db.query("select school_id, version from public.admission_workflow_versions order by version");
    assert.deepEqual(alphaRows.rows, [
      { school_id: alphaSchool, version: 1 },
      { school_id: alphaSchool, version: 2 },
    ]);
    await assert.rejects(
      db.exec(`update public.admission_workflow_versions set version = 2 where workflow_id = '${workflowId}'`),
      /permission denied/,
    );
    await assert.rejects(
      db.exec(`delete from public.admission_workflow_versions where workflow_id = '${workflowId}'`),
      /permission denied/,
    );

    await db.exec(`
      reset role;
      select set_config('request.jwt.claim.sub', '${betaUser}', false);
      select set_config('test.school_id', '${betaSchool}', false);
      select set_config('test.school_role', 'admissions', false);
      set role authenticated;
    `);
    const betaRows = await db.query("select * from public.admission_workflows");
    assert.deepEqual(betaRows.rows, []);
    await assert.rejects(
      db.query(
        `insert into public.admission_workflows
           (school_id, workflow_key, draft_definition, draft_updated_by)
         values ($1, 'admission-review', $2::jsonb, $3)`,
        [betaSchool, JSON.stringify(definition), betaUser],
      ),
      /row-level security policy/,
    );

    await db.exec(`
      reset role;
      select set_config('request.jwt.claim.sub', '${alphaUser}', false);
      select set_config('test.school_id', '${alphaSchool}', false);
      select set_config('test.school_role', 'teacher', false);
      set role authenticated;
    `);
    const unauthorizedRows = await db.query("select * from public.admission_workflows");
    assert.deepEqual(unauthorizedRows.rows, []);
    await assert.rejects(
      db.query(
        `insert into public.admission_workflows
           (school_id, workflow_key, draft_definition, draft_updated_by)
         values ($1, 'another-flow', $2::jsonb, $3)`,
        [alphaSchool, JSON.stringify({ ...definition, id: "another-flow" }), alphaUser],
      ),
      /row-level security policy/,
    );
  } finally {
    await db.close();
  }
});
