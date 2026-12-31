import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { tenantJson, UUID_PATTERN } from "@/lib/academic-route-auth";
import {
  parseAdmissionWorkflowDefinition,
  readAdmissionWorkflowBody,
} from "@/lib/admission-workflow-definition";
import {
  authorizeAdmissionWorkflowRequest,
  isWorkflowTableMissing,
} from "@/lib/admission-workflow-route";

type Context = { params: Promise<{ slug: string; workflowId: string }> };
const COLUMNS =
  "id,school_id,workflow_key,draft_definition,draft_updated_by,active_version_id,created_at,updated_at";

function mapError(access: Parameters<typeof tenantJson>[0], code?: string) {
  const missing = isWorkflowTableMissing(code);
  return tenantJson(
    access,
    { error: missing ? "fonctionnalite_non_deployee" : "workflow_indisponible" },
    { status: missing ? 503 : 500 },
  );
}

export async function GET(request: NextRequest, context: Context) {
  const { slug, workflowId } = await context.params;
  const auth = await authorizeAdmissionWorkflowRequest(request, slug);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rate = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:admission-workflows:detail",
  });
  if (!rate.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  if (!UUID_PATTERN.test(workflowId)) {
    return tenantJson(access, { error: "workflow_introuvable" }, { status: 404 });
  }

  const { data: workflow, error } = await access.supabase
    .from("admission_workflows")
    .select(COLUMNS)
    .eq("id", workflowId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (error) return mapError(access, error.code);
  if (!workflow) return tenantJson(access, { error: "workflow_introuvable" }, { status: 404 });

  const { data: versions, error: versionsError } = await access.supabase
    .from("admission_workflow_versions")
    .select("id,workflow_id,school_id,version,published_by,published_at")
    .eq("workflow_id", workflowId)
    .eq("school_id", access.school.id)
    .order("version", { ascending: false });
  if (versionsError) return mapError(access, versionsError.code);
  return tenantJson(access, { workflow, versions: versions ?? [] });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, workflowId } = await context.params;
  const auth = await authorizeAdmissionWorkflowRequest(request, slug);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rate = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:admission-workflows:update",
  });
  if (!rate.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  if (!UUID_PATTERN.test(workflowId)) {
    return tenantJson(access, { error: "workflow_introuvable" }, { status: 404 });
  }

  const body = await readAdmissionWorkflowBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });
  const checked = parseAdmissionWorkflowDefinition(body.definition);
  if (!checked.ok) return tenantJson(access, { error: checked.error }, { status: 400 });

  const { data, error } = await access.supabase
    .from("admission_workflows")
    .update({
      draft_definition: checked.definition,
      draft_updated_by: access.userId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", workflowId)
    .eq("school_id", access.school.id)
    .eq("workflow_key", checked.definition.id)
    .select(COLUMNS)
    .maybeSingle();
  if (error) return mapError(access, error.code);
  if (!data) return tenantJson(access, { error: "workflow_introuvable_ou_cle_modifiee" }, { status: 404 });
  return tenantJson(access, { workflow: data });
}
