/**
 * Reporting institutionnel (#434) : dictionnaire d'indicateurs, droits
 * par rôle, fraîcheur et exports journalisés.
 *
 * Chaque KPI a une définition, une source et une formule documentées ;
 * aucune valeur fictive ou calculée sans source. La Direction ne voit
 * que des agrégats financiers, le détail nominatif est réservé à la
 * Comptabilité. Les statistiques académiques officielles exigent des
 * règles validées par l'établissement.
 */

export type KpiDefinition = {
  code: string;
  label: string;
  definition: string;
  source: string;
  formula: string;
  granularity: string;
  roles: readonly string[];
  /** Détail nominatif étudiant : Comptabilité uniquement. */
  nominative: boolean;
  /** Ne produire qu'après validation institutionnelle des règles. */
  requiresValidatedRules: boolean;
};

const ACADEMIC_READERS = ["director", "admin", "registrar"] as const;

export const KPI_DICTIONARY: readonly KpiDefinition[] = [
  {
    code: "enrollment_headcount",
    label: "Effectifs inscrits",
    definition: "Inscriptions validées et actives sur la période.",
    source: "administrative_enrollments (statut validé)",
    formula: "count(inscriptions validées actives)",
    granularity: "formation / niveau / cohorte / année",
    roles: ACADEMIC_READERS,
    nominative: false,
    requiresValidatedRules: false,
  },
  {
    code: "admissions_conversion",
    label: "Conversion des admissions",
    definition: "Candidatures acceptées rapportées aux candidatures soumises.",
    source: "admissions (événements de décision)",
    formula: "acceptées / soumises sur la période",
    granularity: "formation / campagne",
    roles: ["director", "admin", "admissions"],
    nominative: false,
    requiresValidatedRules: false,
  },
  {
    code: "attendance_rate",
    label: "Taux de présence",
    definition: "Présences confirmées rapportées aux séances terminées attendues.",
    source: "attendance + séances terminées",
    formula: "présences / (étudiants attendus × séances terminées)",
    granularity: "groupe / cours / période",
    roles: ACADEMIC_READERS,
    nominative: false,
    requiresValidatedRules: false,
  },
  {
    code: "unscanned_sessions",
    label: "Séances non pointées",
    definition: "Séances terminées sans aucun scan enregistré.",
    source: "séances + attendance",
    formula: "count(séances terminées sans scan)",
    granularity: "groupe / enseignant / période",
    roles: ACADEMIC_READERS,
    nominative: false,
    requiresValidatedRules: false,
  },
  {
    code: "progression_rate",
    label: "Taux de progression",
    definition: "Résultats publiés favorables rapportés aux résultats publiés.",
    source: "student_results publiés + règle versionnée",
    formula: "favorables / publiés, règle de délibération validée",
    granularity: "formation / niveau / année",
    roles: ACADEMIC_READERS,
    nominative: false,
    requiresValidatedRules: true,
  },
  {
    code: "finance_collected_aggregate",
    label: "Encaissements agrégés",
    definition: "Paiements validés (pending/rejected exclus), sans détail étudiant.",
    source: "payments validés (#302)",
    formula: "sum(montants validés) sur la période",
    granularity: "période / formation",
    roles: ["director", "admin", "accountant"],
    nominative: false,
    requiresValidatedRules: false,
  },
  {
    code: "finance_student_detail",
    label: "Détail financier étudiant",
    definition: "Soldes et paiements nominatifs, Comptabilité uniquement.",
    source: "payments + obligations",
    formula: "détail par étudiant sur la période",
    granularity: "étudiant",
    roles: ["accountant"],
    nominative: true,
    requiresValidatedRules: false,
  },
];

export function kpiByCode(code: string): KpiDefinition | null {
  return KPI_DICTIONARY.find((kpi) => kpi.code === code) ?? null;
}

export function definitionsForRole(role: string): KpiDefinition[] {
  return KPI_DICTIONARY.filter((kpi) => kpi.roles.includes(role));
}

