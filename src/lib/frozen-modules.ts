/**
 * Modules dormants du pilote (#594, #419).
 *
 * Décision : aucun nouveau module ni extension de module dormant tant que
 * la boucle paiement → notification → action n'est pas prouvée en réel.
 * Les modules restent dans le code, désactivés par défaut, et n'apparaissent
 * jamais dans la navigation quotidienne. Le gel ne supprime rien : il est
 * réversible après décision écrite.
 */

export type FrozenModuleCode =
  | "library"
  | "inventory"
  | "career"
  | "hr_payroll"
  | "multi_campus"
  | "campus_services";

export type FrozenModule = {
  code: FrozenModuleCode;
  label: string;
  description: string;
  /** Préfixe d'API tenant conservé mais hors navigation quotidienne. */
  apiPrefix: string;
  /** Table de réglage tenant, absente = désactivé. */
  settingsTable: string | null;
  defaultEnabled: false;
  /** Condition d'activation technique existante, en plus du gel produit. */
  activationRule: "validated_need_reference" | "approved_rule_only";
};

export const FROZEN_MODULES: readonly FrozenModule[] = [
  {
    code: "library",
    label: "Bibliothèque",
    description: "Prêts, retours et règles de pénalité.",
    apiPrefix: "/api/schools/[slug]/library",
    settingsTable: "library_settings",
    defaultEnabled: false,
    activationRule: "validated_need_reference",
  },
  {
    code: "inventory",
    label: "Inventaire",
    description: "Immobilisations, réservations et ordres de travail.",
    apiPrefix: "/api/schools/[slug]/inventory",
    settingsTable: "inventory_settings",
    defaultEnabled: false,
    activationRule: "validated_need_reference",
  },
  {
    code: "career",
    label: "Stages, mémoires et alumni",
    description: "Partenariats, stages, mémoires et suivi alumni.",
    apiPrefix: "/api/schools/[slug]/career",
    settingsTable: "career_settings",
    defaultEnabled: false,
    activationRule: "validated_need_reference",
  },
  {
    code: "hr_payroll",
    label: "RH et paie du personnel",
    description: "Contrats, activités validées et règles de rémunération approuvées.",
    apiPrefix: "/api/schools/[slug]/hr-payroll",
    settingsTable: null,
    defaultEnabled: false,
    activationRule: "approved_rule_only",
  },
  {
    code: "multi_campus",
    label: "Multi-campus",
    description: "Campus multiples d'un même établissement.",
    apiPrefix: "/api/schools/[slug]/campuses",
    settingsTable: null,
    defaultEnabled: false,
    activationRule: "validated_need_reference",
  },
  {
    code: "campus_services",
    label: "Services de campus",
    description: "Résidences, transport et restauration.",
    apiPrefix: "/api/schools/[slug]/campus-services",
    settingsTable: null,
    defaultEnabled: false,
    activationRule: "validated_need_reference",
  },
] as const;

/** Segments d'URL qui ne doivent jamais figurer dans la navigation quotidienne. */
export const FROZEN_NAVIGATION_SEGMENTS: readonly string[] = [
  "library",
  "inventory",
  "career",
  "hr-payroll",
  "campuses",
  "campus-services",
  "official-documents",
  "scholarships",
  "student-credit",
] as const;

export const UNFREEZE_PROOF_CRITERIA =
  "Dégel uniquement après preuve réelle chez un établissement de la boucle paiement rapproché → notification reçue → décision en une action → parcours téléphone (#420 validé), consignée avec décision écrite de Patrick.";

export function isFrozenModuleNavigationHref(href: string): boolean {
  const segments = href.split("/").filter(Boolean);
  return segments.some((segment) => FROZEN_NAVIGATION_SEGMENTS.includes(segment));
}

export function frozenModuleByCode(code: FrozenModuleCode): FrozenModule {
  const found = FROZEN_MODULES.find((module) => module.code === code);
  if (!found) throw new Error(`module_gel_inconnu:${code}`);
  return found;
}

/**
 * Activation défensive : désactivé par défaut, et jamais actif sans
 * référence de besoin validée par l'établissement (ou règle approuvée).
 * Le gel produit reste prioritaire : ces modules ne sont pas exposés.
 */
export function isDormantModuleEnabled(settings: {
  enabled?: unknown;
  validated_need_reference?: unknown;
  decision_reference?: unknown;
}): boolean {
  if (settings.enabled !== true) return false;
  const reference =
    typeof settings.validated_need_reference === "string"
      ? settings.validated_need_reference.trim()
      : typeof settings.decision_reference === "string"
      ? settings.decision_reference.trim()
      : "";
  // Référence de décision vérifiable (≥ 4 caractères et au moins un
  // chiffre) : « oui », « non » ou un texte libre ne dégèlent jamais.
  return reference.length >= 4 && /\d/.test(reference) && /^[A-Za-z0-9._/-]+$/.test(reference);
}
