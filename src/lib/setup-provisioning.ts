import type { LicenseClaims } from "./desktop-onboarding.ts";

export type SetupSchool = {
  id: string;
  name: string;
  slug: string;
  status: string;
  is_demo: boolean;
};

export type SetupAuthUser = {
  id: string;
  email?: string | null;
  last_sign_in_at?: string | null;
  app_metadata?: Record<string, unknown> | null;
};

export type SetupMembership = {
  user_id: string;
  school_id: string;
  role: string;
  status: string;
};

export type SetupAuditEvent = {
  school_id: string;
  actor_id: string | null;
  actor_role: "setup:licence";
  action: "INSERT" | "UPDATE";
  entity_table: string;
  entity_id: string;
  new_data: Record<string, unknown>;
};

export type LicenceSubscriptionActivation = {
  schoolId: string;
  licenseId: string;
  packageName: string;
  planCode: "starter" | "professional" | "enterprise";
  modules: string[];
  status: "active" | "past_due" | "expired";
  periodStart: string;
  periodEnd: string;
  graceDays: 30;
  billingEmail: string;
};

/** Formule du payload licence -> plan UNIVIA existant (jamais un 2e système). */
export function licenceSubscriptionActivation(
  claims: LicenseClaims,
  schoolId: string,
  billingEmail: string,
  now: Date,
): LicenceSubscriptionActivation {
  const modules = [...new Set((claims.modules ?? []).filter(Boolean))];
  const pack = (claims.package ?? "").trim().toLowerCase();
  const planCode =
    pack === "premium" || pack === "enterprise" || modules.includes("admissions")
      ? "enterprise"
      : pack === "essentiel" || pack === "starter" ||
          (modules.length > 0 && modules.every((m) => ["core", "academic"].includes(m)))
        ? "starter"
        : "professional";
  const packageName = claims.package?.trim() ||
    (planCode === "enterprise" ? "Premium" : planCode === "starter" ? "Essentiel" : "Pro");
  const expiresMs = Date.parse(claims.expiresAt);
  const status = now.getTime() <= expiresMs
    ? "active"
    : now.getTime() <= expiresMs + 30 * 86_400_000
      ? "past_due"
      : "expired";
  return {
    schoolId,
    licenseId: claims.licenseId,
    packageName,
    planCode,
    modules: modules.length ? modules : planCode === "enterprise"
      ? ["core", "academic", "academic_advanced", "finance", "admin", "communication", "admissions"]
      : planCode === "starter" ? ["core", "academic"]
      : ["core", "academic", "finance", "communication"],
    status,
    periodStart: claims.issuedAt,
    periodEnd: claims.expiresAt,
    graceDays: 30,
    billingEmail,
  };
}

export interface SetupProvisioningRepository<Session> {
  activateLicenceSubscription(activation: LicenceSubscriptionActivation): Promise<void>;
  findSchoolCandidates(input: { slug: string; id: string | null }): Promise<SetupSchool[]>;
  createSchool(school: SetupSchool): Promise<SetupSchool>;
  listLeadershipMemberships(schoolId: string): Promise<SetupMembership[]>;
  findMembershipByUser(userId: string): Promise<SetupMembership | null>;
  getUserById(userId: string): Promise<SetupAuthUser | null>;
  findUserByEmail(email: string): Promise<SetupAuthUser | null>;
  createUser(input: {
    email: string;
    password: string;
    school: SetupSchool;
    now: string;
  }): Promise<SetupAuthUser>;
  setUserPassword(user: SetupAuthUser, password: string, now: string): Promise<void>;
  createMembership(membership: SetupMembership): Promise<void>;
  verifyPassword(email: string, password: string): Promise<Session | null>;
  audit(event: SetupAuditEvent): Promise<void>;
}

export type SetupProvisioningResult<Session> =
  | {
      ok: true;
      school: SetupSchool;
      userId: string;
      createdSchool: boolean;
      createdAccount: boolean;
      alreadyReady: boolean;
      subscription: LicenceSubscriptionActivation;
      session: Session | null;
    }
  | { ok: false; error: string; status: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_SLUGS = new Set([
  "login", "dashboard", "platform", "auth", "api", "scanner", "admin", "www",
  "accounting", "school-life", "team", "students", "classes", "teachers", "courses",
  "attendance", "privacy", "terms", "contact", "settings", "help", "about", "setup",
]);

export function normalizeSetupSchoolSlug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "");
}

