import { canonicalAdmissionWorkflowDefinition } from "./admission-workflow-definition.ts";

/**
 * Stable request key for publishing this workflow content. Identical semantic
 * drafts keep the same key across retries and page reloads.
 */
export async function createAdmissionWorkflowPublicationIdentity(
  workflowId: string,
  definition: unknown,
): Promise<{ idempotencyKey: string; contentHash: string } | null> {
  const canonical = canonicalAdmissionWorkflowDefinition(definition);
  if (canonical === null || !workflowId) return null;

  const digestHex = async (value: string) => {
    const digest = await globalThis.crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(value),
    );
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  };
  const [idempotencyKey, contentHash] = await Promise.all([
    digestHex(`${workflowId}\0${canonical}`),
    digestHex(canonical),
  ]);
  return { idempotencyKey, contentHash };
}
