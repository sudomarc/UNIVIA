/**
 * Import/export contrôlé des données institutionnelles (#438).
 *
 * Modèles versionnés par domaine, simulation (dry-run) produisant le
 * même rapport que l'exécution sans écrire, doublons et conflits
 * expliqués sans écrasement silencieux, aucune fusion automatique de
 * personnes ambiguës. L'exécution réelle exige autorisation, sauvegarde
 * vérifiée, rapprochement et plan de retour.
 */

export type ImportDomain =
  | "students"
  | "staff"
  | "programs"
  | "groups"
  | "courses"
  | "enrollments";

export type ImportTemplate = {
  domain: ImportDomain;
  version: number;
  requiredColumns: readonly string[];
  optionalColumns: readonly string[];
};

export const IMPORT_TEMPLATES: Record<ImportDomain, ImportTemplate> = {
  students: {
    domain: "students",
    version: 1,
    requiredColumns: ["external_id", "nom"],
    optionalColumns: ["prenom", "email", "telephone", "classe_external_id"],
  },
  staff: {
    domain: "staff",
    version: 1,
    requiredColumns: ["external_id", "nom"],
    optionalColumns: ["prenom", "email", "fonction"],
  },
  programs: {
    domain: "programs",
    version: 1,
    requiredColumns: ["external_id", "nom"],
    optionalColumns: ["code", "niveau"],
  },
  groups: {
    domain: "groups",
    version: 1,
    requiredColumns: ["external_id", "nom"],
    optionalColumns: ["programme_external_id", "capacite"],
  },
  courses: {
    domain: "courses",
    version: 1,
    requiredColumns: ["external_id", "nom"],
    optionalColumns: ["code", "credits", "programme_external_id"],
  },
  enrollments: {
    domain: "enrollments",
    version: 1,
    requiredColumns: ["external_id", "etudiant_external_id", "annee"],
    optionalColumns: ["groupe_external_id", "statut"],
  },
};

export type ImportRowAction = "create" | "skip_existing" | "conflict" | "error";

export type ImportRowPlan = {
  row: number;
  external_id: string | null;
  action: ImportRowAction;
  error: string | null;
};

export type ImportPlan = {
  domain: ImportDomain;
  template_version: number;
  rows: ImportRowPlan[];
  counts: Record<ImportRowAction, number>;
};

const EXTERNAL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * Plan d'import pur : dry-run et exécution partagent exactement ce
 * rapport. `existingMappings` = identifiants externes déjà liés dans le
 * tenant ; un doublon dans le fichier est un conflit à arbitrer.
 */
export function planImport(
  domain: ImportDomain,
  rows: readonly Record<string, unknown>[],
  existingMappings: ReadonlyMap<string, string>
): ImportPlan {
  const template = IMPORT_TEMPLATES[domain];
  const allowed = new Set([
    ...template.requiredColumns,
    ...template.optionalColumns,
  ]);
  const seenInFile = new Set<string>();
  const plans: ImportRowPlan[] = rows.map((row, index) => {
    const rowNo = index + 1;
    const externalId =
      typeof row.external_id === "string" ? row.external_id.trim() : "";
    if (!EXTERNAL_ID.test(externalId)) {
      return { row: rowNo, external_id: null, action: "error", error: "external_id_invalide" };
    }
    for (const column of template.requiredColumns) {
      const value = row[column];
      if (typeof value !== "string" || value.trim().length === 0) {
        return {
          row: rowNo,
          external_id: externalId,
          action: "error",
          error: `colonne_requise_manquante:${column}`,
        };
      }
    }
    for (const column of Object.keys(row)) {
      if (!allowed.has(column)) {
        return {
          row: rowNo,
          external_id: externalId,
          action: "error",
          error: `colonne_inconnue:${column}`,
        };
      }
      const value = row[column];
      if (value !== undefined && value !== null && typeof value !== "string") {
        return {
          row: rowNo,
          external_id: externalId,
          action: "error",
          error: `valeur_non_texte:${column}`,
        };
      }
      if (typeof value === "string" && value.length > 500) {
        return {
          row: rowNo,
          external_id: externalId,
          action: "error",
          error: `valeur_trop_longue:${column}`,
        };
      }
    }
    if (seenInFile.has(externalId)) {
      return {
        row: rowNo,
        external_id: externalId,
        action: "conflict",
        error: "doublon_dans_fichier",
      };
    }
    seenInFile.add(externalId);
    if (existingMappings.has(externalId)) {
      // Déjà lié : idempotent, aucun écrasement silencieux.
      return {
        row: rowNo,
        external_id: externalId,
        action: "skip_existing",
        error: null,
      };
    }
    return { row: rowNo, external_id: externalId, action: "create", error: null };
  });

  const counts: Record<ImportRowAction, number> = {
    create: 0,
    skip_existing: 0,
    conflict: 0,
    error: 0,
  };
  for (const plan of plans) counts[plan.action] += 1;
  return { domain, template_version: template.version, rows: plans, counts };
}

/** Reprise après interruption : lignes non encore journalisées. */
export function remainingImportRows(
  plan: ImportPlan,
  journaledRowNumbers: ReadonlySet<number>
): ImportRowPlan[] {
  return plan.rows.filter(
    (row) => row.action === "create" && !journaledRowNumbers.has(row.row)
  );
}

const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$/;

export function isValidImportIdempotencyKey(key: string): boolean {
  return IDEMPOTENCY_KEY.test(key ?? "");
}

/** Rapport d'erreurs téléchargeable, injection CSV neutralisée en amont. */
export function importErrorReport(plan: ImportPlan): string[] {
  return plan.rows
    .filter((row) => row.action === "error" || row.action === "conflict")
    .map((row) => `${row.row};${row.external_id ?? ""};${row.action};${row.error ?? ""}`);
}
