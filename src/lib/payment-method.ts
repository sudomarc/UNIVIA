/**
 * Moyens de paiement et échéanciers étudiants (#313).
 *
 * Logique pure. Chaque établissement active ses propres moyens (espèces,
 * Mobile Money, virement, carte, chèque, autre) sans prestataire codé en
 * dur : une confirmation technique prestataire n'est qu'une preuve à
 * examiner, la validation comptable (#302) reste manuelle. Aucun
 * prestataire marchand n'est intégré sans vérification officielle.
 */

export const PAYMENT_METHOD_TYPES = [
  "cash",
  "bank_transfer",
  "mobile_money",
  "card",
  "check",
  "other",
] as const;

export type PaymentMethodType = (typeof PAYMENT_METHOD_TYPES)[number];

/** État de preuve, distinct de la validation comptable (#302). */
export type PaymentProofStatus = "declared" | "provider_confirmed" | "none";

export function parsePaymentMethodInput(input: {
  name?: unknown;
  type?: unknown;
  is_active?: unknown;
}): { ok: true; name: string; type: PaymentMethodType; isActive: boolean }
  | { ok: false; error: string } {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 2 || name.length > 120) {
    return { ok: false, error: "nom_moyen_paiement_invalide" };
  }
  if (
    typeof input.type !== "string" ||
    !(PAYMENT_METHOD_TYPES as readonly string[]).includes(input.type)
  ) {
    return { ok: false, error: "type_moyen_paiement_invalide" };
  }
  if (input.is_active !== undefined && typeof input.is_active !== "boolean") {
    return { ok: false, error: "activation_moyen_paiement_invalide" };
  }
  return {
    ok: true,
    name,
    type: input.type as PaymentMethodType,
    isActive: input.is_active ?? true,
  };
}

/** Référence prestataire : texte court non sensible, jamais de secret. */
export function parseProviderReference(
  value: unknown
): { ok: true; reference: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === "") {
    return { ok: true, reference: null };
  }
  if (typeof value !== "string") return { ok: false, error: "reference_invalide" };
  const reference = value.trim();
  if (reference.length < 3 || reference.length > 120) {
    return { ok: false, error: "reference_invalide" };
  }
  return { ok: true, reference };
}

export type InstallmentPlanEntry = {
  installment_number: number;
  total_installments: number;
  amount_gnf: number;
  due_date: string; // ISO YYYY-MM-DD
};

/**
 * Découpe un montant en versements échelonnés exacts : le reliquat de la
 * division entière va sur les premiers versements, la somme égale toujours
 * le total. Paiement intégral = plan à 1 versement ; partiel libre = pas
 * de plan (paiements pending/validés successifs, #302).
 */
export function buildInstallmentPlan(input: {
  totalGnf: number;
  count: number;
  firstDueDate: string;
  intervalDays: number;
}): { ok: true; entries: InstallmentPlanEntry[] } | { ok: false; error: string } {
  const { totalGnf, count, firstDueDate, intervalDays } = input;
  if (!Number.isSafeInteger(totalGnf) || totalGnf <= 0) {
    return { ok: false, error: "montant_echeancier_invalide" };
  }
  if (!Number.isSafeInteger(count) || count < 1 || count > 24) {
    return { ok: false, error: "nombre_versements_invalide" };
  }
  if (!Number.isSafeInteger(intervalDays) || intervalDays < 1 || intervalDays > 366) {
    return { ok: false, error: "intervalle_echeancier_invalide" };
  }
  const first = new Date(`${firstDueDate}T00:00:00.000Z`);
  if (Number.isNaN(first.getTime()) || firstDueDate.length !== 10) {
    return { ok: false, error: "date_echeancier_invalide" };
  }

  const base = Math.floor(totalGnf / count);
  const remainder = totalGnf - base * count;
  const entries: InstallmentPlanEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    const due = new Date(first.getTime() + index * intervalDays * 86_400_000);
    entries.push({
      installment_number: index + 1,
      total_installments: count,
      amount_gnf: base + (index < remainder ? 1 : 0),
      due_date: due.toISOString().slice(0, 10),
    });
  }
  return { ok: true, entries };
}

/** Solde exact après application partielle sur un échéancier. */
export function installmentPlanBalance(
  entries: readonly { amount_gnf: number }[],
  collectedGnf: number
): { total_gnf: number; remaining_gnf: number; settled: boolean } {
  const total = entries.reduce((sum, entry) => sum + entry.amount_gnf, 0);
  const remaining = total - Math.max(0, collectedGnf);
  return { total_gnf: total, remaining_gnf: remaining, settled: remaining <= 0 };
}

/** Configuration des moyens : Direction/admin. Comptabilité lit seulement. */
export function canManagePaymentMethods(role: string): boolean {
  return role === "director" || role === "admin";
}

