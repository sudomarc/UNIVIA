/**
 * Service comptabilité — recettes (frais de scolarité) + dépenses → solde.
 * Logique pure, testable sans base ni réseau.
 *
 * Périmètre volontairement simple (budget 0 $, pas de données sensibles) :
 * - les RECETTES proviennent des règlements de frais (`payments`) ;
 * - les DÉPENSES sont saisies par la direction (`expenses`).
 * Le solde est DÉRIVÉ (jamais stocké) : solde = recettes − dépenses.
 *
 * Minimisation : montants en GNF (entiers) + dates + libellé. Aucune donnée
 * bancaire, aucune pièce jointe, aucun justificatif numérisé.
 */

import { csvEscape } from "./csv.ts";
import { formatGnf } from "./scolarite.ts";
import { isIsoDate } from "./dashboard.ts";
import { countsAsCollected, type PaymentValidationStatus } from "./payment-validation.ts";

export type CategorieDepense =
  | "salaires"
  | "fournitures"
  | "entretien"
  | "transport"
  | "energie"
  | "loyer"
  | "autre";

export const CATEGORIE_DEPENSE_LABEL: Record<CategorieDepense, string> = {
  salaires: "Salaires",
  fournitures: "Fournitures",
  entretien: "Entretien",
  transport: "Transport",
  energie: "Énergie",
  loyer: "Loyer",
  autre: "Autre",
};

export const CATEGORIES_DEPENSE: CategorieDepense[] = [
  "salaires",
  "fournitures",
  "entretien",
  "transport",
  "energie",
  "loyer",
  "autre",
];

/** Une recette = un règlement de frais (montant + date). */
export type RecetteRow = {
  id: string;
  montant_gnf: number;
  recu_le: string; // date ISO (YYYY-MM-DD)
  libelle?: string | null;
  /** #302 : pending/rejected exclus des recettes et du solde. */
  validation_status?: PaymentValidationStatus | null;
};

/** Une dépense saisie par la direction. */
export type DepenseRow = {
  id: string;
  libelle: string;
  categorie: CategorieDepense;
  montant_gnf: number;
  date_depense: string; // date ISO (YYYY-MM-DD)
  note?: string | null;
  cancelled_at?: string | null;
};

export type EcritureType = "recette" | "depense";

/** Écriture unifiée pour le grand livre (recette ou dépense). */
export type Ecriture = {
  id: string;
  date: string;
  type: EcritureType;
  libelle: string;
  categorie: CategorieDepense | null;
  montant_gnf: number;
};

export type ComptabiliteResult = {
  ecritures: Ecriture[];
  par_categorie: Array<{ categorie: CategorieDepense; montant_gnf: number }>;
  totaux: {
    recettes_gnf: number;
    depenses_gnf: number;
    solde_gnf: number;
    nb_ecritures: number;
  };
};

/**
 * Fusionne recettes et dépenses en un grand livre trié (date décroissante),
 * filtré par période inclusive [from, to] (dates ISO, bornes optionnelles).
 */
export function buildComptabilite(
  raw: { recettes: RecetteRow[]; depenses: DepenseRow[] },
  filters: { from?: string; to?: string } = {}
): ComptabiliteResult {
  const inRange = (date: string) =>
    (!filters.from || date >= filters.from) && (!filters.to || date <= filters.to);

  const ecritures: Ecriture[] = [
    ...raw.recettes
      .filter((r) => inRange(r.recu_le) && countsAsCollected(r.validation_status))
      .map<Ecriture>((r) => ({
        id: `recette-${r.id}`,
        date: r.recu_le,
        type: "recette",
        libelle: r.libelle ?? "Frais de scolarité",
        categorie: null,
        montant_gnf: r.montant_gnf,
      })),
    ...raw.depenses
      .filter((d) => !d.cancelled_at && inRange(d.date_depense))
      .map<Ecriture>((d) => ({
        id: `depense-${d.id}`,
        date: d.date_depense,
        type: "depense",
        libelle: d.libelle,
        categorie: d.categorie,
        montant_gnf: d.montant_gnf,
      })),
  ];

  ecritures.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.localeCompare(b.id)));

  const recettes_gnf = ecritures
    .filter((e) => e.type === "recette")
    .reduce((s, e) => s + e.montant_gnf, 0);
  const depenses_gnf = ecritures
    .filter((e) => e.type === "depense")
    .reduce((s, e) => s + e.montant_gnf, 0);

  const catMap = new Map<CategorieDepense, number>();
  for (const e of ecritures) {
    if (e.type === "depense" && e.categorie) {
      catMap.set(e.categorie, (catMap.get(e.categorie) ?? 0) + e.montant_gnf);
    }
  }
  const par_categorie = [...catMap.entries()]
    .map(([categorie, montant_gnf]) => ({ categorie, montant_gnf }))
    .sort((a, b) => b.montant_gnf - a.montant_gnf);

  return {
    ecritures,
    par_categorie,
    totaux: {
      recettes_gnf,
      depenses_gnf,
      solde_gnf: recettes_gnf - depenses_gnf,
      nb_ecritures: ecritures.length,
    },
  };
}

