export type PrivacyDataCategory =
  | "student_identity"
  | "minor_guardian"
  | "attendance"
  | "candidate_documents"
  | "student_photo"
  | "finance"
  | "authentication"
  | "audit"
  | "support";

export type PrivacyValidationStatus =
  | "non_valide"
  | "preliminaire"
  | "valide_par_responsable";

export type PrivacyInventoryRow = {
  category: PrivacyDataCategory;
  purpose: string;
  accessScope: string;
  retentionStatus: "non_decidee";
  legalStatus: PrivacyValidationStatus;
  technicalEvidence: readonly string[];
};

export const PRIVACY_INVENTORY: readonly PrivacyInventoryRow[] = [
  {
    category: "student_identity",
    purpose: "Gestion scolaire et identification interne",
    accessScope: "Roles scolaires du tenant",
    retentionStatus: "non_decidee",
    legalStatus: "non_valide",
    technicalEvidence: ["school_memberships", "school_id", "RLS tenant"],
  },
  {
    category: "minor_guardian",
    purpose: "Gestion des liens familiaux et représentation",
    accessScope: "À définir",
    retentionStatus: "non_decidee",
    legalStatus: "non_valide",
    technicalEvidence: ["Aucun mecanisme complet vérifié"],
  },
  {
    category: "attendance",
    purpose: "Suivi des présences et pointage",
    accessScope: "Roles académiques du tenant",
    retentionStatus: "non_decidee",
    legalStatus: "non_valide",
    technicalEvidence: ["attendance.school_id", "RLS tenant", "scan source"],
  },
  {
    category: "candidate_documents",
    purpose: "Instruction administrative des candidatures",
    accessScope: "Candidat autorisé et roles tenant",
    retentionStatus: "non_decidee",
    legalStatus: "non_valide",
    technicalEvidence: ["bucket privé", "admissions documents route"],
  },
  {
    category: "student_photo",
    purpose: "Identification scolaire",
    accessScope: "Roles tenant autorisés",
    retentionStatus: "non_decidee",
    legalStatus: "non_valide",
    technicalEvidence: ["photo_url", "private storage migration"],
  },
  {
    category: "finance",
    purpose: "Frais, règlements et dépenses",
    accessScope: "Roles finance du tenant",
    retentionStatus: "non_decidee",
    legalStatus: "non_valide",
    technicalEvidence: ["payments.school_id", "expenses.school_id", "RLS tenant"],
  },
  {
    category: "authentication",
    purpose: "Authentification et sécurité",
    accessScope: "Utilisateur et système",
    retentionStatus: "non_decidee",
    legalStatus: "non_valide",
    technicalEvidence: ["Supabase Auth", "JWT", "session cookies"],
  },
  {
    category: "audit",
    purpose: "Traçabilité des opérations sensibles",
    accessScope: "Roles autorisés par portée",
    retentionStatus: "non_decidee",
    legalStatus: "preliminaire",
    technicalEvidence: ["audit_logs", "school_id", "actor_id", "correlation_id"],
  },
  {
    category: "support",
    purpose: "Gestion des tickets et incidents",
    accessScope: "Tenant et roles directs",
    retentionStatus: "non_decidee",
    legalStatus: "preliminaire",
    technicalEvidence: ["support_tickets", "support_incidents", "RLS tenant"],
  },
] as const;

export function findPrivacyInventoryCategory(
  category: PrivacyDataCategory
): PrivacyInventoryRow | null {
  return PRIVACY_INVENTORY.find((row) => row.category === category) ?? null;
}

export function isPrivacyInventoryComplete(): boolean {
  return PRIVACY_INVENTORY.every((row) =>
    row.purpose.length >= 3 &&
    row.accessScope.length >= 3 &&
    row.retentionStatus === "non_decidee" &&
    row.technicalEvidence.length > 0
  );
}

export function privacyClaimIsAllowed(status: PrivacyValidationStatus): boolean {
  return status === "valide_par_responsable";
}
