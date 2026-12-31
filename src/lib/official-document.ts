/**
 * Documents officiels universitaires vérifiables (#386).
 *
 * Registre + vérification par référence opaque : le QR ne contient qu'un
 * identifiant de vérification, jamais de note, donnée personnelle ou
 * information financière. L'endpoint public ne renvoie qu'un statut
 * minimal (valide/révoqué, établissement, type, référence, date).
 *
 * Décisions métier encore ouvertes (ne pas inventer) : autorité
 * d'émission/signature par type, modèles officiels et mentions légales,
 * règles de calcul relevés/PV (OPEN-002), politique de correction.
 * Seule l'attestation de scolarité est générable ici ; relevé et PV
 * restent bloqués tant que leurs règles ne sont pas validées.
 */

import { createHash } from "node:crypto";
import { buildTextPdf } from "./payment-receipt.ts";

export const OFFICIAL_DOCUMENT_TYPES = [
  "attestation_scolarite",
  "releve_notes",
  "proces_verbal",
] as const;

/** Version actuelle du seul modèle générable sans décision institutionnelle. */
export const OFFICIAL_DOCUMENT_TEMPLATE_VERSION = "attestation_scolarite-v1";

export type OfficialDocumentType = (typeof OFFICIAL_DOCUMENT_TYPES)[number];
export type OfficialDocumentStatus = "valid" | "revoked";

/** Types générables sans décision métier supplémentaire. */
export function isGeneratableDocumentType(type: string): boolean {
  return type === "attestation_scolarite";
}

export type OfficialDocumentSnapshot = {
  schoolName: string;
  studentName: string;
  matricule: string | null;
  classeName: string | null;
  academicYearLabel: string | null;
  issuedAt: string;
  /** Absent uniquement sur les documents historiques créés avant le versionnement. */
  templateVersion?: string;
};

/** Charge utile QR : identifiant opaque uniquement. */
export function verificationPayload(verifyUrl: string, token: string): string {
  return `${verifyUrl}?t=${encodeURIComponent(token)}`;
}

export function officialDocumentLines(input: {
  reference: string;
  type: OfficialDocumentType;
  snapshot: OfficialDocumentSnapshot;
}): string[] {
  const title =
    input.type === "attestation_scolarite"
      ? "Attestation de scolarite"
      : input.type === "releve_notes"
        ? "Releve de notes"
        : "Proces-verbal de deliberation";
  return [
    `UNIVIA - ${title}`,
    `Reference : ${input.reference}`,
    ...(input.snapshot.templateVersion
      ? [`Version du modele : ${input.snapshot.templateVersion}`]
      : []),
    `Etablissement : ${input.snapshot.schoolName}`,
    `Etudiant : ${input.snapshot.studentName}`,
    ...(input.snapshot.matricule ? [`Matricule : ${input.snapshot.matricule}`] : []),
    ...(input.snapshot.classeName ? [`Classe : ${input.snapshot.classeName}`] : []),
    ...(input.snapshot.academicYearLabel
      ? [`Annee academique : ${input.snapshot.academicYearLabel}`]
      : []),
    `Emis le : ${input.snapshot.issuedAt}`,
    "Authenticite verifiable par le QR code / la reference du document.",
  ];
}

export function buildOfficialDocumentPdf(input: {
  reference: string;
  type: OfficialDocumentType;
  snapshot: OfficialDocumentSnapshot;
}): Uint8Array {
  return buildTextPdf(officialDocumentLines(input));
}

export function officialDocumentContentHash(pdf: Uint8Array): string {
  return createHash("sha256").update(pdf).digest("hex");
}

export function matchesOfficialDocumentContentHash(
  pdf: Uint8Array,
  expectedHash: unknown
): boolean {
  return (
    typeof expectedHash === "string" &&
    /^[0-9a-f]{64}$/.test(expectedHash) &&
    officialDocumentContentHash(pdf) === expectedHash
  );
}

/** Réponse publique minimale : jamais le contenu du document. */
export function publicVerificationView(input: {
  status: OfficialDocumentStatus;
  schoolName: string;
  type: OfficialDocumentType;
  reference: string;
  issuedAt: string;
}): {
  status: OfficialDocumentStatus;
  school_name: string;
  document_type: OfficialDocumentType;
  reference: string;
  issued_at: string;
} {
  return {
    status: input.status,
    school_name: input.schoolName,
    document_type: input.type,
    reference: input.reference,
    issued_at: input.issuedAt,
  };
}