/** Export CSV du grand livre. BOM UTF-8 + CRLF (RFC 4180). */
export function buildComptabiliteCsv(ecritures: Ecriture[]): string {
  const lines: string[] = [
    ["date", "type", "libelle", "categorie", "montant_gnf"].map(csvEscape).join(","),
  ];
  for (const e of ecritures) {
    lines.push(
      [
        e.date,
        e.type,
        e.libelle,
        e.categorie ? CATEGORIE_DEPENSE_LABEL[e.categorie] : "",
        String(e.montant_gnf),
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

/** Maximum positif stockable par les colonnes PostgreSQL INTEGER. */
const MAX_GNF_AMOUNT = 2_147_483_647;

/** Validation d'une saisie de dépense (avant insertion). */
export function validateDepense(input: {
  libelle?: unknown;
  categorie?: unknown;
  montant_gnf?: unknown;
  date_depense?: unknown;
  note?: unknown;
}): { ok: true } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "corps_invalide" };
  }
  if (typeof input.libelle !== "string" || input.libelle.trim().length < 2 || input.libelle.trim().length > 120) {
    return { ok: false, error: "libelle_requis" };
  }
  if (
    typeof input.categorie !== "string" ||
    !CATEGORIES_DEPENSE.includes(input.categorie as CategorieDepense)
  ) {
    return { ok: false, error: "categorie_invalide" };
  }
  if (
    typeof input.montant_gnf !== "number" ||
    !Number.isSafeInteger(input.montant_gnf) ||
    input.montant_gnf <= 0 ||
    input.montant_gnf > MAX_GNF_AMOUNT
  ) {
    return { ok: false, error: "montant_invalide" };
  }
  if (typeof input.date_depense !== "string" || !isIsoDate(input.date_depense)) {
    return { ok: false, error: "date_invalide" };
  }
  if (
    input.note !== undefined &&
    input.note !== null &&
    (typeof input.note !== "string" || input.note.trim().length > 500)
  ) {
    return { ok: false, error: "note_invalide" };
  }
  return { ok: true };
}

/** Résumé lisible du solde (affichage), signe explicite. */
export function libelleSolde(solde: number): string {
  if (solde === 0) return "Équilibré";
  return `${solde > 0 ? "Excédent" : "Déficit"} : ${formatGnf(Math.abs(solde))}`;
}

/**
 * Rapport comptabilité filtré (#202) : une seule source pour l'écran,
 * l'export CSV et l'impression PDF, donc des totaux toujours cohérents
 * avec les écritures affichées/exportées/imprimées.
 *
 * Filtres : période [from, to], type (recettes/dépenses), statut de
 * validation des paiements, catégorie de dépense, recherche texte.
 * Encaissés = paiements validés/historiques uniquement (#302) ;
 * pending/rejected sont listables pour suivi mais jamais comptés dans
 * les recettes ni le solde. Dépenses annulées exclues des totaux.
 */
export type AccountingReportFilters = {
  from?: string;
  to?: string;
  kind?: "all" | "recette" | "depense";
  /** Statut de validation paiement ; absent = tous, comptés selon #302. */
  status?: PaymentValidationStatus;
  categorie?: CategorieDepense;
  query?: string;
};

export type AccountingReportPayment = RecetteRow & {
  student_name?: string | null;
  fee_label?: string | null;
};

export type AccountingReportRow = {
  id: string;
  date: string;
  type: EcritureType;
  libelle: string;
  categorie: CategorieDepense | null;
  statut: string;
  montant_gnf: number;
  /** Comptée dans les totaux (recette encaissée / dépense non annulée). */
  counted: boolean;
};

export type AccountingReport = {
  rows: AccountingReportRow[];
  totaux: {
    recettes_gnf: number;
    depenses_gnf: number;
    solde_gnf: number;
    nb_ecritures: number;
    nb_non_comptabilisees: number;
  };
};

export function parseAccountingReportFilters(
  params: URLSearchParams
): { ok: true; filters: AccountingReportFilters } | { ok: false; error: string } {
  const from = params.get("from") ?? undefined;
  const to = params.get("to") ?? undefined;
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to)) || (from && to && from > to)) {
    return { ok: false, error: "periode_invalide" };
  }
  const kindRaw = params.get("kind") ?? "all";
  if (!["all", "recette", "depense"].includes(kindRaw)) {
    return { ok: false, error: "type_invalide" };
  }
  const statusRaw = params.get("status") ?? undefined;
  if (statusRaw && !["pending", "validated", "rejected", "legacy"].includes(statusRaw)) {
    return { ok: false, error: "statut_invalide" };
  }
  const categorieRaw = params.get("categorie") ?? undefined;
  if (categorieRaw && !CATEGORIES_DEPENSE.includes(categorieRaw as CategorieDepense)) {
    return { ok: false, error: "categorie_invalide" };
  }
  const query = (params.get("q") ?? "").trim().slice(0, 120) || undefined;
  return {
    ok: true,
    filters: {
      from,
      to,
      kind: kindRaw as AccountingReportFilters["kind"],
      status: statusRaw as PaymentValidationStatus | undefined,
      categorie: categorieRaw as CategorieDepense | undefined,
      query,
    },
  };
}

