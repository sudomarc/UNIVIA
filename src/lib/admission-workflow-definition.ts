import { validateWorkflowDefinition, type WorkflowDefinition } from "./workflow-engine.ts";

export const MAX_WORKFLOW_DEFINITION_BYTES = 256_000;
export const MAX_WORKFLOW_REQUEST_BYTES = 512_000;

const ADMISSION_STATES = new Set([
  "draft",
  "submitted",
  "under_review",
  "additional_docs_requested",
  "accepted",
  "rejected",
  "withdrawn",
  "cancelled",
  "converted",
]);
const ADMISSION_PERMISSIONS = new Set([
  "admissions.write",
  "admissions.decide",
  "scolarite.convert",
  "candidate.submit",
  "candidate.withdraw",
]);
const ADMISSION_TRANSITION_EDGES: Readonly<Record<string, ReadonlySet<string>>> = {
  "candidate.submit": new Set(["draft>submitted"]),
  "candidate.withdraw": new Set([
    "draft>withdrawn",
    "submitted>withdrawn",
    "under_review>withdrawn",
    "additional_docs_requested>withdrawn",
  ]),
  "admissions.write": new Set([
    "submitted>under_review",
    "submitted>additional_docs_requested",
    "submitted>withdrawn",
    "under_review>additional_docs_requested",
    "additional_docs_requested>withdrawn",
  ]),
  "admissions.decide": new Set([
    "under_review>accepted",
    "under_review>rejected",
    "additional_docs_requested>accepted",
    "additional_docs_requested>rejected",
  ]),
  "scolarite.convert": new Set(["accepted>converted"]),
};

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
  if (checked.definition.initialState !== "draft") {
    return { ok: false, error: "etat_initial_admissions_non_compatible" };
  }
  if (!checked.definition.states.every((state) => ADMISSION_STATES.has(state))) {
    return { ok: false, error: "etat_admissions_non_compatible" };
  }
  const edges = new Set<string>();
  for (const transition of checked.definition.transitions) {
    const edge = `${transition.from}>${transition.to}`;
    if (edges.has(edge)) return { ok: false, error: "transition_admissions_ambigue" };
    if (!ADMISSION_PERMISSIONS.has(transition.requiredPermission)) {
      return { ok: false, error: "permission_admissions_non_compatible" };
    }
    if (!ADMISSION_TRANSITION_EDGES[transition.requiredPermission]?.has(edge)) {
      return { ok: false, error: "transition_admissions_non_compatible" };
    }
    if (
      transition.reasonRequired
      && ["candidate.submit", "candidate.withdraw", "scolarite.convert"].includes(
        transition.requiredPermission,
      )
    ) {
      return { ok: false, error: "motif_transition_non_supporte" };
    }
    edges.add(edge);
  }
  return checked;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) =>
      `${JSON.stringify(key)}:${stableJson(record[key])}`
    ).join(",")}}`;
  }
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new Error("Valeur JSON invalide");
  return serialized;
}

/**
 * Canonical content used to bind a publication idempotency key to its exact
 * workflow meaning. The server-assigned version is not part of that meaning.
 */
export function canonicalAdmissionWorkflowDefinition(value: unknown): string | null {
  const checked = parseAdmissionWorkflowDefinition(value);
  if (!checked.ok) return null;
  const semanticDefinition = Object.fromEntries(
    Object.entries(checked.definition).filter(([key]) => key !== "version"),
  );
  return stableJson(semanticDefinition);
}
