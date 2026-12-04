import { isPendingOrRejectedPayment } from "./accounting-payment-status.ts";

/**
 * Service scolarité — frais de scolarité (logique pure, testable sans base).
 *
 * Modèle (voir docs/frais-scolarite.md et supabase/migrations/2026-11-16_*) :
 * - un `frais` (fee) est ATTENDU pour une CLASSE sur une période ;
 * - un `reglement` (payment) est REÇU pour un ÉLÈVE.
 *
 * Minimisation des données (élèves possiblement mineurs) : uniquement des
 * montants en GNF (entiers) et des dates. Aucune donnée de paiement sensible
 * (pas de carte, pas de coordonnées bancaires, pas de pièce d'identité).
 */

import { csvEscape } from "./csv.ts";
import { isIsoDate } from "./dashboard.ts";

/** Montant en GNF, séparateur de milliers insécable (affichage). */
export function formatGnf(montant: number): string {
  return `${Math.round(montant).toLocaleString("fr-FR")} GNF`;
}

export type ScolariteClasseRow = { id: string; nom: string };
export type ScolariteEleveRow = {
  id: string;
  nom: string;
  classe_id: string;
  photo_url?: string | null;
};

export type FraisRow = {
  id: string;
  classe_id: string;
  libelle: string;
  annee_scolaire: string;
  montant_gnf: number;
  echeance?: string | null;
};

export type ReglementRow = {
  id: string;
  student_id: string;
  fee_id: string;
  montant_gnf: number;
  recu_le: string; // date ISO (YYYY-MM-DD)
  note?: string | null;
  /** Validation status; NULL for rows that predate the status column (#302). */
  status?: string | null;
};

/** Statut d'un élève vis-à-vis des frais attendus pour sa classe. */
export type StatutFrais = "regle" | "partiel" | "impaye" | "sans-frais";

export const STATUT_FRAIS_LABEL: Record<StatutFrais, string> = {
  regle: "RÉGLÉ",
  partiel: "PARTIEL",
  impaye: "IMPAYÉ",
  "sans-frais": "AUCUN FRAIS",
};

/**
 * Statut dérivé (jamais stocké) :
 * - `attendu` ≤ 0 → aucun frais défini pour la classe ;
 * - `regle` ≥ `attendu` → réglé ;
 * - 0 < `regle` < `attendu` → partiel ;
 * - `regle` = 0 → impayé.
 */
export function statutFrais(attendu: number, regle: number): StatutFrais {
  if (attendu <= 0) return "sans-frais";
  if (regle >= attendu) return "regle";
  if (regle > 0) return "partiel";
  return "impaye";
}

export type ScolariteLigne = {
  eleve_id: string;
  eleve: string;
  classe_id: string;
  classe: string;
  photo_url?: string | null;
  attendu_gnf: number;
  regle_gnf: number;
  solde_gnf: number;
  statut: StatutFrais;
};

export type ScolariteClasseResume = {
  classe_id: string;
  classe: string;
  eleves: number;
  attendu_gnf: number;
  regle_gnf: number;
  solde_gnf: number;
  /** Taux de recouvrement 0..1 (0 si aucun frais attendu). */
  taux: number;
};

export type ScolariteResult = {
  lignes: ScolariteLigne[];
  par_classe: ScolariteClasseResume[];
  totaux: {
    eleves: number;
    attendu_gnf: number;
    regle_gnf: number;
    solde_gnf: number;
    taux: number;
  };
};

/**
 * Agrège frais (par classe) + règlements (par élève) en lignes par élève,
 * résumé par classe et totaux. `solde = attendu - regle` (peut être négatif si
 * un trop-perçu a été enregistré ; on ne le masque pas, l'agent doit le voir).
 */
