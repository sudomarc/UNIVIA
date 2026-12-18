/**
 * Barèmes de frais par formation et année académique (#312).
 *
 * Logique pure. Une grille est versionnée : brouillon modifiable, publiée
 * immuable, archivée quand une nouvelle version la remplace. Une nouvelle
 * grille ne change jamais les obligations déjà créées (le tarif est figé
 * sur la ligne `fees` au moment de sa création). Les catégories
 * obligatoire/facultatif alimentent la priorité du crédit étudiant (#303).
 */

export type FeeCategory = "mandatory" | "optional";
export type FeeScheduleStatus = "draft" | "published" | "archived";

export type FeeScheduleItemInput = {
  libelle?: unknown;
  category?: unknown;
  montant_gnf?: unknown;
  echeance?: unknown;
};

export type FeeScheduleItem = {
  libelle: string;
  category: FeeCategory;
  montant_gnf: number;
  echeance: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_GNF = 2_147_483_647;

export function parseFeeScheduleItems(
  input: unknown
): { ok: true; items: FeeScheduleItem[] } | { ok: false; error: string } {
  if (!Array.isArray(input) || input.length === 0 || input.length > 50) {
    return { ok: false, error: "lignes_bareme_invalides" };
  }
  const items: FeeScheduleItem[] = [];
  const seen = new Set<string>();
  for (const raw of input as FeeScheduleItemInput[]) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "ligne_bareme_invalide" };
    const libelle = typeof raw.libelle === "string" ? raw.libelle.trim() : "";
    if (libelle.length < 2 || libelle.length > 120) {
      return { ok: false, error: "libelle_bareme_invalide" };
    }
    if (raw.category !== "mandatory" && raw.category !== "optional") {
      return { ok: false, error: "categorie_bareme_invalide" };
    }
    if (
      typeof raw.montant_gnf !== "number" ||
      !Number.isSafeInteger(raw.montant_gnf) ||
      raw.montant_gnf <= 0 ||
      raw.montant_gnf > MAX_GNF
    ) {
      return { ok: false, error: "montant_bareme_invalide" };
    }
    const echeance =
      raw.echeance === undefined || raw.echeance === null ? null : raw.echeance;
    if (echeance !== null && (typeof echeance !== "string" || !ISO_DATE.test(echeance))) {
      return { ok: false, error: "echeance_bareme_invalide" };
    }
    const key = `${libelle.toLowerCase()}|${raw.category}`;
    if (seen.has(key)) return { ok: false, error: "ligne_bareme_dupliquee" };
    seen.add(key);
    items.push({
      libelle,
      category: raw.category,
      montant_gnf: raw.montant_gnf,
      echeance: echeance as string | null,
    });
  }
  return { ok: true, items };
}

export function feeScheduleTotals(items: readonly FeeScheduleItem[]): {
  total_gnf: number;
  mandatory_gnf: number;
  optional_gnf: number;
} {
  let mandatory = 0;
  let optional = 0;
  for (const item of items) {
    if (item.category === "mandatory") mandatory += item.montant_gnf;
    else optional += item.montant_gnf;
  }
  return { total_gnf: mandatory + optional, mandatory_gnf: mandatory, optional_gnf: optional };
}

/** Ordre d'affectation du crédit : obligatoires d'abord, échéance ensuite. */
export function orderFeeItemsForCredit<T extends FeeScheduleItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.category !== b.category) return a.category === "mandatory" ? -1 : 1;
    const dateA = a.echeance ?? "9999-12-31";
    const dateB = b.echeance ?? "9999-12-31";
    if (dateA !== dateB) return dateA < dateB ? -1 : 1;
    return a.libelle.localeCompare(b.libelle, "fr");
  });
}

/** Seul un brouillon est modifiable ; publié/archivé = historique figé. */
export function canEditFeeSchedule(status: FeeScheduleStatus): boolean {
  return status === "draft";
}

export function canPublishFeeSchedule(status: FeeScheduleStatus): boolean {
  return status === "draft";
}

/** Génération des obligations : Direction/admin/comptabilité, jamais scolarité. */
export const FEE_OBLIGATION_GENERATOR_ROLES = [
  "director",
  "admin",
  "accountant",
] as const;

export function canGenerateFeeObligations(role: string): boolean {
  return (FEE_OBLIGATION_GENERATOR_ROLES as readonly string[]).includes(role);
}

export type FeeObligationGenerationReport = {
  fee_schedule_id: string;
  version: number;
  academic_year: string;
  item_count: number;
  class_count: number;
  student_count: number;
  expected_count: number;
  created_count: number;
  existing_count: number;
  skipped_enrollment_count: number;
  generated_at: string;
};

const REPORT_COUNT_KEYS = [
  "version",
  "item_count",
  "class_count",
  "student_count",
  "expected_count",
  "created_count",
  "existing_count",
  "skipped_enrollment_count",
] as const;

/** Valide le rapport RPC avant affichage ; aucun compteur inventé côté client. */
export function parseFeeObligationGenerationReport(
  input: unknown
): FeeObligationGenerationReport | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  if (typeof raw.fee_schedule_id !== "string" || !raw.fee_schedule_id) return null;
  if (typeof raw.academic_year !== "string" || !raw.academic_year) return null;
  if (typeof raw.generated_at !== "string" || !raw.generated_at) return null;
  for (const key of REPORT_COUNT_KEYS) {
    const value = raw[key];
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
      return null;
    }
  }
  const report = raw as unknown as FeeObligationGenerationReport;
  if (report.created_count + report.existing_count !== report.expected_count) {
    return null;
  }
  if (report.expected_count !== report.item_count * report.class_count) {
    return null;
  }
  return {
    fee_schedule_id: report.fee_schedule_id,
    version: report.version,
    academic_year: report.academic_year,
    item_count: report.item_count,
    class_count: report.class_count,
    student_count: report.student_count,
    expected_count: report.expected_count,
    created_count: report.created_count,
    existing_count: report.existing_count,
    skipped_enrollment_count: report.skipped_enrollment_count,
    generated_at: report.generated_at,
  };
}

const FEE_GENERATION_ERROR_LABEL: Record<string, string> = {
  permission_bareme_requise:
    "Accès refusé : la génération des obligations est réservée à la Direction, à l'administration et à la comptabilité.",
  bareme_introuvable: "Grille introuvable dans cet établissement.",
  bareme_non_publie:
    "Seule la version publiée d'une grille peut générer des obligations.",
  fonctionnalite_non_deployee:
    "Fonctionnalité non déployée : la migration de génération des obligations n'est pas encore appliquée sur cet environnement.",
  generation_obligations_impossible:
    "La génération des obligations a échoué. Aucune obligation partielle n'a été créée.",
};

export function feeGenerationErrorLabel(code: string): string {
  return (
    FEE_GENERATION_ERROR_LABEL[code] ??
    "La génération des obligations est momentanément indisponible."
  );
}
