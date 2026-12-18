/**
 * Provisionnement SaaS d'un établissement : idempotent et récupérable (#213).
 *
 * Du contrat autorisé à l'établissement prêt : chaque étape est
 * journalisée, rejouable sans doublon, et un échec partiel reprend à
 * l'étape suivante. Le premier Directeur est invité par un mécanisme
 * sûr (lien d'invitation), jamais de mot de passe temporaire créé ou
 * affiché. Aucune donnée copiée d'un autre établissement.
 */

export const PROVISIONING_STEPS = [
  "validate_input",
  "create_tenant",
  "create_subscription",
  "resolve_entitlements",
  "invite_director",
  "init_academic_settings",
  "verify_isolation",
  "acceptance_gate",
] as const;

export type ProvisioningStep = (typeof PROVISIONING_STEPS)[number];
export type StepStatus = "pending" | "done" | "failed";

export type ProvisioningInput = {
  name: string;
  slug: string;
  plan_code: string;
  director_email: string;
};

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_SLUGS = new Set([
  "login", "dashboard", "platform", "auth", "api", "scanner", "admin",
  "www", "accounting", "school-life", "team", "students", "classes",
  "teachers", "courses", "attendance", "privacy", "terms", "contact",
  "settings", "help", "about",
]);

export function validateProvisioningInput(
  input: Partial<ProvisioningInput>
): { ok: true; value: ProvisioningInput } | { ok: false; error: string } {
  const name = (input.name ?? "").trim();
  const slug = (input.slug ?? "").trim().toLowerCase();
  const planCode = (input.plan_code ?? "").trim();
  const directorEmail = (input.director_email ?? "").trim().toLowerCase();
  if (name.length < 2 || name.length > 160) {
    return { ok: false, error: "nom_etablissement_invalide" };
  }
  if (slug.length > 63 || !SLUG.test(slug) || RESERVED_SLUGS.has(slug)) {
    return { ok: false, error: "slug_invalide_ou_reserve" };
  }
  if (!planCode || !/^[a-z_]+$/.test(planCode)) {
    return { ok: false, error: "plan_invalide" };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(directorEmail)) {
    return { ok: false, error: "email_directeur_invalide" };
  }
  return {
    ok: true,
    value: { name, slug, plan_code: planCode, director_email: directorEmail },
  };
}

/** Étapes restantes après un échec partiel : reprise sans rejouer le fait. */
export function remainingProvisioningSteps(
  statuses: Partial<Record<ProvisioningStep, StepStatus>>
): ProvisioningStep[] {
  return PROVISIONING_STEPS.filter((step) => statuses[step] !== "done");
}

export function provisioningComplete(
  statuses: Partial<Record<ProvisioningStep, StepStatus>>
): boolean {
  return remainingProvisioningSteps(statuses).length === 0;
}

/**
 * Le premier Directeur appartient à un seul établissement : s'il a déjà
 * une membership active ailleurs, le provisionnement s'arrête.
 */
export function directorCanBeInvited(
  existingMembershipSchoolIds: readonly string[],
  targetSchoolId: string
): boolean {
  return existingMembershipSchoolIds.every(
    (schoolId) => schoolId === targetSchoolId
  );
}

/** Snapshot d'entrée sans secret : jamais de mot de passe ni de clé. */
export function provisioningSnapshot(input: ProvisioningInput) {
  return {
    name: input.name,
    slug: input.slug,
    plan_code: input.plan_code,
    director_email: input.director_email,
  };
}
