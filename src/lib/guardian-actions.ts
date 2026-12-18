/**
 * Parent qui répond (#540) : module DORMANT, désactivé par défaut.
 * Aucune action tant que l'école n'active pas le portail parent côté
 * serveur ET qu'un lien validé avec consentement n'existe pas.
 * Fail-closed à chaque étape, comme le portail #204.
 */
import {
  ACTION_REQUEST_CATALOG,
  checkActionRequestInput,
  type ActionRequestType,
} from "./action-requests.ts";
import { canGuardianSee, guardianPortalEnabled, type GuardianLink } from "./guardian-portal.ts";

export const GUARDIAN_ACTION_TYPES: readonly ActionRequestType[] = (
  Object.keys(ACTION_REQUEST_CATALOG) as ActionRequestType[]
).filter((type) => ACTION_REQUEST_CATALOG[type].requesters.includes("guardian"));

export function checkGuardianActionInput(
  body: Record<string, unknown>,
  link: GuardianLink | null,
  input: { schoolId: string; studentId: string },
  enabled: boolean = guardianPortalEnabled()
) {
  if (!enabled) return { ok: false as const, error: "module_dormant_desactive", status: 403 as const };
  if (!canGuardianSee(link, { ...input, scope: "communications" }, enabled)) {
    return { ok: false as const, error: "lien_parent_non_valide", status: 403 as const };
  }
  return checkActionRequestInput(body, "guardian", { dormantEnabled: true });
}
