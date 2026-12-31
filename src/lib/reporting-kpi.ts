/**
 * Calculs KPI branchés (#434) : fonctions pures sur les lignes sources
 * tenant-scopées récupérées par la route. Aucune valeur inventée : un
 * KPI sans source fiable est « indisponible » avec motif, les
 * statistiques officielles restent bloquées sans règles validées, et
 * le détail financier nominatif n'est calculé que pour la Comptabilité
 * (garde de rôle dans reporting.ts, revérifiée par la route).
 */
import { csvEscape } from "./csv.ts";
import { buildTextPdf } from "./payment-receipt.ts";
import { kpiByCode, suppressSmallCells } from "./reporting.ts";

export type KpiValue = {
  code: string;
  label: string;
  status: "ok" | "indisponible";
  /** Valeur principale ; null si indisponible ou cellule supprimée. */
  value: number | null;
  unit: string;
  numerator: number | null;
  denominator: number | null;
  reason: string | null;
  cells?: { key: string | null; count: number | null; suppressed: boolean }[];
  detail?: { student_id: string; total_gnf: number }[];
};

function unavailable(code: string, reason: string): KpiValue {
  return {
    code,
    label: kpiByCode(code)?.label ?? code,
    status: "indisponible",
    value: null,
    unit: "",
    numerator: null,
    denominator: null,
    reason,
  };
}

export type EnrollmentRow = { status: string; program_id: string };

/** Fetch one extra row so callers can distinguish a complete result from a truncated source. */
export const MAX_KPI_SOURCE_ROWS = 10_000;

export function isKpiSourceLimitExceeded(rowCount: number): boolean {
  return rowCount > MAX_KPI_SOURCE_ROWS;
}

/** Effectifs : inscriptions validées/actives, cellules par formation. */
export function computeEnrollmentHeadcount(
  rows: readonly EnrollmentRow[],
  minCellSize = 5
): KpiValue {
  const active = rows.filter((r) => r.status === "validated" || r.status === "active");
  const byProgram = new Map<string, number>();
  for (const row of active) {
    byProgram.set(row.program_id, (byProgram.get(row.program_id) ?? 0) + 1);
  }
  const cells = suppressSmallCells(
    [...byProgram.entries()].map(([key, count]) => ({ key, count })),
    minCellSize
  ).map((cell) => ({
    ...cell,
    key: cell.suppressed ? null : cell.key,
  }));
  const totalSuppressed = active.length > 0 && active.length < minCellSize;
  return {
    code: "enrollment_headcount",
    label: kpiByCode("enrollment_headcount")?.label ?? "Effectifs inscrits",
    status: totalSuppressed ? "indisponible" : "ok",
    value: totalSuppressed ? null : active.length,
    unit: "inscriptions",
    numerator: totalSuppressed ? null : active.length,
    denominator: null,
    reason: totalSuppressed ? "seuil_confidentialite" : null,
    cells,
  };
}

export type ApplicationRow = { status: string; submitted_at: string | null };

/** Conversion admissions : acceptées (ou converties) / soumises. */
export function computeAdmissionsConversion(
  rows: readonly ApplicationRow[]
): KpiValue {
  const submitted = rows.filter((r) => r.submitted_at !== null);
  const accepted = submitted.filter(
    (r) => r.status === "accepted" || r.status === "converted"
  );
  return {
    code: "admissions_conversion",
    label: kpiByCode("admissions_conversion")?.label ?? "Conversion des admissions",
    status: "ok",
    value: submitted.length > 0 ? accepted.length / submitted.length : null,
    unit: "ratio",
    numerator: accepted.length,
    denominator: submitted.length,
    reason: submitted.length === 0 ? "aucune_candidature_soumise" : null,
  };
}

export type PaymentRow = {
  student_id: string;
  montant_gnf: number;
  validation_status?: string | null;
};

