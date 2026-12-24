/**
 * Essai libre UNIVIA (#592) : démarrage sans carte bancaire ni validation
 * manuelle, avec des données d'établissement fictives dans les tests.
 *
 * Le service est volontairement séparé du dépôt de données : la route
 * `POST /api/essai` fournit un adaptateur Supabase (service_role serveur
 * uniquement), et les tests utilisent un dépôt mémoire synthétique. Aucune
 * coordonnée bancaire n'est demandée, acceptée ni stockée.
 */

import { randomUUID } from "node:crypto";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESERVED_SLUGS = new Set([
  "login", "dashboard", "platform", "auth", "api", "scanner", "admin",
  "www", "accounting", "school-life", "team", "students", "classes",
  "teachers", "courses", "attendance", "privacy", "terms", "contact",
  "settings", "help", "about", "tarifs", "demo", "parent", "essai",
  "setup", "robots", "sitemap", "icon", "apple-icon", "manifest",
]);

/** Durée par défaut de l'essai : 30 jours, sans carte. */
export const FREE_TRIAL_DURATION_DAYS = 30;
export const FREE_TRIAL_GRACE_DAYS = 7;
export const FREE_TRIAL_PLAN_CODE = "starter" as const;
export const FREE_TRIAL_MODULES = ["core", "academic"] as const;

export type TrialSignupInput = {
  school_name: string;
  director_email: string;
};

export type TrialSchoolRecord = {
  id: string;
  name: string;
  slug: string;
  status: "active";
  is_demo: false;
};

export type TrialSubscriptionRecord = {
  school_id: string;
  plan_code: typeof FREE_TRIAL_PLAN_CODE;
  status: "trial";
  billing_cycle: "yearly";
  current_period_start: string;
  current_period_end: string;
  trial_end: string;
  grace_period_days: number;
};

export type TrialEntitlementsRecord = {
  school_id: string;
  plan_code: typeof FREE_TRIAL_PLAN_CODE;
  subscription_status: "trial";
  active_modules: readonly ("core" | "academic")[];
  max_users: number;
  max_students: number;
  max_storage_gb: number;
  can_use_module_academic: true;
  can_use_module_finance: false;
  can_use_module_admin: false;
  can_use_module_communication: false;
};

export type TrialRepository = {
  slugExists(slug: string): Promise<boolean> | boolean;
  createSchool(school: TrialSchoolRecord): Promise<void> | void;
  createTrialSubscription(subscription: TrialSubscriptionRecord): Promise<void> | void;
  createTrialEntitlements(entitlements: TrialEntitlementsRecord): Promise<void> | void;
  createDirectorAccess(input: {
    school_id: string;
    school_slug: string;
    email: string;
    trial_end: string;
  }): Promise<{ invitation_sent: true }> | { invitation_sent: true };
  rollback?(school_id: string): Promise<void> | void;
};

export type TrialStartResult = {
  school: TrialSchoolRecord;
  subscription: TrialSubscriptionRecord;
  entitlements: TrialEntitlementsRecord;
  invitation_sent: true;
  trial_end: string;
  card_required: false;
  manual_review_required: false;
};

export function slugifySchoolName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return base || "etablissement";
}

export function validateTrialSignup(
  input: Partial<Record<keyof TrialSignupInput, unknown>> & Record<string, unknown>
): { ok: true; value: TrialSignupInput } | { ok: false; error: string } {
  const schoolName =
    typeof input.school_name === "string" ? input.school_name.trim() : "";
  const directorEmail =
    typeof input.director_email === "string"
      ? input.director_email.trim().toLowerCase()
      : "";
  if (schoolName.length < 2 || schoolName.length > 160) {
    return { ok: false, error: "nom_etablissement_invalide" };
  }
  if (!EMAIL.test(directorEmail) || directorEmail.length > 254) {
    return { ok: false, error: "email_directeur_invalide" };
  }
  // Aucun champ de carte/paiement n'est requis ni conservé.
  return { ok: true, value: { school_name: schoolName, director_email: directorEmail } };
}