export function buildScolarite(
  raw: {
    classes: ScolariteClasseRow[];
    eleves: ScolariteEleveRow[];
    frais: FraisRow[];
    reglements: ReglementRow[];
  },
  filters: { classe?: string; statut?: StatutFrais; annee_scolaire?: string } = {}
): ScolariteResult {
  const classeNom = new Map(raw.classes.map((c) => [c.id, c.nom]));
  const eleveClasse = new Map(raw.eleves.map((eleve) => [eleve.id, eleve.classe_id]));
  const frais = raw.frais.filter(
    (fee) => !filters.annee_scolaire || fee.annee_scolaire === filters.annee_scolaire
  );
  const fraisParId = new Map(frais.map((fee) => [fee.id, fee]));

  // Attendu = somme des frais de la classe pour la période sélectionnée.
  const attenduParClasse = new Map<string, number>();
  for (const fee of frais) {
    attenduParClasse.set(
      fee.classe_id,
      (attenduParClasse.get(fee.classe_id) ?? 0) + fee.montant_gnf
    );
  }

  // Réglé = paiements imputés à leurs frais exacts. Cela évite qu'un règlement
  // d'une ancienne année ou d'un autre frais réduise le solde de la période.
  const regleParEleve = new Map<string, number>();
  for (const payment of raw.reglements) {
    const fee = fraisParId.get(payment.fee_id);
    const studentClassId = eleveClasse.get(payment.student_id);
    if (!fee || !studentClassId || fee.classe_id !== studentClassId) continue;
    // A payment settles a fee only once accounting validated it. A pending
    // declaration or a rejected payment never reached the institution and must
    // not reduce the student's balance (#302). Historical rows with a NULL
    // status predate the column and remain settled money.
    if (isPendingOrRejectedPayment(payment.status)) continue;
    regleParEleve.set(
      payment.student_id,
      (regleParEleve.get(payment.student_id) ?? 0) + payment.montant_gnf
    );
  }

  const eleves = raw.eleves.filter((e) => !filters.classe || e.classe_id === filters.classe);

  let lignes: ScolariteLigne[] = eleves.map((e) => {
    const attendu = attenduParClasse.get(e.classe_id) ?? 0;
    const regle = regleParEleve.get(e.id) ?? 0;
    return {
      eleve_id: e.id,
      eleve: e.nom,
      classe_id: e.classe_id,
      classe: classeNom.get(e.classe_id) ?? "",
      photo_url: e.photo_url,
      attendu_gnf: attendu,
      regle_gnf: regle,
      solde_gnf: attendu - regle,
      statut: statutFrais(attendu, regle),
    };
  });

  if (filters.statut) {
    lignes = lignes.filter((l) => l.statut === filters.statut);
  }

  lignes.sort(
    (a, b) => a.classe.localeCompare(b.classe, "fr") || a.eleve.localeCompare(b.eleve, "fr")
  );

  // Résumé par classe (recalculé sur les lignes filtrées).
  const parClasseMap = new Map<string, ScolariteClasseResume>();
  for (const l of lignes) {
    const agg =
      parClasseMap.get(l.classe_id) ??
      {
        classe_id: l.classe_id,
        classe: l.classe,
        eleves: 0,
        attendu_gnf: 0,
        regle_gnf: 0,
        solde_gnf: 0,
        taux: 0,
      };
    agg.eleves += 1;
    agg.attendu_gnf += l.attendu_gnf;
    agg.regle_gnf += l.regle_gnf;
    agg.solde_gnf += l.solde_gnf;
    parClasseMap.set(l.classe_id, agg);
  }
  const parClasse = [...parClasseMap.values()].sort((a, b) =>
    a.classe.localeCompare(b.classe, "fr")
  );
  for (const c of parClasse) c.taux = c.attendu_gnf > 0 ? c.regle_gnf / c.attendu_gnf : 0;

  const totaux = lignes.reduce(
    (acc, l) => {
      acc.eleves += 1;
      acc.attendu_gnf += l.attendu_gnf;
      acc.regle_gnf += l.regle_gnf;
      acc.solde_gnf += l.solde_gnf;
      return acc;
    },
    { eleves: 0, attendu_gnf: 0, regle_gnf: 0, solde_gnf: 0, taux: 0 }
  );
  totaux.taux = totaux.attendu_gnf > 0 ? totaux.regle_gnf / totaux.attendu_gnf : 0;

  return { lignes, par_classe: parClasse, totaux };
}