export function buildAccountingReport(
  raw: { payments: AccountingReportPayment[]; expenses: DepenseRow[] },
  filters: AccountingReportFilters = {}
): AccountingReport {
  const inRange = (date: string) =>
    (!filters.from || date >= filters.from) && (!filters.to || date <= filters.to);
  const needle = filters.query?.toLocaleLowerCase("fr");
  const matchesQuery = (text: string) =>
    !needle || text.toLocaleLowerCase("fr").includes(needle);
  const kind = filters.kind ?? "all";

  const rows: AccountingReportRow[] = [];
  if (kind !== "depense" && !filters.categorie) {
    for (const payment of raw.payments) {
      if (!inRange(payment.recu_le)) continue;
      if (filters.status && payment.validation_status !== filters.status) continue;
      const libelle = [
        payment.student_name,
        payment.fee_label ?? payment.libelle ?? "Frais de scolarité",
      ]
        .filter(Boolean)
        .join(" · ");
      if (!matchesQuery(libelle)) continue;
      rows.push({
        id: `recette-${payment.id}`,
        date: payment.recu_le,
        type: "recette",
        libelle,
        categorie: null,
        statut: payment.validation_status ?? "legacy",
        montant_gnf: payment.montant_gnf,
        counted: countsAsCollected(payment.validation_status),
      });
    }
  }
  if (kind !== "recette" && !filters.status) {
    for (const expense of raw.expenses) {
      if (!inRange(expense.date_depense)) continue;
      if (filters.categorie && expense.categorie !== filters.categorie) continue;
      if (!matchesQuery(`${expense.libelle} ${expense.categorie}`)) continue;
      rows.push({
        id: `depense-${expense.id}`,
        date: expense.date_depense,
        type: "depense",
        libelle: expense.libelle,
        categorie: expense.categorie,
        statut: expense.cancelled_at ? "annulee" : "enregistree",
        montant_gnf: expense.montant_gnf,
        counted: !expense.cancelled_at,
      });
    }
  }
  rows.sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.localeCompare(b.id)
  );
  const recettes = rows
    .filter((row) => row.type === "recette" && row.counted)
    .reduce((sum, row) => sum + row.montant_gnf, 0);
  const depenses = rows
    .filter((row) => row.type === "depense" && row.counted)
    .reduce((sum, row) => sum + row.montant_gnf, 0);
  return {
    rows,
    totaux: {
      recettes_gnf: recettes,
      depenses_gnf: depenses,
      solde_gnf: recettes - depenses,
      nb_ecritures: rows.length,
      nb_non_comptabilisees: rows.filter((row) => !row.counted).length,
    },
  };
}

/** Export CSV du rapport filtré : mêmes lignes et totaux que l'écran. */
export function buildAccountingReportCsv(report: AccountingReport): string {
  const lines: string[] = [
    ["date", "type", "libelle", "categorie", "statut", "montant_gnf", "comptabilisee"]
      .map(csvEscape)
      .join(","),
  ];
  for (const row of report.rows) {
    lines.push(
      [
        row.date,
        row.type,
        row.libelle,
        row.categorie ? CATEGORIE_DEPENSE_LABEL[row.categorie] : "",
        row.statut,
        String(row.montant_gnf),
        row.counted ? "oui" : "non",
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  lines.push(
    ["", "total_recettes", "", "", "", String(report.totaux.recettes_gnf), ""]
      .map(csvEscape)
      .join(","),
    ["", "total_depenses", "", "", "", String(report.totaux.depenses_gnf), ""]
      .map(csvEscape)
      .join(","),
    ["", "solde", "", "", "", String(report.totaux.solde_gnf), ""]
      .map(csvEscape)
      .join(",")
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

/** Lignes d'impression du rapport filtré : mêmes totaux que l'écran/CSV. */
export function accountingReportPrintLines(input: {
  schoolName: string;
  filters: AccountingReportFilters;
  report: AccountingReport;
  generatedAt: string;
}): string[] {
  const { filters, report } = input;
  const period =
    filters.from || filters.to
      ? `${filters.from ?? "debut"} au ${filters.to ?? "fin"}`
      : "toutes periodes";
  return [
    "UNIVIA - Rapport comptabilite",
    `Etablissement : ${input.schoolName}`,
    `Periode : ${period}`,
    `Genere le : ${input.generatedAt}`,
    "",
    ...report.rows.map(
      (row) =>
        `${row.date}  ${row.type === "recette" ? "Recette" : "Depense"}  ${row.libelle}  ${row.statut}  ${row.montant_gnf} GNF${row.counted ? "" : " (non comptabilisee)"}`
    ),
    "",
    `Total recettes encaissees : ${report.totaux.recettes_gnf} GNF`,
    `Total depenses : ${report.totaux.depenses_gnf} GNF`,
    `Solde : ${report.totaux.solde_gnf} GNF`,
    "Recettes = paiements valides ou historiques uniquement.",
  ];
}
