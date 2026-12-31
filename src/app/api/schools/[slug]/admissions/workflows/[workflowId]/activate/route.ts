import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { tenantJson, UUID_PATTERN } from "@/lib/academic-route-auth";
import { readAdmissionWorkflowBody } from "@/lib/admission-workflow-definition";
import { authorizeAdmissionWorkflowRequest } from "@/lib/admission-workflow-route";

type Context = { params: Promise<{ slug: string; workflowId: string }> };

function activationFailure(message: string): { error: string; status: 403 | 404 | 409 | 500 } {
  if (/permission required|entitlement required/i.test(message)) {
    return { error: "permission_admissions_requise", status: 403 };
  }
  if (/version not found|workflow not found|school not found/i.test(message)) {
    return { error: "version_ou_workflow_introuvable", status: 404 };
  }
  if (/unique|duplicate/i.test(message)) {
    return { error: "activation_concurrente_reessayer", status: 409 };
  }
  return { error: "activation_impossible", status: 500 };
}

export async function POST(request: NextRequest, context: Context) {
  const { slug, workflowId } = await context.params;
  const auth = await authorizeAdmissionWorkflowRequest(request, slug);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rate = applyRateLimit(request, {
    max: 5,
    windowMs: 60_000,
    keyPrefix: "tenant:admission-workflows:activate",
  });
  if (!rate.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  if (!UUID_PATTERN.test(workflowId)) {
    return tenantJson(access, { error: "workflow_introuvable" }, { status: 404 });
  }

  const body = await readAdmissionWorkflowBody(request);
  if (!body || typeof body.version_id !== "string" || !UUID_PATTERN.test(body.version_id)) {
    return tenantJson(access, { error: "version_invalide" }, { status: 400 });
  }

  const { data, error } = await access.supabase.rpc("activate_admission_workflow", {
    p_workflow_id: workflowId,
    p_version_id: body.version_id,
  });
  if (error) {
    const failure = activationFailure(error.message ?? "");
    return tenantJson(access, { error: failure.error }, { status: failure.status });
  }
  return tenantJson(access, { activation: data });
}
