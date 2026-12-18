/**
 * Progression académique, crédits, rattrapages, redoublement (#189).
 *
 * Aucune règle LMD supposée n'est codée : la proposition dérive
 * uniquement du résultat validé/publié et de la règle institutionnelle
 * active qui l'a produit. Sans règle validée ou sans résultat, aucune
 * proposition automatique n'affecte le dossier — seule une décision
 * manuelle motivée et auditée est possible. La proposition reste
 * révisable par la Scolarité/le jury ; tout écart est une décision
 * manuelle motivée.
 */

export type ProgressionOutcome =
  | "admitted"
  | "repeating"
  | "deferred"
  | "graduated"
  | "withdrawn";

export const PROGRESSION_OUTCOMES: readonly ProgressionOutcome[] = [
  "admitted",
  "repeating",
  "deferred",
  "graduated",
  "withdrawn",
];

export type ProgressionRule = {
  is_active: boolean;
  min_credits_to_progress: number | null;
  allow_repeat_year: boolean | null;
  max_repeat_count: number | null;
  allow_makeup_exams: boolean | null;
};

export type ProgressionProposal =
  | {
      state: "proposition";
      outcome: ProgressionOutcome;
      makeup_eligible: boolean;
      reasons: string[];
    }
  | { state: "decision_manuelle_requise"; reasons: string[] };

export function proposeProgression(input: {
  result: {
    status: string;
    decision: string | null;
    credits_earned: number | null;
  } | null;
  rule: ProgressionRule | null;
  repeatCount: number;
}): ProgressionProposal {
  if (!input.result) {
    return {
      state: "decision_manuelle_requise",
      reasons: ["aucun_resultat_source"],
    };
  }
  if (input.result.status !== "validated" && input.result.status !== "published") {
    return {
      state: "decision_manuelle_requise",
      reasons: ["resultat_non_valide"],
    };
  }
  if (!input.rule || !input.rule.is_active) {
    return {
      state: "decision_manuelle_requise",
      reasons: ["regle_non_validee"],
    };
  }

  const decision = input.result.decision;
  const credits = input.result.credits_earned ?? 0;
  const minCredits = input.rule.min_credits_to_progress;
  const makeupEligible = input.rule.allow_makeup_exams === true;

  if (decision === "admitted" || decision === "graduated") {
    if (minCredits !== null && credits < minCredits) {
      return {
        state: "decision_manuelle_requise",
        reasons: ["credits_insuffisants_pour_progresser"],
      };
    }
    return {
      state: "proposition",
      outcome: decision,
      makeup_eligible: false,
      reasons: ["resultat_valide", "credits_suffisants"],
    };
  }

  if (decision === "repeating" || decision === "deferred") {
    if (input.rule.allow_repeat_year !== true) {
      return {
        state: "decision_manuelle_requise",
        reasons: ["redoublement_non_autorise_par_la_regle"],
      };
    }
    if (
      input.rule.max_repeat_count !== null &&
      input.repeatCount >= input.rule.max_repeat_count
    ) {
      return {
        state: "decision_manuelle_requise",
        reasons: ["nombre_max_redoublements_atteint"],
      };
    }
    return {
      state: "proposition",
      outcome: decision,
      makeup_eligible: makeupEligible,
      reasons: ["resultat_valide", "redoublement_autorise"],
    };
  }

  return {
    state: "decision_manuelle_requise",
    reasons: ["decision_resultat_absente_ou_non_concluante"],
  };
}

export type ManualDecisionCheck =
  | { allowed: true; isManual: boolean }
  | { allowed: false; error: string };

/**
 * Une décision conforme à la proposition n'est pas manuelle ; tout
 * écart, ou toute décision sans proposition, exige un motif écrit.
 */
export function checkProgressionDecision(input: {
  outcome: ProgressionOutcome;
  proposal: ProgressionProposal;
  reason?: string | null;
}): ManualDecisionCheck {
  const followsProposal =
    input.proposal.state === "proposition" && input.proposal.outcome === input.outcome;
  if (followsProposal) return { allowed: true, isManual: false };
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 3 || reason.length > 1000) {
    return { allowed: false, error: "motif_decision_manuelle_requis" };
  }
  return { allowed: true, isManual: true };
}
