import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { tenantJson, UUID_PATTERN } from "@/lib/academic-route-auth";
import { parseAdmissionWorkflowDefinition } from "@/lib/admission-workflow-definition";
import {
  authorizeAdmissionWorkflowRequest,
  isWorkflowTableMissing,
} from "@/lib/admission-workflow-route";

type Context = { params: Promise<{ slug: string; workflowId: string }> };

function mapError(access: Parameters<typeof tenantJson>[0], code?: string) {
  const missing = isWorkflowTableMissing(code);
  return tenantJson(
    access,
    { error: missing ? "fonctionnalite_non_deployee" : "publication_indisponible" },
    { status: missing ? 503 : 500 },
  );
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

  const { data: workflow, error: workflowError } = await access.supabase
    .from("admission_workflows")
    .select("id,school_id,draft_definition")
    .eq("id", workflowId)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (workflowError) return mapError(access, workflowError.code);
  if (!workflow) return tenantJson(access, { error: "workflow_introuvable" }, { status: 404 });

  const checked = parseAdmissionWorkflowDefinition(workflow.draft_definition);
  if (!checked.ok) {
    return tenantJson(access, { error: "brouillon_invalide", detail: checked.error }, { status: 409 });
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
    })
    .select("id,workflow_id,school_id,version,definition,published_by,published_at")
    .single();
  if (publishError) {
    if (publishError.code === "23505") {
      return tenantJson(access, { error: "publication_concurrente_reessayer" }, { status: 409 });
    }
    return mapError(access, publishError.code);
  }
  return tenantJson(access, { version: published, active: false }, { status: 201 });
}