export function canReadPaymentMethods(role: string): boolean {
  return canManagePaymentMethods(role) || role === "accountant";
}

/**
 * Bascule activation/désactivation (#313). Désactiver ne supprime rien :
 * l'historique des paiements garde moyen/référence/preuve, et le trigger
 * base refuse tout nouveau paiement sur un moyen désactivé.
 */
export function parsePaymentMethodActivation(input: {
  is_active?: unknown;
}): { ok: true; isActive: boolean } | { ok: false; error: string } {
  if (typeof input.is_active !== "boolean") {
    return { ok: false, error: "activation_moyen_paiement_invalide" };
  }
  return { ok: true, isActive: input.is_active };
}

const PAYMENT_METHOD_ERROR_LABEL: Record<string, string> = {
  permission_moyens_paiement_requise:
    "Accès refusé : l'activation des moyens de paiement est réservée à la Direction et à l'administration.",
  moyen_paiement_introuvable: "Moyen de paiement introuvable dans cet établissement.",
  activation_moyen_paiement_invalide:
    "Indiquez explicitement si le moyen doit être activé ou désactivé.",
  fonctionnalite_non_deployee:
    "Fonctionnalité non déployée : les moyens de paiement ne sont pas encore disponibles sur cet environnement.",
};

export function paymentMethodErrorLabel(code: string): string {
  return (
    PAYMENT_METHOD_ERROR_LABEL[code] ??
    "Les moyens de paiement sont momentanément indisponibles."
  );
}

/**
 * Modification / annulation d'échéancier (#313) : comptabilité seule,
 * motif obligatoire, jamais de suppression. Modifier crée une nouvelle
 * révision du plan sur le reste dû exact (frais moins couverture
 * validée : paiements validés/historiques, avantage appliqué, crédit
 * appliqué) ; les anciens versements en attente passent `superseded`,
 * les versements payés restent intacts. Annuler passe les versements en
 * attente à `cancelled` : l'obligation retombe alors sur le frais
 * lui-même (#316), sans double compte ni sanction.
 */
export type InstallmentPlanChange =
  | {
      ok: true;
      action: "modify";
      reason: string;
      count: number;
      firstDueDate: string;
      intervalDays: number;
    }
  | { ok: true; action: "cancel"; reason: string }
  | { ok: false; error: string };

export function parseInstallmentPlanChange(input: {
  action?: unknown;
  reason?: unknown;
  count?: unknown;
  first_due_date?: unknown;
  interval_days?: unknown;
}): InstallmentPlanChange {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) {
    return { ok: false, error: "motif_changement_echeancier_requis" };
  }
  if (input.action === "cancel") return { ok: true, action: "cancel", reason };
  if (input.action !== "modify") {
    return { ok: false, error: "action_echeancier_invalide" };
  }
  if (
    typeof input.count !== "number" ||
    typeof input.first_due_date !== "string" ||
    typeof input.interval_days !== "number"
  ) {
    return { ok: false, error: "champs_invalides" };
  }
  // Valide bornes et date avec le même constructeur que la création.
  const probe = buildInstallmentPlan({
    totalGnf: Math.max(input.count, 1),
    count: input.count,
    firstDueDate: input.first_due_date,
    intervalDays: input.interval_days,
  });
  if (!probe.ok) return { ok: false, error: probe.error };
  return {
    ok: true,
    action: "modify",
    reason,
    count: input.count,
    firstDueDate: input.first_due_date,
    intervalDays: input.interval_days,
  };
}

/** Reste dû exact servant de base à la nouvelle révision du plan. */
export function installmentRemainingGnf(input: {
  feeAmountGnf: number;
  coverageGnf: number;
}): number {
  return Math.max(
    0,
    Math.floor(input.feeAmountGnf) - Math.max(0, Math.floor(input.coverageGnf))
  );
}

const INSTALLMENT_PLAN_ERROR_LABEL: Record<string, string> = {
  permission_finance_requise:
    "Accès refusé : les échéanciers sont réservés à la comptabilité.",
  motif_changement_echeancier_requis:
    "Un motif écrit est obligatoire, il reste dans l'historique de l'échéancier.",
  action_echeancier_invalide: "Action inconnue sur l'échéancier.",
  echeancier_introuvable:
    "Aucun échéancier actif pour cet étudiant et ce frais.",
  echeancier_solde:
    "Frais déjà soldé par la couverture validée : aucun nouvel échéancier à créer.",
  fonctionnalite_non_deployee:
    "Fonctionnalité non déployée : la modification des échéanciers n'est pas encore activée sur cet environnement.",
};

export function installmentPlanErrorLabel(code: string): string {
  return (
    INSTALLMENT_PLAN_ERROR_LABEL[code] ??
    "Les échéanciers sont momentanément indisponibles."
  );
}
