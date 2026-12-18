/**
 * Portail parent/tuteur : modèle dormant, désactivé par défaut (#204).
 *
 * Conditionnel : aucune activation sans demande institutionnelle et
 * validation des règles d'association, consentement et majorité.
 * Même avec un lien actif, rien n'est visible tant que le portail
 * n'est pas explicitement activé côté serveur. Le parent n'obtient
 * jamais de membership scolaire.
 */

export type GuardianScope =
  | "presence"
  | "results_published"
  | "deadlines"
  | "communications";

export const GUARDIAN_SCOPES: readonly GuardianScope[] = [
  "presence",
  "results_published",
  "deadlines",
  "communications",
];

export type GuardianLink = {
  school_id: string;
  student_id: string;
  guardian_user_id: string;
  status: string;
  consent_status: string;
  allowed_scopes: readonly string[];
  validated_by: string | null;
};

/** Désactivé sauf activation serveur explicite après validation métier. */
export function guardianPortalEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.UNIVIA_GUARDIAN_PORTAL_ENABLED === "true";
}

/**
 * Visibilité parent : portail activé + lien actif validé par
 * l'établissement + consentement accordé + même tenant + périmètre
 * explicitement autorisé. Tout le reste est refusé (fail-closed).
 */
export function canGuardianSee(
  link: GuardianLink | null,
  input: { schoolId: string; studentId: string; scope: GuardianScope },
  enabled: boolean = guardianPortalEnabled()
): boolean {
  if (!enabled || !link) return false;
  return (
    link.status === "active" &&
    link.consent_status === "granted" &&
    link.validated_by !== null &&
    link.school_id === input.schoolId &&
    link.student_id === input.studentId &&
    link.allowed_scopes.includes(input.scope)
  );
}

/** Étudiants visibles d'un parent dans un tenant (plusieurs possibles). */
export function guardianVisibleStudents(
  links: readonly GuardianLink[],
  schoolId: string,
  enabled: boolean = guardianPortalEnabled()
): string[] {
  if (!enabled) return [];
  return links
    .filter(
      (link) =>
        link.school_id === schoolId &&
        link.status === "active" &&
        link.consent_status === "granted" &&
        link.validated_by !== null
    )
    .map((link) => link.student_id);
}
