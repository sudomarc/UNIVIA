import { validateWorkflowDefinition, type WorkflowDefinition } from "./workflow-engine.ts";

export const MAX_WORKFLOW_DEFINITION_BYTES = 256_000;
export const MAX_WORKFLOW_REQUEST_BYTES = 512_000;

export async function readAdmissionWorkflowBody(
  request: Request,
): Promise<Record<string, unknown> | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_WORKFLOW_REQUEST_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export function parseAdmissionWorkflowDefinition(
  value: unknown,
): { ok: true; definition: WorkflowDefinition } | { ok: false; error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "definition_workflow_invalide" };
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return { ok: false, error: "definition_workflow_invalide" };
  }
  if (new TextEncoder().encode(serialized).byteLength > MAX_WORKFLOW_DEFINITION_BYTES) {
    return { ok: false, error: "definition_workflow_trop_volumineuse" };
  }

  const checked = validateWorkflowDefinition(value);
  if (!checked.ok) return { ok: false, error: checked.error };
  if (checked.definition.caseType !== "admissions") {
    return { ok: false, error: "type_dossier_non_compatible" };
  }
  return checked;
}