/** Export CSV des lignes (une par élève). BOM UTF-8 + CRLF (RFC 4180). */
export function buildScolariteCsv(lignes: ScolariteLigne[]): string {
  const lines: string[] = [
    ["eleve", "classe", "attendu_gnf", "regle_gnf", "solde_gnf", "statut"].map(csvEscape).join(","),
  ];
  for (const l of lignes) {
    lines.push(
      [
        l.eleve,
        l.classe,
        String(l.attendu_gnf),
        String(l.regle_gnf),
        String(l.solde_gnf),
        STATUT_FRAIS_LABEL[l.statut],
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

/**
 * Vrai si `candidat` est un doublon d'un règlement existant : même élève, même
 * frais, même montant et même date. Sert à prévenir (sans le bloquer
 * arbitrairement) une double saisie.
 */
export function isReglementDuplicate(
  existing: ReglementRow[],
  candidat: Pick<ReglementRow, "student_id" | "fee_id" | "montant_gnf" | "recu_le">
): boolean {
  return existing.some(
    (r) =>
      r.student_id === candidat.student_id &&
      r.fee_id === candidat.fee_id &&
      r.montant_gnf === candidat.montant_gnf &&
      r.recu_le === candidat.recu_le
  );
}

/** Maximum positif stockable par les colonnes PostgreSQL INTEGER. */
const MAX_GNF_AMOUNT = 2_147_483_647;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Validation d'une grille de frais par classe et année scolaire. */
export function validateFrais(input: {
  classe_id?: unknown;
  libelle?: unknown;
  annee_scolaire?: unknown;
  montant_gnf?: unknown;
  echeance?: unknown;
}): { ok: true } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "corps_invalide" };
  }
  if (typeof input.classe_id !== "string" || !UUID.test(input.classe_id)) {
    return { ok: false, error: "classe_invalide" };
  }
  if (typeof input.libelle !== "string" || input.libelle.trim().length < 2 || input.libelle.trim().length > 120) {
    return { ok: false, error: "libelle_invalide" };
  }
  if (typeof input.annee_scolaire !== "string" || !/^\d{4}-\d{4}$/.test(input.annee_scolaire)) {
    return { ok: false, error: "annee_scolaire_invalide" };
  }
  const [startYear, endYear] = input.annee_scolaire.split("-").map(Number);
  if (endYear !== startYear + 1) return { ok: false, error: "annee_scolaire_invalide" };
  if (
    typeof input.montant_gnf !== "number" ||
    !Number.isSafeInteger(input.montant_gnf) ||
    input.montant_gnf <= 0 ||
    input.montant_gnf > MAX_GNF_AMOUNT
  ) {
    return { ok: false, error: "montant_invalide" };
  }
  if (
    input.echeance !== undefined &&
    input.echeance !== null &&
    input.echeance !== "" &&
    (typeof input.echeance !== "string" || !isIsoDate(input.echeance))
  ) {
    return { ok: false, error: "echeance_invalide" };
  }
  return { ok: true };
}

/** Validation d'une saisie de règlement (avant insertion). */
export function validateReglement(input: {
  student_id?: unknown;
  fee_id?: unknown;
  montant_gnf?: unknown;
  recu_le?: unknown;
  note?: unknown;
}): { ok: true } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "corps_invalide" };
  }
  if (typeof input.student_id !== "string" || !input.student_id.trim()) {
    return { ok: false, error: "eleve_requis" };
  }
  if (typeof input.fee_id !== "string" || !input.fee_id.trim()) {
    return { ok: false, error: "frais_requis" };
  }
  if (
    typeof input.montant_gnf !== "number" ||
    !Number.isSafeInteger(input.montant_gnf) ||
    input.montant_gnf <= 0 ||
    input.montant_gnf > MAX_GNF_AMOUNT
  ) {
    return { ok: false, error: "montant_invalide" };
  }
  if (typeof input.recu_le !== "string" || !isIsoDate(input.recu_le)) {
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
