import { detectAdmissionDocumentMimeType } from "./admission-document.ts";

/**
 * Bourses, réductions et exonérations (#314).
 *
 * Séparation stricte : la Direction (rôle director uniquement) décide,
 * la comptabilité applique à l'obligation et consulte le détail.
 * Admin, accountant, registrar, teacher sont refusés pour décider.
 * Aucun remboursement espèces : un trop-perçu suit le crédit étudiant.
 */

export type ScholarshipKind = "bourse" | "reduction" | "exoneration";
export type ScholarshipStatus = "active" | "revoked" | "expired" | "superseded";

export type ScholarshipDecisionInput = {
  kind?: unknown;
  percentage?: unknown;
  amount_gnf?: unknown;
  reason?: unknown;
  valid_from?: unknown;
  valid_to?: unknown;
  funder?: unknown;
};

export type ScholarshipDecision = {
  kind: ScholarshipKind;
  percentage: number | null;
  amountGnf: number | null;
  reason: string;
  validFrom: string | null;
  validTo: string | null;
  funder: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseScholarshipDecision(
  input: ScholarshipDecisionInput
): { ok: true; decision: ScholarshipDecision } | { ok: false; error: string } {
  if (input.kind !== "bourse" && input.kind !== "reduction" && input.kind !== "exoneration") {
    return { ok: false, error: "type_avantage_invalide" };
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) {
    return { ok: false, error: "motif_decision_requis" };
  }
  const hasPercentage = input.percentage !== undefined && input.percentage !== null;
  const hasAmount = input.amount_gnf !== undefined && input.amount_gnf !== null;
  if (hasPercentage === hasAmount) {
    return { ok: false, error: "montant_ou_pourcentage_requis" };
  }
  let percentage: number | null = null;
  let amountGnf: number | null = null;
  if (hasPercentage) {
    if (
      typeof input.percentage !== "number" ||
      !Number.isFinite(input.percentage) ||
      input.percentage <= 0 ||
      input.percentage > 100
    ) {
      return { ok: false, error: "pourcentage_invalide" };
    }
    percentage = input.percentage;
  } else {
    if (
      typeof input.amount_gnf !== "number" ||
      !Number.isSafeInteger(input.amount_gnf) ||
      input.amount_gnf <= 0
    ) {
      return { ok: false, error: "montant_avantage_invalide" };
    }
    amountGnf = input.amount_gnf;
  }
  const validFrom =
    input.valid_from === undefined || input.valid_from === null ? null : input.valid_from;
  const validTo =
    input.valid_to === undefined || input.valid_to === null ? null : input.valid_to;
  for (const value of [validFrom, validTo]) {
    if (value !== null && (typeof value !== "string" || !ISO_DATE.test(value))) {
      return { ok: false, error: "periode_validite_invalide" };
    }
  }
  if (validFrom && validTo && (validFrom as string) > (validTo as string)) {
    return { ok: false, error: "periode_validite_invalide" };
  }
  const funder =
    typeof input.funder === "string" && input.funder.trim()
      ? input.funder.trim().slice(0, 160)
      : null;
  return {
    ok: true,
    decision: {
      kind: input.kind,
      percentage,
      amountGnf,
      reason,
      validFrom: validFrom as string | null,
      validTo: validTo as string | null,
      funder,
    },
  };
}

/**
 * Montant de l'avantage sur une obligation : pourcentage arrondi à
 * l'entier inférieur, montant fixe plafonné au reste dû. Distingue
 * tarif initial, avantage accordé et reste dû.
 */
export function scholarshipAmountForFee(input: {
  feeAmountGnf: number;
  percentage: number | null;
  amountGnf: number | null;
}): { initial_gnf: number; advantage_gnf: number; remaining_gnf: number } {
  const initial = Math.max(0, Math.floor(input.feeAmountGnf));
  const raw =
    input.percentage !== null
      ? Math.floor((initial * input.percentage) / 100)
      : Math.max(0, Math.floor(input.amountGnf ?? 0));
  const advantage = Math.min(initial, raw);
  return {
    initial_gnf: initial,
    advantage_gnf: advantage,
    remaining_gnf: initial - advantage,
  };
}

export function isScholarshipApplicable(input: {
  status: ScholarshipStatus;
  validFrom: string | null;
  validTo: string | null;
  onDate: string;
}): boolean {
  if (input.status !== "active") return false;
  if (input.validFrom && input.onDate < input.validFrom) return false;
  if (input.validTo && input.onDate > input.validTo) return false;
  return true;
}

/** Chevauchement de deux décisions actives sur la même période. */
export function scholarshipPeriodsOverlap(
  a: { validFrom: string | null; validTo: string | null },
  b: { validFrom: string | null; validTo: string | null }
): boolean {
  const startA = a.validFrom ?? "0000-01-01";
  const endA = a.validTo ?? "9999-12-31";
  const startB = b.validFrom ?? "0000-01-01";
  const endB = b.validTo ?? "9999-12-31";
  return startA <= endB && startB <= endA;
}


/**
 * Justificatifs joints à la décision Direction (#314).
 *
 * Dépôt : director uniquement. Lecture/téléchargement : director et
 * comptabilité. Admin/registrar/teacher sont refusés, y compris en accès
 * Storage direct (préfixe `scholarships` resserré en base). Historique
 * append-only : ni modification ni suppression d'une pièce enregistrée.
 */
export function canUploadScholarshipDocument(role: string): boolean {
  return role === "director";
}

export function canReadScholarshipDocuments(role: string): boolean {
  return role === "director" || role === "accountant";
}

export const MAX_SCHOLARSHIP_DOCUMENT_SIZE = 10 * 1024 * 1024;

/** Formats du bucket privé school-documents uniquement. */
export const SCHOLARSHIP_DOCUMENT_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const SCHOLARSHIP_EXTENSION_BY_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Valide taille, type déclaré et signature réelle des octets. Le nom de
 * fichier du navigateur n'est jamais utilisé pour le chemin de stockage.
 */
export function validateScholarshipDocument(input: {
  bytes: Uint8Array;
  declaredMimeType: string;
}):
  | { ok: true; mimeType: string; extension: string; sizeBytes: number }
  | { ok: false; error: string } {
  if (
    input.bytes.byteLength <= 0 ||
    input.bytes.byteLength > MAX_SCHOLARSHIP_DOCUMENT_SIZE
  ) {
    return { ok: false, error: "justificatif_taille_invalide" };
  }
  if (!SCHOLARSHIP_DOCUMENT_MIME_TYPES.has(input.declaredMimeType)) {
    return { ok: false, error: "justificatif_format_non_autorise" };
  }
  if (detectAdmissionDocumentMimeType(input.bytes) !== input.declaredMimeType) {
    return { ok: false, error: "justificatif_format_non_autorise" };
  }
  return {
    ok: true,
    mimeType: input.declaredMimeType,
    extension: SCHOLARSHIP_EXTENSION_BY_MIME[input.declaredMimeType],
    sizeBytes: input.bytes.byteLength,
  };
}

/** Chemin privé : <school_uuid>/scholarships/<scholarship_uuid>/<uuid>.<ext>. */
export function scholarshipDocumentStoragePath(input: {
  schoolId: string;
  scholarshipId: string;
  objectId: string;
  extension: string;
}): string {
  return `${input.schoolId}/scholarships/${input.scholarshipId}/${input.objectId}.${input.extension}`;
}

const SCHOLARSHIP_DOCUMENT_ERROR_LABEL: Record<string, string> = {
  permission_direction_requise:
    "Accès refusé : les justificatifs de bourse sont réservés à la Direction et à la comptabilité ; seul le directeur peut en déposer.",
  avantage_introuvable: "Décision de bourse introuvable dans cet établissement.",
  justificatif_introuvable: "Justificatif introuvable dans cet établissement.",
  justificatif_requis: "Choisissez un fichier justificatif à déposer.",
  justificatif_taille_invalide:
    "Le justificatif doit faire entre 1 octet et 10 Mo.",
  justificatif_format_non_autorise:
    "Format refusé : seuls PDF, JPEG, PNG et WebP authentiques sont acceptés.",
  fonctionnalite_non_deployee:
    "Fonctionnalité non déployée : la migration des justificatifs de bourse n'est pas encore appliquée sur cet environnement.",
};

export function scholarshipDocumentErrorLabel(code: string): string {
  return (
    SCHOLARSHIP_DOCUMENT_ERROR_LABEL[code] ??
    "Les justificatifs de bourse sont momentanément indisponibles."
  );
}

/**
 * Modification d'une décision (#314) : jamais d'écrasement. La Direction
 * crée une nouvelle révision motivée qui remplace l'ancienne (statut
 * `superseded`, chaîne supersedes/superseded_by) ; l'ancienne reste
 * lisible. Une décision déjà appliquée par la comptabilité ne se modifie
 * plus : l'application exactement-une-fois et les montants constatés
 * restent la référence, toute régularisation passe par le crédit (#303).
 */
export function parseScholarshipModification(
  input: ScholarshipDecisionInput & { modification_reason?: unknown }
):
  | { ok: true; decision: ScholarshipDecision; modificationReason: string }
  | { ok: false; error: string } {
  const modificationReason =
    typeof input.modification_reason === "string"
      ? input.modification_reason.trim()
      : "";
  if (modificationReason.length < 3 || modificationReason.length > 500) {
    return { ok: false, error: "motif_modification_requis" };
  }
  const parsed = parseScholarshipDecision(input);
  if (!parsed.ok) return parsed;
  return { ok: true, decision: parsed.decision, modificationReason };
}

export function checkScholarshipModification(input: {
  role: string;
  status: string;
  alreadyApplied: boolean;
}): { allowed: true } | { allowed: false; error: string } {
  if (input.role !== "director") {
    return { allowed: false, error: "permission_direction_requise" };
  }
  if (input.status !== "active") {
    return { allowed: false, error: "avantage_non_actif" };
  }
  if (input.alreadyApplied) {
    return { allowed: false, error: "avantage_deja_applique_modification_refusee" };
  }
  return { allowed: true };
}

const SCHOLARSHIP_MODIFICATION_ERROR_LABEL: Record<string, string> = {
  permission_direction_requise:
    "Accès refusé : seule la Direction peut modifier une décision de bourse.",
  motif_modification_requis:
    "Un motif de modification écrit est obligatoire, il reste dans l'historique.",
  avantage_non_actif:
    "Cette décision n'est plus active : elle ne peut plus être modifiée.",
  avantage_deja_applique_modification_refusee:
    "Décision déjà appliquée par la comptabilité : modification refusée, la régularisation passe par le crédit étudiant.",
  avantage_introuvable: "Décision de bourse introuvable dans cet établissement.",
  fonctionnalite_non_deployee:
    "Fonctionnalité non déployée : la modification des décisions n'est pas encore activée sur cet environnement.",
};

export function scholarshipModificationErrorLabel(code: string): string {
  return (
    SCHOLARSHIP_MODIFICATION_ERROR_LABEL[code] ??
    "La modification de la décision est momentanément indisponible."
  );
}
