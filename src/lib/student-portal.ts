/**
 * Portail étudiant : libre-service strictement personnel (#203).
 *
 * L'identité vient du lien compte ↔ étudiant créé par l'établissement,
 * jamais d'un identifiant fourni par le client : modifier un ID dans
 * l'URL ou l'API ne donne accès à aucun autre dossier. Seuls les
 * résultats publiés et les documents valides de l'étudiant sont exposés.
 */

import { countsAsCollected, type PaymentValidationStatus } from "./payment-validation.ts";

export type StudentAccountLink = {
  school_id: string;
  student_id: string;
  user_id: string;
  status: string;
};

/**
 * Résout l'étudiant du portail. Un `student_id` demandé différent du
 * lien actif est un refus explicite, pas un repli silencieux.
 */
export function resolvePortalStudent(
  link: StudentAccountLink | null,
  requestedStudentId: string | null
): { ok: true; studentId: string } | { ok: false; error: string; status: 403 | 404 } {
  if (!link || link.status !== "active") {
    return { ok: false, error: "portail_etudiant_non_associe", status: 404 };
  }
  if (requestedStudentId && requestedStudentId !== link.student_id) {
    return { ok: false, error: "dossier_autre_etudiant_interdit", status: 403 };
  }
  return { ok: true, studentId: link.student_id };
}

/** Projection liste blanche du profil : aucun champ interne ne fuit. */
export function projectStudentProfile(row: Record<string, unknown>) {
  return {
    id: row.id,
    nom: row.nom,
    prenom: row.prenom,
    matricule: row.matricule ?? null,
    classe_id: row.classe_id ?? null,
    email: row.email ?? null,
  };
}

export type PortalResult = {
  student_id: string;
  status: string;
  [key: string]: unknown;
};

/** Résultats provisoires masqués côté serveur : publié + soi uniquement. */
export function visiblePortalResults<T extends PortalResult>(
  results: readonly T[],
  studentId: string
): T[] {
  return results.filter(
    (result) => result.student_id === studentId && result.status === "published"
  );
}

export type PortalDocument = {
  student_id: string | null;
  status: string;
  [key: string]: unknown;
};

/** Documents téléchargeables : les siens, valides, jamais révoqués. */
export function visiblePortalDocuments<T extends PortalDocument>(
  documents: readonly T[],
  studentId: string
): T[] {
  return documents.filter(
    (document) => document.student_id === studentId && document.status === "valid"
  );
}

export type PortalPayment = {
  student_id: string;
  montant_gnf: number;
  validation_status?: PaymentValidationStatus | null;
};

/** Solde personnel : ses paiements validés/historiques uniquement (#302). */
export function portalCollectedTotal(
  payments: readonly PortalPayment[],
  studentId: string
): number {
  return payments
    .filter(
      (payment) =>
        payment.student_id === studentId &&
        countsAsCollected(payment.validation_status)
    )
    .reduce((sum, payment) => sum + payment.montant_gnf, 0);
}

/**
 * Page mobile du portail (#203) : états d'interface et libellés.
 * L'identité reste résolue côté serveur par le lien compte ↔ étudiant ;
 * la page ne reçoit que le dossier personnel renvoyé par l'API.
 */

export type StudentPortalViewState =
  | "loading"
  | "session-required"
  | "not-linked"
  | "not-deployed"
  | "permission-denied"
  | "offline"
  | "error"
  | "ready";

export function resolveStudentPortalViewState(input: {
  loading: boolean;
  httpStatus: number | null;
  errorCode: string | null;
  online: boolean;
  hasData: boolean;
}): StudentPortalViewState {
  if (input.loading) return "loading";
  if (input.hasData) return "ready";
  if (input.httpStatus === 401) return "session-required";
  if (input.errorCode === "fonctionnalite_non_deployee" || input.httpStatus === 503) {
    return "not-deployed";
  }
  if (input.errorCode === "portail_etudiant_non_associe") return "not-linked";
  if (input.httpStatus === 403) return "permission-denied";
  if (!input.online) return "offline";
  return "error";
}

export function formatGnf(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  return `${rounded.toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ")} GNF`;
}

export const PORTAL_DECISION_LABELS: Record<string, string> = {
  admitted: "Admis",
  repeating: "Redoublement",
  deferred: "Ajourné",
  graduated: "Diplômé",
  withdrawn: "Retrait",
};

export const PORTAL_DOCUMENT_TYPE_LABELS: Record<string, string> = {
  attestation_scolarite: "Attestation de scolarité",
  attestation_admission: "Attestation d'admission",
  releve_notes: "Relevé de notes",
  proces_verbal: "Procès-verbal",
  recu_paiement: "Reçu de paiement",
};
