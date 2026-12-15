/**
 * Service admissions — candidatures par programme (logique pure, testable sans base).
 *
 * Modèle (voir docs/admissions.md et supabase/migrations/2026-12-03_admissions.sql) :
 * - une `admission` est une CANDIDATURE rattachée à une classe/programme ;
 * - statuts : candidat → admis | rejete ; admis → inscrit (crée l'élève) | rejete.
 *
 * Minimisation des données (candidats possiblement mineurs) : nom + programme +
 * statut + dates uniquement. Aucun téléphone, email, photo ni pièce d'identité.
 */

import { csvEscape } from "./csv.ts";

export type StatutAdmission = "candidat" | "admis" | "rejete" | "inscrit";

export const STATUT_ADMISSION_LABEL: Record<StatutAdmission, string> = {
  candidat: "CANDIDAT",
  admis: "ADMIS",
  rejete: "REJETÉ",
  inscrit: "INSCRIT",
};

/** Statuts qu'une décision peut appliquer (l'inscription a sa propre route). */
export const STATUTS_DECISION: StatutAdmission[] = ["admis", "rejete"];

export const STATUTS_ADMISSION: StatutAdmission[] = ["candidat", "admis", "rejete", "inscrit"];

export type ProgrammeRow = {
  id: string;
  nom: string;
  niveau?: string | null;
  option?: string | null;
  departement?: string | null;
};

export type AdmissionRow = {
  id: string;
  nom: string;
  classe_id: string;
  statut: StatutAdmission;
  date_candidature: string; // date ISO (YYYY-MM-DD)
  date_decision?: string | null;
  student_id?: string | null;
  note?: string | null;
};

export type AdmissionLigne = AdmissionRow & {
  programme: string;
};

export type AdmissionProgrammeResume = {
  programme_id: string;
  programme: string;
  candidatures: number;
  en_attente: number;
  admis: number;
  rejetes: number;
  inscrits: number;
  /** Taux d'admission 0..1 : (admis + inscrits) / candidatures. */
  taux: number;
};

export type AdmissionsResult = {
  lignes: AdmissionLigne[];
  par_programme: AdmissionProgrammeResume[];
  totaux: {
    candidatures: number;
    en_attente: number;
    admis: number;
    rejetes: number;
    inscrits: number;
    taux: number;
  };
};

/**
 * Libellé lisible d'un programme. `classes.nom` porte déjà souvent le parcours ;
 * on n'ajoute le département et l'option que s'ils apportent une information
 * absente du nom (évite « L1 Informatique · Informatique »).
 */
export function programmeLabel(programme: ProgrammeRow): string {
  const parts = [programme.nom];
  for (const extra of [programme.departement, programme.option]) {
    const value = extra?.trim();
    if (value && !programme.nom.toLocaleLowerCase("fr").includes(value.toLocaleLowerCase("fr"))) {
      parts.push(value);
    }
  }
  return parts.join(" · ");
}