export function setupSchoolSlug(claims: LicenseClaims): string {
  if (claims.schoolSlug) return normalizeSetupSchoolSlug(claims.schoolSlug);
  if (!UUID.test(claims.schoolId)) return normalizeSetupSchoolSlug(claims.schoolId);
  return normalizeSetupSchoolSlug(claims.schoolName);
}

function failure<Session>(error: string, status: number): SetupProvisioningResult<Session> {
  return { ok: false, error, status };
}

function isPending(user: SetupAuthUser): boolean {
  return user.app_metadata?.must_change_password === true || !user.last_sign_in_at;
}

async function auditBestEffort<Session>(
  repo: SetupProvisioningRepository<Session>,
  event: SetupAuditEvent,
): Promise<void> {
  try {
    await repo.audit(event);
  } catch {
    // L'audit ne doit pas annuler une création déjà confirmée. La route
    // reste idempotente : une reprise retrouvera l'école et le compte.
  }
}

/**
 * La licence signée et vérifiée en ligne est la preuve d'autorisation.
 * Elle crée donc ce qui manque au premier setup, sans jamais réinitialiser
 * un compte déjà actif ni rattacher un compte d'une autre école.
 */
export async function provisionSetupSchoolAndDirector<Session>(
  repo: SetupProvisioningRepository<Session>,
  input: {
    claims: LicenseClaims;
    email: string;
    password: string;
    now?: Date;
    newSchoolId: () => string;
  },
): Promise<SetupProvisioningResult<Session>> {
  const slug = setupSchoolSlug(input.claims);
  if (!SLUG.test(slug) || slug.length > 63) return failure("slug_etablissement_invalide", 400);
  if (RESERVED_SLUGS.has(slug)) return failure("slug_etablissement_reserve", 400);

  const claimedId = UUID.test(input.claims.schoolId) ? input.claims.schoolId : null;
  const candidates = await repo.findSchoolCandidates({ slug, id: claimedId });
  const distinct = [...new Map(candidates.map((school) => [school.id, school])).values()];
  if (distinct.length > 1) return failure("etablissement_conflit", 409);

  let school = distinct[0] ?? null;
  let createdSchool = false;
  if (school && claimedId && school.id !== claimedId) {
    // Le slug appartient déjà à une autre école : ne jamais l'écraser.
    return failure("etablissement_conflit", 409);
  }
  if (!school) {
    const draft: SetupSchool = {
      id: claimedId ?? input.newSchoolId(),
      name: input.claims.schoolName.trim(),
      slug,
      status: "active",
      is_demo: input.claims.isDemo === true,
    };
    try {
      school = await repo.createSchool(draft);
      createdSchool = true;
    } catch {
      // Course entre deux reprises du setup : relire avant de conclure.
      const retry = await repo.findSchoolCandidates({ slug, id: claimedId });
      const retryDistinct = [...new Map(retry.map((item) => [item.id, item])).values()];
      if (retryDistinct.length !== 1 || (claimedId && retryDistinct[0].id !== claimedId)) {
        return failure("creation_etablissement_impossible", 500);
      }
      school = retryDistinct[0];
    }
    if (createdSchool) {
      await auditBestEffort(repo, {
        school_id: school.id,
        actor_id: null,
        actor_role: "setup:licence",
        action: "INSERT",
        entity_table: "schools",
        entity_id: school.id,
        new_data: {
          name: school.name,
          slug: school.slug,
          is_demo: school.is_demo,
          license_id: input.claims.licenseId,
          created_by_setup: true,
        },
      });
    }
  }
  if (school.status === "suspended" || school.status === "archived") {
    return failure("etablissement_suspendu", 409);
  }

  const now = (input.now ?? new Date()).toISOString();
  const leadership = await repo.listLeadershipMemberships(school.id);
  let target: SetupAuthUser | null = null;
  let targetMembership: SetupMembership | null = null;
  for (const membership of leadership) {
    const user = await repo.getUserById(membership.user_id);
    if (user && (user.email ?? "").toLowerCase() === input.email) {
      target = user;
      targetMembership = membership;
      break;
    }
  }

  let createdAccount = false;
  if (!target) {
    target = await repo.findUserByEmail(input.email);
    if (target) {
      const membership = await repo.findMembershipByUser(target.id);
      if (membership && membership.school_id !== school.id) {
        return failure("compte_autre_etablissement", 409);
      }
      if (membership && membership.school_id === school.id) {
        targetMembership = membership;
      }
    }
  }

  if (targetMembership && targetMembership.status !== "active") {
    return failure("compte_suspendu", 409);
  }
  if (targetMembership && !["director", "admin"].includes(targetMembership.role)) {
    return failure("compte_non_directeur", 409);
  }

  if (target && !isPending(target)) {
    // Reprise idempotente : même licence + mot de passe déjà choisi et
    // correct = déjà prêt. Sinon, la licence seule ne reset jamais.
    if (targetMembership) {
      const session = await repo.verifyPassword(input.email, input.password);
      if (session) {
        // Rattrapage : une école créée par un setup antérieur sans
        // abonnement récupère sa licence active ici, sans tout refaire.
        const subscription = licenceSubscriptionActivation(
          input.claims, school.id, input.email, input.now ?? new Date());
        try {
          await repo.activateLicenceSubscription(subscription);
        } catch {
          return failure("activation_licence_impossible", 500);
        }
        return {
          ok: true,
          school,
          userId: target.id,
          createdSchool,
          createdAccount: false,
          alreadyReady: true,
          subscription,
          session,
        };
      }
    }
    return failure("compte_deja_active", 409);
  }

  if (!target) {
    try {
      target = await repo.createUser({ email: input.email, password: input.password, school, now });
      createdAccount = true;
    } catch {
      // Course ou compte créé entre la recherche et l'insertion.
      target = await repo.findUserByEmail(input.email);
      if (!target) return failure("creation_compte_impossible", 500);
      const membership = await repo.findMembershipByUser(target.id);
      if (membership && membership.school_id !== school.id) {
        return failure("compte_autre_etablissement", 409);
      }
      if (membership) targetMembership = membership;
      if (!isPending(target)) return failure("compte_deja_active", 409);
    }
  }

  if (!createdAccount) {
    try {
      await repo.setUserPassword(target, input.password, now);
    } catch {
      return failure("mot_de_passe_refuse", 400);
    }
  }

  if (!targetMembership) {
    const membership: SetupMembership = {
      user_id: target.id,
      school_id: school.id,
      role: "director",
      status: "active",
    };
    try {
      await repo.createMembership(membership);
      targetMembership = membership;
    } catch {
      const existing = await repo.findMembershipByUser(target.id);
      if (!existing || existing.school_id !== school.id || existing.status !== "active" ||
          !["director", "admin"].includes(existing.role)) {
        return failure("affectation_compte_impossible", 500);
      }
      targetMembership = existing;
    }
  }

  await auditBestEffort(repo, {
    school_id: school.id,
    actor_id: target.id,
    actor_role: "setup:licence",
    action: createdAccount ? "INSERT" : "UPDATE",
    entity_table: "auth.users",
    entity_id: target.id,
    new_data: {
      setup_password_chosen: true,
      created_account: createdAccount,
      created_school: createdSchool,
      license_id: input.claims.licenseId,
    },
  });

  const subscription = licenceSubscriptionActivation(
    input.claims, school.id, input.email, input.now ?? new Date());
  try {
    await repo.activateLicenceSubscription(subscription);
  } catch {
    return failure("activation_licence_impossible", 500);
  }
  await auditBestEffort(repo, {
    school_id: school.id,
    actor_id: target.id,
    actor_role: "setup:licence",
    action: "UPDATE",
    entity_table: "school_subscriptions",
    entity_id: school.id,
    new_data: {
      license_id: subscription.licenseId,
      package: subscription.packageName,
      plan_code: subscription.planCode,
      modules: subscription.modules,
      status: subscription.status,
      current_period_end: subscription.periodEnd,
      grace_period_days: subscription.graceDays,
    },
  });
  const session = await repo.verifyPassword(input.email, input.password);
  return {
    ok: true,
    school,
    userId: target.id,
    createdSchool,
    createdAccount,
    alreadyReady: false,
    subscription,
    session,
  };
}