async function chooseAvailableSlug(
  repo: TrialRepository,
  name: string
): Promise<string> {
  const base = slugifySchoolName(name);
  const first = RESERVED_SLUGS.has(base) ? `${base}-ecole` : base;
  if (!RESERVED_SLUGS.has(first) && !(await repo.slugExists(first))) return first;
  for (let suffix = 2; suffix <= 100; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!RESERVED_SLUGS.has(candidate) && !(await repo.slugExists(candidate))) {
      return candidate;
    }
  }
  throw new Error("slug_indisponible");
}

export function buildTrialDates(now: Date): {
  current_period_start: string;
  current_period_end: string;
  trial_end: string;
} {
  const end = new Date(
    now.getTime() + FREE_TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000
  );
  return {
    current_period_start: now.toISOString(),
    current_period_end: end.toISOString(),
    trial_end: end.toISOString(),
  };
}

/**
 * Démarre un essai libre immédiatement : établissement, abonnement en
 * essai, entitlements et invitation directeur envoyée par e-mail (jamais
 * de lien d'accès renvoyé à l'appelant) sans carte ni étape
 * d'approbation manuelle. Le dépôt réel peut échouer (SMTP, base) : le
 * service tente un retour arrière si fourni.
 */
export async function startFreeTrial(
  repo: TrialRepository,
  rawInput: Record<string, unknown>,
  options: { now?: Date; schoolId?: string } = {}
): Promise<
  | { ok: true; result: TrialStartResult }
  | { ok: false; error: string; status: 400 | 409 | 500 }
> {
  const validated = validateTrialSignup(rawInput);
  if (!validated.ok) return { ok: false, error: validated.error, status: 400 };
  const now = options.now ?? new Date();
  if (!Number.isFinite(now.getTime())) {
    return { ok: false, error: "date_invalide", status: 400 };
  }
  const input = validated.value;
  const schoolId = options.schoolId ?? randomUUID();
  let slug: string;
  try {
    slug = await chooseAvailableSlug(repo, input.school_name);
  } catch (error) {
    const message = error instanceof Error ? error.message : "slug_indisponible";
    return { ok: false, error: message, status: 409 };
  }
  const dates = buildTrialDates(now);
  const school: TrialSchoolRecord = {
    id: schoolId,
    name: input.school_name,
    slug,
    status: "active",
    is_demo: false,
  };
  const subscription: TrialSubscriptionRecord = {
    school_id: schoolId,
    plan_code: FREE_TRIAL_PLAN_CODE,
    status: "trial",
    billing_cycle: "yearly",
    ...dates,
    grace_period_days: FREE_TRIAL_GRACE_DAYS,
  };
  const entitlements: TrialEntitlementsRecord = {
    school_id: schoolId,
    plan_code: FREE_TRIAL_PLAN_CODE,
    subscription_status: "trial",
    active_modules: [...FREE_TRIAL_MODULES],
    max_users: 3,
    max_students: 100,
    max_storage_gb: 1,
    can_use_module_academic: true,
    can_use_module_finance: false,
    can_use_module_admin: false,
    can_use_module_communication: false,
  };
  try {
    await repo.createSchool(school);
    await repo.createTrialSubscription(subscription);
    await repo.createTrialEntitlements(entitlements);
    const access = await repo.createDirectorAccess({
      school_id: schoolId,
      school_slug: slug,
      email: input.director_email,
      trial_end: dates.trial_end,
    });
    return {
      ok: true,
      result: {
        school,
        subscription,
        entitlements,
        invitation_sent: access.invitation_sent,
        trial_end: dates.trial_end,
        card_required: false,
        manual_review_required: false,
      },
    };
  } catch (error) {
    try {
      await repo.rollback?.(schoolId);
    } catch {
      // Le retour arrière est best-effort ; l'erreur initiale reste remontée.
    }
    // Erreur générique : ne jamais révéler si l'e-mail du directeur
    // existe déjà ou est rattaché à un autre établissement.
    void error;
    return { ok: false, error: "essai_impossible", status: 500 };
  }
}