/** Vrai uniquement pour une date calendaire réelle `YYYY-MM-DD`. */
export function isoDateValide(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Transitions autorisées. Une candidature ne peut pas être inscrite sans avoir
 * été admise, et un refus/une inscription est terminal (pas de retour arrière
 * silencieux : il faut une nouvelle candidature).
 */
export function transitionAutorisee(actuel: StatutAdmission, cible: StatutAdmission): boolean {
  if (actuel === "candidat") return cible === "admis" || cible === "rejete";
  if (actuel === "admis") return cible === "inscrit" || cible === "rejete";
  return false;
}

/** Vrai pour un UUID canonique (les identifiants Supabase sont des UUID v4). */
export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/** Validation d'une candidature avant insertion. */
export function validateAdmission(input: {
  nom?: string;
  classe_id?: string;
}): { ok: true } | { ok: false; error: string } {
  const nom = input.nom?.trim() ?? "";
  if (nom.length < 2 || nom.length > 160) return { ok: false, error: "nom_invalide" };
  if (!input.classe_id) return { ok: false, error: "programme_requis" };
  return { ok: true };
}

/** Validation d'une décision (admission ou refus). */
export function validateDecision(input: {
  admission_id?: string;
  statut?: string;
}): { ok: true; statut: StatutAdmission } | { ok: false; error: string } {
  if (!input.admission_id) return { ok: false, error: "candidature_requise" };
  if (!STATUTS_DECISION.includes(input.statut as StatutAdmission)) {
    return { ok: false, error: "statut_invalide" };
  }
  return { ok: true, statut: input.statut as StatutAdmission };
}

/**
 * Code QR déterministe d'un nouvel élève issu d'une candidature.
 * 12 caractères hexadécimaux (48 bits) : lisible sur une carte et sans collision
 * réaliste pour un établissement.
 */
export function codeQrDepuisId(id: string): string {
  const hex = id.replace(/[^0-9a-f]/gi, "").slice(0, 12).toUpperCase();
  return `VC-${hex.padEnd(12, "0")}`;
}

/**
 * Agrège les candidatures en lignes enrichies (libellé du programme), résumé par
 * programme et totaux.
 *
 * `lignes` applique les deux filtres (programme + statut). Les résumés et totaux
 * n'appliquent que le filtre programme : un filtre « admis » ne doit pas faire
 * croire que 100 % des candidatures sont admises.
 */
export function buildAdmissions(
  raw: {
    programmes: ProgrammeRow[];
    admissions: AdmissionRow[];
  },
  filters: { programme?: string; statut?: StatutAdmission } = {}
): AdmissionsResult {
  const labels = new Map(raw.programmes.map((p) => [p.id, programmeLabel(p)]));

  const dansProgramme = raw.admissions.filter(
    (a) => !filters.programme || a.classe_id === filters.programme
  );

  const lignes: AdmissionLigne[] = dansProgramme
    .filter((a) => !filters.statut || a.statut === filters.statut)
    .map((a) => ({
      ...a,
      programme: labels.get(a.classe_id) ?? "",
    }))
    .sort(
      (a, b) =>
        a.programme.localeCompare(b.programme, "fr") ||
        a.nom.localeCompare(b.nom, "fr") ||
        a.date_candidature.localeCompare(b.date_candidature)
    );

  const parProgrammeMap = new Map<string, AdmissionProgrammeResume>();
  for (const a of dansProgramme) {
    const agg =
      parProgrammeMap.get(a.classe_id) ??
      {
        programme_id: a.classe_id,
        programme: labels.get(a.classe_id) ?? "",
        candidatures: 0,
        en_attente: 0,
        admis: 0,
        rejetes: 0,
        inscrits: 0,
        taux: 0,
      };
    agg.candidatures += 1;
    if (a.statut === "candidat") agg.en_attente += 1;
    if (a.statut === "admis") agg.admis += 1;
    if (a.statut === "rejete") agg.rejetes += 1;
    if (a.statut === "inscrit") agg.inscrits += 1;
    parProgrammeMap.set(a.classe_id, agg);
  }

  const parProgramme = [...parProgrammeMap.values()].sort((a, b) =>
    a.programme.localeCompare(b.programme, "fr")
  );
  for (const p of parProgramme) {
    p.taux = p.candidatures > 0 ? (p.admis + p.inscrits) / p.candidatures : 0;
  }

  const totaux = dansProgramme.reduce(
    (acc, a) => {
      acc.candidatures += 1;
      if (a.statut === "candidat") acc.en_attente += 1;
      if (a.statut === "admis") acc.admis += 1;
      if (a.statut === "rejete") acc.rejetes += 1;
      if (a.statut === "inscrit") acc.inscrits += 1;
      return acc;
    },
    { candidatures: 0, en_attente: 0, admis: 0, rejetes: 0, inscrits: 0, taux: 0 }
  );
  totaux.taux = totaux.candidatures > 0 ? (totaux.admis + totaux.inscrits) / totaux.candidatures : 0;

  return { lignes, par_programme: parProgramme, totaux };
}

/** Export CSV des candidatures (une ligne par candidature). BOM UTF-8 + CRLF. */
export function buildAdmissionsCsv(lignes: AdmissionLigne[]): string {
  const lines: string[] = [
    ["candidat", "programme", "statut", "date_candidature", "date_decision"].map(csvEscape).join(","),
  ];
  for (const l of lignes) {
    lines.push(
      [
        l.nom,
        l.programme,
        STATUT_ADMISSION_LABEL[l.statut],
        l.date_candidature,
        l.date_decision ?? "",
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}
