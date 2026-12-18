/**
 * Stages, mémoires, recherche et alumni (#442).
 *
 * Module de phase avancée, dormant tant qu'un établissement ne l'a pas
 * priorisé. Jamais d'accréditation, décision de jury, partenariat ou
 * statistique d'insertion inventés. Le passage alumni ne supprime ni ne
 * réécrit le dossier étudiant. Communications alumni seulement avec
 * consentement explicite.
 */

export type CareerSettings = {
  enabled: boolean;
  validated_need_reference: string | null;
};

export function validateCareerActivation(
  settings: CareerSettings
): { ok: true } | { ok: false; error: string } {
  if (settings.enabled && !(settings.validated_need_reference ?? "").trim()) {
    return { ok: false, error: "besoin_carriere_non_valide" };
  }
  return { ok: true };
}

export type InternshipStatus =
  | "draft"
  | "agreement_signed"
  | "in_progress"
  | "completed"
  | "evaluated"
  | "cancelled";

const INTERNSHIP_TRANSITIONS: Record<
  InternshipStatus,
  readonly InternshipStatus[]
> = {
  draft: ["agreement_signed", "cancelled"],
  agreement_signed: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: ["evaluated"],
  evaluated: [],
  cancelled: [],
};

export function canTransitionInternship(
  from: InternshipStatus,
  to: InternshipStatus
): boolean {
  return INTERNSHIP_TRANSITIONS[from].includes(to);
}

/**
 * Convention signée seulement avec partenaire, tuteurs académique et
 * professionnel, et période valide. Aucun partenariat supposé.
 */
export function validateInternshipAgreement(input: {
  partnerReference: string | null;
  academicTutorUserId: string | null;
  professionalTutorName: string | null;
  startsOn: string | null;
  endsOn: string | null;
}): { ok: true } | { ok: false; error: string } {
  if (!(input.partnerReference ?? "").trim()) {
    return { ok: false, error: "partenaire_manquant" };
  }
  if (!input.academicTutorUserId) {
    return { ok: false, error: "tuteur_academique_manquant" };
  }
  if (!(input.professionalTutorName ?? "").trim()) {
    return { ok: false, error: "tuteur_professionnel_manquant" };
  }
  if (!input.startsOn || !input.endsOn || input.endsOn < input.startsOn) {
    return { ok: false, error: "periode_invalide" };
  }
  return { ok: true };
}

export type ThesisStatus =
  | "proposed"
  | "approved"
  | "in_progress"
  | "submitted"
  | "defended"
  | "archived"
  | "rejected";

const THESIS_TRANSITIONS: Record<ThesisStatus, readonly ThesisStatus[]> = {
  proposed: ["approved", "rejected"],
  approved: ["in_progress"],
  in_progress: ["submitted"],
  submitted: ["defended", "in_progress"],
  defended: ["archived"],
  archived: [],
  rejected: [],
};

export function canTransitionThesis(
  from: ThesisStatus,
  to: ThesisStatus
): boolean {
  return THESIS_TRANSITIONS[from].includes(to);
}

/**
 * Soutenance enregistrée seulement avec jury désigné et décision
 * référencée : aucune décision de jury inventée par le système.
 */
export function validateDefense(input: {
  juryReference: string | null;
  decisionReference: string | null;
  defendedOn: string | null;
}): { ok: true } | { ok: false; error: string } {
  if (!(input.juryReference ?? "").trim()) {
    return { ok: false, error: "jury_manquant" };
  }
  if (!(input.decisionReference ?? "").trim()) {
    return { ok: false, error: "decision_jury_manquante" };
  }
  if (!input.defendedOn) {
    return { ok: false, error: "date_soutenance_manquante" };
  }
  return { ok: true };
}

export type AlumniProfile = {
  student_id: string;
  graduation_reference: string | null;
  communications_consent: boolean;
  professional_email: string | null;
};

/**
 * Passage alumni seulement sur diplôme référencé. Le dossier étudiant
 * d'origine est conservé tel quel (aucune suppression ni réécriture) ;
 * le consentement aux communications est faux par défaut.
 */
export function validateAlumniTransition(
  profile: AlumniProfile
): { ok: true } | { ok: false; error: string } {
  if (!(profile.graduation_reference ?? "").trim()) {
    return { ok: false, error: "diplome_non_reference" };
  }
  return { ok: true };
}

/** Communication alumni : consentement explicite et coordonnée requise. */
export function canContactAlumni(profile: AlumniProfile): boolean {
  return (
    profile.communications_consent &&
    Boolean((profile.professional_email ?? "").trim())
  );
}

export type DataQuality = "confirmed" | "missing" | "declarative";

/**
 * Statistiques d'insertion : produites seulement si collecte légale et
 * méthodologie documentée ; sinon null. Les rapports distinguent
 * données confirmées, manquantes et déclaratives.
 */
export function insertionStatistics(input: {
  legalBasisReference: string | null;
  methodologyReference: string | null;
  records: readonly { quality: DataQuality; employed: boolean | null }[];
}): {
  confirmed: number;
  missing: number;
  declarative: number;
  employmentRateConfirmed: number | null;
} | null {
  if (
    !(input.legalBasisReference ?? "").trim() ||
    !(input.methodologyReference ?? "").trim()
  ) {
    return null;
  }
  const confirmed = input.records.filter((r) => r.quality === "confirmed");
  const employed = confirmed.filter((r) => r.employed === true).length;
  return {
    confirmed: confirmed.length,
    missing: input.records.filter((r) => r.quality === "missing").length,
    declarative: input.records.filter((r) => r.quality === "declarative")
      .length,
    employmentRateConfirmed:
      confirmed.length === 0 ? null : employed / confirmed.length,
  };
}
