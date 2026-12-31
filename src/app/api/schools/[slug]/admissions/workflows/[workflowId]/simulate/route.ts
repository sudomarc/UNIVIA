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
import { simulateWorkflow } from "@/lib/workflow-engine";

type Context = { params: Promise<{ slug: string; workflowId: string }> };

export async function POST(request: NextRequest, context: Context) {
  const { slug, workflowId } = await context.params;
  const auth = await authorizeAdmissionWorkflowRequest(request, slug);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rate = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:admission-workflows:simulate",
  });
  if (!rate.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  if (!UUID_PATTERN.test(workflowId)) {
    return tenantJson(access, { error: "workflow_introuvable" }, { status: 404 });
  }

  const body = await readAdmissionWorkflowBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  let definition: unknown;
  if (body.version === undefined) {
    const { data, error } = await access.supabase
      .from("admission_workflows")
      .select("draft_definition")
      .eq("id", workflowId)
      .eq("school_id", access.school.id)
      .maybeSingle();
    if (error) {
      const missing = isWorkflowTableMissing(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "workflow_indisponible" },
        { status: missing ? 503 : 500 },
      );
    }
    if (!data) return tenantJson(access, { error: "workflow_introuvable" }, { status: 404 });
    definition = data.draft_definition;
  } else {
    if (!Number.isSafeInteger(body.version) || (body.version as number) < 1) {
      return tenantJson(access, { error: "version_invalide" }, { status: 400 });
    }
    const { data, error } = await access.supabase
      .from("admission_workflow_versions")
      .select("definition")
      .eq("workflow_id", workflowId)
      .eq("school_id", access.school.id)
      .eq("version", body.version)
      .maybeSingle();
    if (error) {
      const missing = isWorkflowTableMissing(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "workflow_indisponible" },
        { status: missing ? 503 : 500 },
      );
    }
    if (!data) return tenantJson(access, { error: "version_introuvable" }, { status: 404 });
    definition = data.definition;
  }

  const checked = parseAdmissionWorkflowDefinition(definition);
  if (!checked.ok) {
    return tenantJson(access, { error: "workflow_stocke_invalide" }, { status: 409 });
  }
  const result = simulateWorkflow({ definition: checked.definition, steps: body.steps });
  return tenantJson(access, { simulation: result }, { status: result.ok ? 200 : 422 });
}