export function canAccessKpi(
  role: string,
  code: string,
  rulesValidated: boolean
): boolean {
  const kpi = kpiByCode(code);
  if (!kpi) return false;
  if (!kpi.roles.includes(role)) return false;
  if (kpi.requiresValidatedRules && !rulesValidated) return false;
  return true;
}

/**
 * Suppression des petites cellules : un agrégat portant sur trop peu
 * d'étudiants peut révéler indirectement un détail individuel. Le seuil
 * est un paramètre de politique de l'établissement, pas une constante.
 */
export function suppressSmallCells<T extends { count: number }>(
  cells: readonly T[],
  minCellSize: number
): (Omit<T, "count"> & { count: number | null; suppressed: boolean })[] {
  if (!Number.isInteger(minCellSize) || minCellSize < 1) {
    throw new Error("seuil_cellule_invalide");
  }

  const suppressed = new Set(
    cells.flatMap((cell, index) =>
      cell.count > 0 && cell.count < minCellSize ? [index] : []
    )
  );
  // If exactly one cell is hidden, hide the smallest visible positive cell too:
  // otherwise the total lets a reader recover the suppressed count by subtraction.
  if (suppressed.size === 1) {
    const complementary = cells
      .map((cell, index) => ({ index, count: cell.count }))
      .filter(({ index, count }) => !suppressed.has(index) && count >= minCellSize)
      .sort((a, b) => a.count - b.count || a.index - b.index)[0];
    if (complementary) suppressed.add(complementary.index);
  }

  return cells.map((cell, index) => {
    const isSuppressed = suppressed.has(index);
    const { count, ...rest } = cell;
    return {
      ...rest,
      count: isSuppressed ? null : count,
      suppressed: isSuppressed,
    };
  });
}

export type DataFreshness = {
  completenessRatio: number | null;
  stale: boolean;
  missing: number;
};

/** Fraîcheur et complétude : jamais de valeur inventée si source absente. */
export function dataFreshness(input: {
  expected: number;
  received: number;
  updatedAt: string | null;
  now: string;
  maxAgeHours: number;
}): DataFreshness {
  const missing = Math.max(0, input.expected - input.received);
  const completenessRatio =
    input.expected > 0 ? input.received / input.expected : null;
  let stale = true;
  if (input.updatedAt) {
    const ageMs = Date.parse(input.now) - Date.parse(input.updatedAt);
    stale = Number.isNaN(ageMs) || ageMs > input.maxAgeHours * 3600_000;
  }
  return { completenessRatio, stale, missing };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type ExportRequest = {
  kpi_codes: readonly string[];
  period_start: string;
  period_end: string;
  format: "csv" | "pdf";
  rules_validated?: boolean;
};

/** Un export ne contient que des KPI autorisés pour le rôle. */
export function validateExportRequest(
  role: string,
  request: ExportRequest
): { ok: true } | { ok: false; error: string } {
  if (request.kpi_codes.length === 0 || request.kpi_codes.length > 20) {
    return { ok: false, error: "kpi_invalides" };
  }
  if (
    !DATE.test(request.period_start) ||
    !DATE.test(request.period_end) ||
    request.period_end < request.period_start
  ) {
    return { ok: false, error: "periode_invalide" };
  }
  if (request.format !== "csv" && request.format !== "pdf") {
    return { ok: false, error: "format_invalide" };
  }
  for (const code of request.kpi_codes) {
    if (!canAccessKpi(role, code, request.rules_validated ?? false)) {
      return { ok: false, error: `kpi_non_autorise:${code}` };
    }
  }
  return { ok: true };
}

/**
 * Empreinte de périmètre reproductible (FNV-1a) : même périmètre, même
 * empreinte, pour rapprocher dashboard, rapport et export journalisé.
 */
export function exportScopeFingerprint(input: {
  schoolId: string;
  kpiCodes: readonly string[];
  periodStart: string;
  periodEnd: string;
  filters: Record<string, string>;
}): string {
  const canonical = [
    input.schoolId,
    [...input.kpiCodes].sort().join(","),
    input.periodStart,
    input.periodEnd,
    Object.entries(input.filters)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join("&"),
  ].join("|");
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
