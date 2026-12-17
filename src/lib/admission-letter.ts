/**
 * Document d'admission (#320) : attestation générée uniquement pour une
 * candidature acceptée ou convertie en dossier étudiant. Aucune donnée
 * sensible au-delà du nom du candidat, de la formation et de la décision.
 */

import { buildTextPdf } from "./payment-receipt.ts";

export type AdmissionLetterContent = {
  schoolName: string;
  candidateName: string;
  programName: string;
  academicYearLabel: string | null;
  decidedAt: string | null;
  applicationReference: string;
  matricule: string | null;
};

export function isAdmissionLetterEligible(status: string): boolean {
  return status === "accepted" || status === "converted";
}

export function admissionLetterLines(content: AdmissionLetterContent): string[] {
  return [
    "UNIVIA - Attestation d'admission",
    `Etablissement : ${content.schoolName}`,
    `Candidat : ${content.candidateName}`,
    `Formation : ${content.programName}`,
    ...(content.academicYearLabel
      ? [`Annee academique : ${content.academicYearLabel}`]
      : []),
    `Reference candidature : ${content.applicationReference}`,
    ...(content.decidedAt ? [`Decision d'admission le : ${content.decidedAt}`] : []),
    ...(content.matricule ? [`Matricule permanent : ${content.matricule}`] : []),
    "Document genere apres decision officielle d'admission.",
  ];
}

export function buildAdmissionLetterPdf(content: AdmissionLetterContent): Uint8Array {
  return buildTextPdf(admissionLetterLines(content));
}
