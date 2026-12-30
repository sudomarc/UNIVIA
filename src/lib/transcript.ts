/**
 * Relevé de résultats imprimable/PDF versionné (#187).
 *
 * Basé uniquement sur les résultats PUBLIÉS de l'étudiant, avec la
 * référence de règle/délibération quand elle existe et une version
 * dérivée du contenu (empreinte) : toute correction post-publication
 * change la version. Aucun modèle institutionnel n'est inventé : le
 * document se déclare explicitement document de consultation, pas
 * relevé officiel, tant que l'établissement n'a pas validé son modèle
 * et ses mentions (OPEN-002 / #386).
 */
import { createHash } from "node:crypto";
import { buildTextPdf } from "./payment-receipt.ts";

export type TranscriptResult = {
  id: string;
  status: string;
  student_id: string;
  average: number | null;
  credits_earned: number | null;
  decision: string | null;
  published_at: string | null;
  period_label: string;
  academic_rule_id?: string | null;
  deliberation_reference?: string | null;
  revision?: number | null;
};

export type Transcript = {
  version: string;
  generated_at: string;
  official: false;
  results: TranscriptResult[];
  total_credits: number;
  lines: string[];
};

/** Publié + soi uniquement : provisoire/validé non publié jamais inclus. */
export function transcriptResults(
  results: readonly TranscriptResult[],
  studentId: string
): TranscriptResult[] {
  return results
    .filter((result) => result.student_id === studentId && result.status === "published")
    .sort((a, b) =>
      (a.published_at ?? "").localeCompare(b.published_at ?? "") ||
      a.id.localeCompare(b.id)
    );
}

export function buildTranscript(input: {
  schoolName: string;
  studentName: string;
  matricule: string | null;
  studentId: string;
  results: readonly TranscriptResult[];
  generatedAt: string;
}): Transcript {
  const results = transcriptResults(input.results, input.studentId);
  const totalCredits = results.reduce(
    (sum, result) => sum + (result.credits_earned ?? 0),
    0
  );
  // Version = empreinte du contenu publié : stable à contenu égal,
  // différente dès qu'un résultat publié change (correction tracée).
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify(
        results.map((result) => [
          result.id,
          result.average,
          result.credits_earned,
          result.decision,
          result.published_at,
          result.academic_rule_id ?? null,
          result.deliberation_reference ?? null,
          result.revision ?? null,
        ])
      )
    )
    .digest("hex")
    .slice(0, 12)
    .toUpperCase();
  const version = `REL-${fingerprint}`;
  const lines = [
    "UNIVIA - Releve de resultats publies",
    `Etablissement : ${input.schoolName}`,
    `Etudiant : ${input.studentName}`,
    ...(input.matricule ? [`Matricule : ${input.matricule}`] : []),
    `Version : ${version}`,
    `Genere le : ${input.generatedAt}`,
    "",
    ...(results.length === 0
      ? ["Aucun resultat publie."]
      : results.flatMap((result) => [
          `Periode : ${result.period_label}`,
          `  Moyenne : ${result.average === null ? "indisponible" : result.average.toFixed(2)}`,
          `  Credits valides : ${result.credits_earned ?? 0}`,
          `  Decision : ${result.decision ?? "en attente"}`,
          ...(result.published_at ? [`  Publie le : ${result.published_at}`] : []),
          ...(result.academic_rule_id
            ? [`  Regle de calcul : ${result.academic_rule_id}`]
            : []),
          ...(result.deliberation_reference
            ? [`  Deliberation : ${result.deliberation_reference}`]
            : []),
        ])),
    "",
    `Total credits valides (resultats publies) : ${totalCredits}`,
    "Document de consultation genere par UNIVIA a partir des resultats",
    "publies. Modele institutionnel non valide : ne vaut pas releve",
    "officiel tant que l'etablissement n'a pas valide son modele.",
  ];
  return {
    version,
    generated_at: input.generatedAt,
    official: false,
    results,
    total_credits: totalCredits,
    lines,
  };
}

export function buildTranscriptPdf(transcript: Transcript): Uint8Array {
  return buildTextPdf(transcript.lines);
}
