import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { tenantJson } from "@/lib/academic-route-auth";
import {
  parseAdmissionWorkflowDefinition,
  readAdmissionWorkflowBody,
} from "@/lib/admission-workflow-definition";
import {
  authorizeAdmissionWorkflowRequest,
  isWorkflowTableMissing,
  type WorkflowRouteContext,
} from "@/lib/admission-workflow-route";

const WORKFLOW_COLUMNS =
  "id,school_id,workflow_key,draft_definition,draft_updated_by,active_version_id,created_at,updated_at";

function missingResponse(access: Parameters<typeof tenantJson>[0], code?: string) {
  const missing = isWorkflowTableMissing(code);
  return tenantJson(
    access,
    { error: missing ? "fonctionnalite_non_deployee" : "workflows_indisponibles" },
    { status: missing ? 503 : 500 },
  );
}

export async function GET(request: NextRequest, context: WorkflowRouteContext) {
  const { slug } = await context.params;
  const auth = await authorizeAdmissionWorkflowRequest(request, slug);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rate = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:admission-workflows:read",
  });
  if (!rate.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { data, error } = await access.supabase
    .from("admission_workflows")
    .select(WORKFLOW_COLUMNS)
    .eq("school_id", access.school.id)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) return missingResponse(access, error.code);
  return tenantJson(access, { workflows: data ?? [] });
}

export async function POST(request: NextRequest, context: WorkflowRouteContext) {
  const { slug } = await context.params;
  const auth = await authorizeAdmissionWorkflowRequest(request, slug);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rate = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:admission-workflows:create",
  });
  if (!rate.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readAdmissionWorkflowBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });
  const checked = parseAdmissionWorkflowDefinition(body.definition);
  if (!checked.ok) return tenantJson(access, { error: checked.error }, { status: 400 });

  const { data, error } = await access.supabase
    .from("admission_workflows")
    .insert({
      school_id: access.school.id,
      workflow_key: checked.definition.id,
      draft_definition: checked.definition,
      draft_updated_by: access.userId,
    })
    .select(WORKFLOW_COLUMNS)
    .single();
  if (error) {
    if (error.code === "23505") {
      return tenantJson(access, { error: "workflow_existant" }, { status: 409 });
    }
    return missingResponse(access, error.code);
  }
  return tenantJson(access, { workflow: data }, { status: 201 });
}
