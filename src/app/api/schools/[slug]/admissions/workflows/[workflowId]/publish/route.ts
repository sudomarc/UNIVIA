import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { tenantJson, UUID_PATTERN } from "@/lib/academic-route-auth";
import {
  canonicalAdmissionWorkflowDefinition,
  parseAdmissionWorkflowDefinition,
} from "@/lib/admission-workflow-definition";
import {
  authorizeAdmissionWorkflowRequest,
  isWorkflowTableMissing,
} from "@/lib/admission-workflow-route";

type Context = { params: Promise<{ slug: string; workflowId: string }> };
type Access = Parameters<typeof tenantJson>[0];
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/;
const PUBLISHED_COLUMNS =
  "id,workflow_id,school_id,version,definition,published_by,published_at,publish_request_hash";

function mapError(access: Parameters<typeof tenantJson>[0], code?: string) {
  const missing = isWorkflowTableMissing(code);
  return tenantJson(
    access,
    { error: missing ? "fonctionnalite_non_deployee" : "publication_indisponible" },
    { status: missing ? 503 : 500 },
  );
}

function idempotentResponse(
  access: Access,
  publication: {
    id: string;
    publish_request_hash: string | null;
    workflow_id: string;
    school_id: string;
    version: number;
    definition: unknown;
    published_by: string;
    published_at: string;
  },
  requestHash: string,
  activeVersionId: string | null,
) {
  if (publication.publish_request_hash !== requestHash) {
    return tenantJson(access, { error: "cle_idempotence_reutilisee" }, { status: 409 });
  }
  const version = {
    id: publication.id,
    workflow_id: publication.workflow_id,
    school_id: publication.school_id,
    version: publication.version,
    definition: publication.definition,
    published_by: publication.published_by,
    published_at: publication.published_at,
  };
  return tenantJson(access, {
    version,
    active: activeVersionId === publication.id,
    idempotent: true,
  });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug, workflowId } = await context.params;
  const auth = await authorizeAdmissionWorkflowRequest(request, slug);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rate = applyRateLimit(request, {
    max: 5,
    windowMs: 60_000,
    keyPrefix: "tenant:admission-workflows:publish",
  });
  if (!rate.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  if (!UUID_PATTERN.test(workflowId)) {
    return tenantJson(access, { error: "workflow_introuvable" }, { status: 404 });
  }
  const idempotencyKey = request.headers.get("idempotency-key")?.trim() ?? "";
  if (!IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    return tenantJson(access, { error: "cle_idempotence_invalide" }, { status: 400 });
  }
  const expectedRequestHash = request.headers.get("x-workflow-content-hash")?.trim() ?? "";
  if (expectedRequestHash && !/^[0-9a-f]{64}$/.test(expectedRequestHash)) {
    return tenantJson(access, { error: "empreinte_contenu_invalide" }, { status: 400 });
  }

  const { data: workflow, error: workflowError } = await access.supabase
    .from("admission_workflows")
    .select("id,school_id,draft_definition,active_version_id")
    .eq("id", workflowId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (workflowError) return mapError(access, workflowError.code);
  if (!workflow) return tenantJson(access, { error: "workflow_introuvable" }, { status: 404 });

  const checked = parseAdmissionWorkflowDefinition(workflow.draft_definition);
  if (!checked.ok) {
    return tenantJson(access, { error: "brouillon_invalide", detail: checked.error }, { status: 409 });
  }
  const canonicalDefinition = canonicalAdmissionWorkflowDefinition(checked.definition);
  if (canonicalDefinition === null) {
    return tenantJson(access, { error: "brouillon_invalide" }, { status: 409 });
  }
  const currentDraftHash = createHash("sha256").update(canonicalDefinition, "utf8").digest("hex");
  const requestHash = expectedRequestHash || currentDraftHash;

  const { data: previousPublication, error: previousError } = await access.supabase
    .from("admission_workflow_versions")
    .select(PUBLISHED_COLUMNS)
    .eq("workflow_id", workflowId)
    .eq("school_id", access.school.id)
    .eq("publish_idempotency_key", idempotencyKey)
    .maybeSingle();
  if (previousError) return mapError(access, previousError.code);
  if (previousPublication) {
    return idempotentResponse(
      access,
      previousPublication,
      requestHash,
      workflow.active_version_id,
    );
  }
  if (expectedRequestHash && expectedRequestHash !== currentDraftHash) {
    return tenantJson(access, { error: "brouillon_modifie_recharger" }, { status: 409 });
  }

  const { data: latest, error: latestError } = await access.supabase
    .from("admission_workflow_versions")
    .select("version")
    .eq("workflow_id", workflowId)
    .eq("school_id", access.school.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) return mapError(access, latestError.code);
  const version = (latest?.version ?? 0) + 1;
  const snapshot = { ...checked.definition, version };

  const { data: published, error: publishError } = await access.supabase
    .from("admission_workflow_versions")
    .insert({
      workflow_id: workflowId,
      school_id: access.school.id,
      version,
      definition: snapshot,
      published_by: access.userId,
      publish_idempotency_key: idempotencyKey,
      publish_request_hash: requestHash,
    })
    .select(PUBLISHED_COLUMNS)
    .single();
  if (publishError) {
    if (publishError.code === "23505") {
      const { data: concurrentPublication, error: concurrentError } = await access.supabase
        .from("admission_workflow_versions")
        .select(PUBLISHED_COLUMNS)
        .eq("workflow_id", workflowId)
        .eq("school_id", access.school.id)
        .eq("publish_idempotency_key", idempotencyKey)
        .maybeSingle();
      if (concurrentError) return mapError(access, concurrentError.code);
      if (concurrentPublication) {
        return idempotentResponse(
          access,
          concurrentPublication,
          requestHash,
          workflow.active_version_id,
        );
      }
      return tenantJson(access, { error: "publication_concurrente_reessayer" }, { status: 409 });
    }
    return mapError(access, publishError.code);
  }
  return tenantJson(access, { version: published, active: false, idempotent: false }, { status: 201 });
}