/** Encaissements agrégés : validés et historiques, pending/rejected exclus. */
export function computeFinanceCollected(rows: readonly PaymentRow[]): KpiValue {
  const counted = rows.filter(
    (r) =>
      r.validation_status === undefined ||
      r.validation_status === null ||
      r.validation_status === "validated" ||
      r.validation_status === "legacy"
  );
  return {
    code: "finance_collected_aggregate",
    label: kpiByCode("finance_collected_aggregate")?.label ?? "Encaissements agrégés",
    status: "ok",
    value: counted.reduce((sum, r) => sum + r.montant_gnf, 0),
    unit: "GNF",
    numerator: counted.length,
    denominator: null,
    reason: null,
  };
}

/** Détail nominatif : Comptabilité uniquement (garde dans la route). */
export function computeFinanceStudentDetail(
  rows: readonly PaymentRow[]
): KpiValue {
  const byStudent = new Map<string, number>();
  for (const row of rows) {
    if (
      row.validation_status === "pending" ||
      row.validation_status === "rejected"
    ) {
      continue;
    }
    byStudent.set(
      row.student_id,
      (byStudent.get(row.student_id) ?? 0) + row.montant_gnf
    );
  }
  const detail = [...byStudent.entries()]
    .map(([student_id, total_gnf]) => ({ student_id, total_gnf }))
    .sort((a, b) => b.total_gnf - a.total_gnf);
  return {
    code: "finance_student_detail",
    label: kpiByCode("finance_student_detail")?.label ?? "Détail financier étudiant",
    status: "ok",
    value: detail.reduce((sum, d) => sum + d.total_gnf, 0),
    unit: "GNF",
    numerator: detail.length,
    denominator: null,
    reason: null,
    detail,
  };
}

/**
 * KPI sans source fiable à ce stade : jamais de valeur inventée.
 * Présences : pas de référentiel de séances terminées/attendues.
 * Progression : statistiques officielles bloquées sans règles validées.
 */
export function unavailableKpi(
  code: string,
  rulesValidated: boolean,
  reason?: string
): KpiValue {
  if (reason) return unavailable(code, reason);
  if (code === "progression_rate" && !rulesValidated) {
    return unavailable(code, "regles_non_validees");
  }
  return unavailable(code, "source_non_disponible");
}

export const COMPUTABLE_KPI_CODES = [
  "enrollment_headcount",
  "admissions_conversion",
  "finance_collected_aggregate",
  "finance_student_detail",
] as const;

export function reportLines(input: {
  schoolName: string;
  periodStart: string;
  periodEnd: string;
  fingerprint: string;
  computedAt: string;
  values: readonly KpiValue[];
}): string[] {
  const lines = [
    "UNIVIA - Rapport institutionnel",
    `Etablissement : ${input.schoolName}`,
    `Periode : ${input.periodStart} au ${input.periodEnd}`,
    `Empreinte de perimetre : ${input.fingerprint}`,
    `Calcule le : ${input.computedAt}`,
    "",
  ];
  for (const value of input.values) {
    if (value.status !== "ok" || value.value === null) {
      lines.push(`${value.label} : indisponible (${value.reason ?? "sans source"})`);
    } else if (value.unit === "ratio") {
      lines.push(
        `${value.label} : ${(value.value * 100).toFixed(1)} % (${value.numerator}/${value.denominator})`
      );
    } else {
      lines.push(
        `${value.label} : ${value.value.toLocaleString("fr-FR")} ${value.unit}`
      );
    }
  }
  lines.push("", "Agregats sans detail nominatif, sauf role Comptabilite.");
  return lines;
}

export function buildReportPdf(input: Parameters<typeof reportLines>[0]): Uint8Array {
  return buildTextPdf(reportLines(input));
}

export function buildReportCsv(values: readonly KpiValue[]): string {
  const rows = [
    ["code", "indicateur", "statut", "valeur", "unite", "numerateur", "denominateur", "motif"]
      .map(csvEscape)
      .join(","),
  ];
  for (const value of values) {
    rows.push(
      [
        value.code,
        value.label,
        value.status,
        value.value === null ? "" : String(value.value),
        value.unit,
        value.numerator === null ? "" : String(value.numerator),
        value.denominator === null ? "" : String(value.denominator),
        value.reason ?? "",
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return rows.join("\n") + "\n";
}
