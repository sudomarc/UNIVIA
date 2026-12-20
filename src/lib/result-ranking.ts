/**
 * Classement et bulletin des résultats (#results).
 * Calculs purs : pas d'accès base.
 */

export type ResultRankingRow = {
  student_id: string;
  average: number | null;
  status: string;
};

export type RankedResult = ResultRankingRow & {
  rank: number | null;
  tie: boolean;
};

/**
 * Classe par moyenne décroissante. Les résultats sans moyenne ne sont pas
 * classés. Les ex aequo partagent le même rang (classement "compétition").
 */
export function rankResults(rows: readonly ResultRankingRow[]): RankedResult[] {
  const sorted = [...rows].sort((a, b) => {
    if (a.average === null && b.average === null) return a.student_id.localeCompare(b.student_id);
    if (a.average === null) return 1;
    if (b.average === null) return -1;
    if (b.average !== a.average) return b.average - a.average;
    return a.student_id.localeCompare(b.student_id);
  });

  let currentRank = 0;
  let lastAverage: number | null = null;
  let seen = 0;
  const ranked: RankedResult[] = [];
  for (const row of sorted) {
    seen += 1;
    if (row.average === null) {
      ranked.push({ ...row, rank: null, tie: false });
      continue;
    }
    if (lastAverage === null || row.average !== lastAverage) {
      currentRank = seen;
      lastAverage = row.average;
    }
    const tie = sorted.some((other) => other !== row && other.average === row.average);
    ranked.push({ ...row, rank: currentRank, tie });
  }
  return ranked;
}

export function formatBulletinLines(input: {
  schoolName: string;
  studentName: string;
  periodLabel: string;
  average: number | null;
  creditsEarned: number | null;
  decision: string | null;
  rank: number | null;
  totalRanked: number | null;
  status: string;
}): string[] {
  const lines = [
    "UNIVIA - Bulletin scolaire",
    `Etablissement : ${input.schoolName}`,
    `Etudiant : ${input.studentName}`,
    `Periode : ${input.periodLabel}`,
    `Statut : ${input.status}`,
    "",
    `Moyenne : ${input.average === null ? "indisponible" : input.average.toFixed(2)}`,
    `Credits valides : ${input.creditsEarned ?? 0}`,
    `Decision : ${input.decision ?? "en attente"}`,
  ];
  if (input.rank !== null && input.totalRanked !== null) {
    lines.push(`Classement : ${input.rank} / ${input.totalRanked}`);
  }
  lines.push("", "Document genere par UNIVIA. Aucune valeur inventee.");
  return lines;
}
