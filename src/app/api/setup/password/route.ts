import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { setSessionCookies, supabaseAnonKey, supabaseUrl } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { configuredRevocationList, verifyLicenceOnline } from "@/lib/revocation-distribution";
import { findAuthUserByEmail } from "@/lib/auth-user-lookup";
import {
  provisionSetupSchoolAndDirector,
  type SetupAuthUser,
  type SetupProvisioningRepository,
  type SetupSchool,
} from "@/lib/setup-provisioning";
import {
  UNIVIA_LICENSE_PUBLIC_KEYS_B64URL,
  validatePasswordChoice,
  verifyLicenseToken,
} from "@/lib/desktop-onboarding";

/**
 * POST /api/setup/password — juste après l'activation de la licence,
 * le directeur choisit son mot de passe (décision Patrick 2027-01-02).
 *
 * Preuve exigée : la licence signée de l'école, revérifiée côté serveur
 * avec la liste de révocation fraîche et le registre Carbone en ligne.
 * Si l'école ou le compte directeur manquent encore dans UNIVIA, cette
 * licence valide les crée au lieu de renvoyer l'utilisateur ailleurs.
 * Un compte déjà activé n'est jamais réinitialisé par cette route :
 * connexion normale ou secours admin.
 * Le mot de passe n'est ni stocké ni journalisé ici ; il est transmis à
 * Supabase Auth, puis la session est ouverte.
 */
export async function POST(request: NextRequest) {
  const rateLimit = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "setup:password" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as {
    license_token?: unknown; email?: unknown; password?: unknown; confirm_password?: unknown;
  };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (typeof body.license_token !== "string" || !body.license_token ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof body.password !== "string" || typeof body.confirm_password !== "string") {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }
  const passwordError = validatePasswordChoice(body.password, body.confirm_password);
  if (passwordError) {
    return NextResponse.json({ error: "mot_de_passe_invalide", detail: passwordError }, { status: 400 });
  }

  const revocation = await configuredRevocationList();
  if (!revocation.ok) {
    return NextResponse.json({ error: "revocation_list_unavailable" }, { status: 503 });
  }
  let license = await verifyLicenseToken(body.license_token.trim(), UNIVIA_LICENSE_PUBLIC_KEYS_B64URL[0], {
    revokedLicenseIds: revocation.list.revokedLicenseIds,
  });
  for (const key of UNIVIA_LICENSE_PUBLIC_KEYS_B64URL.slice(1)) {
    if (license.ok) break;
    license = await verifyLicenseToken(body.license_token.trim(), key, {
      revokedLicenseIds: revocation.list.revokedLicenseIds,
    });
  }
  if (!license.ok || license.license.status === "revoked") {
    return NextResponse.json({ error: "licence_invalide" }, { status: 403 });
  }
  // Double vérification en ligne : révoquée/inconnue du registre Carbone
  // = refus, même absente de la liste signée (bug 2027-01-02).
  const online = await verifyLicenceOnline(body.license_token.trim());
  if (!online.ok) {
    return NextResponse.json(
      { error: online.error === "unreachable" ? "revocation_list_unavailable"
          : online.error === "revoked" ? "licence_revoquee"
          : online.error === "unknown" ? "licence_inconnue" : "licence_invalide" },
      { status: online.error === "unreachable" ? 503 : 403 });
  }

  try {
    const admin = createSupabaseAdmin();
    type Session = { access_token: string; refresh_token: string };
    const verifier = createClient(supabaseUrl(), supabaseAnonKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const repo: SetupProvisioningRepository<Session> = {
      async findSchoolCandidates({ slug, id }) {
        const queries = [
          admin.from("schools").select("id,name,slug,status,is_demo").eq("slug", slug).limit(2),
        ];
        if (id) {
          queries.push(
            admin.from("schools").select("id,name,slug,status,is_demo").eq("id", id).limit(2),
          );
        }
        const results = await Promise.all(queries);
        const schools: SetupSchool[] = [];
        for (const result of results) {
          if (result.error) throw new Error("lecture_etablissement_impossible");
          schools.push(...((result.data ?? []) as SetupSchool[]));
        }
        return schools;
      },
      async createSchool(school) {
        const { data, error } = await admin.from("schools").insert(school)
          .select("id,name,slug,status,is_demo").single();
        if (error || !data) throw new Error("creation_etablissement_impossible");
        return data as SetupSchool;
      },
      async listLeadershipMemberships(schoolId) {
        const { data, error } = await admin.from("school_memberships")
          .select("user_id,school_id,role,status")
          .eq("school_id", schoolId)
          .in("role", ["director", "admin"]);
        if (error) throw new Error("lecture_comptes_impossible");
        return data ?? [];
      },
      async findMembershipByUser(userId) {
        const { data, error } = await admin.from("school_memberships")
          .select("user_id,school_id,role,status")
          .eq("user_id", userId)
          .maybeSingle();
        if (error) throw new Error("lecture_compte_impossible");
        return data;
      },
      async getUserById(userId) {
        const { data, error } = await admin.auth.admin.getUserById(userId);
        return error || !data.user ? null : (data.user as SetupAuthUser);
      },
      async findUserByEmail(emailToFind) {
        const found = await findAuthUserByEmail(emailToFind, async (page, perPage) => {
          const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
          if (error) throw new Error("lecture_comptes_impossible");
          return { users: data.users ?? [], nextPage: data.nextPage ?? null };
        });
        return found ? this.getUserById(found.id) : null;
      },
      async createUser({ email: userEmail, password: userPassword, school, now }) {
        const { data, error } = await admin.auth.admin.createUser({
          email: userEmail,
          password: userPassword,
          email_confirm: true,
          app_metadata: {
            must_change_password: false,
            password_chosen_at: now,
            setup_school_id: school.id,
          },
          user_metadata: { school_slug: school.slug },
        });
        if (error || !data.user) throw new Error("creation_compte_impossible");
        return data.user as SetupAuthUser;
      },
      async setUserPassword(user, userPassword, now) {
        const { error } = await admin.auth.admin.updateUserById(user.id, {
          password: userPassword,
          email_confirm: true,
          app_metadata: {
            ...(user.app_metadata ?? {}),
            must_change_password: false,
            password_chosen_at: now,
          },
        });
        if (error) throw new Error("mot_de_passe_refuse");
      },
      async createMembership(membership) {
        const { error } = await admin.from("school_memberships").insert(membership);
        if (error) throw new Error("affectation_compte_impossible");
      },
      async verifyPassword(userEmail, userPassword) {
        const { data, error } = await verifier.auth.signInWithPassword({
          email: userEmail,
          password: userPassword,
        });
        return error || !data.session ? null : data.session;
      },
      async activateLicenceSubscription(activation) {
        const { data: plan, error: planError } = await admin.from("plans")
          .select("id,max_users_per_school,max_students_per_school,max_storage_gb")
          .eq("code", activation.planCode).maybeSingle();
        if (planError || !plan) throw new Error("plan_licence_introuvable");
        const { error: subError } = await admin.from("school_subscriptions").upsert({
          school_id: activation.schoolId,
          plan_id: plan.id,
          billing_cycle: "yearly",
          status: activation.status,
          current_period_start: activation.periodStart,
          current_period_end: activation.periodEnd,
          grace_period_days: activation.graceDays,
          billing_email: activation.billingEmail,
          cancelled_at: null,
        }, { onConflict: "school_id" });
        if (subError) throw new Error("activation_licence_impossible");
        // Le trigger recalcule depuis le plan ; on réaffirme ensuite les
        // modules exacts du payload signé (source de vérité = la licence).
        const modules = activation.status === "expired" ? [] : activation.modules;
        const { error: entError } = await admin.from("school_entitlements").upsert({
          school_id: activation.schoolId,
          plan_id: plan.id,
          subscription_status: activation.status,
          active_modules: modules,
          max_users: plan.max_users_per_school,
          max_students: plan.max_students_per_school,
          max_storage_gb: plan.max_storage_gb,
          can_use_module_academic: modules.includes("academic"),
          can_use_module_finance: modules.includes("finance"),
          can_use_module_admin: modules.includes("admin") || activation.status !== "expired",
          can_use_module_communication: modules.includes("communication"),
          computed_at: new Date().toISOString(),
          computed_by: "setup:licence",
        }, { onConflict: "school_id" });
        if (entError) throw new Error("activation_licence_impossible");
      },
      async audit(event) {
        const { error } = await admin.from("audit_logs").insert(event);
        if (error) throw new Error("audit_impossible");
      },
    };

    const provisioned = await provisionSetupSchoolAndDirector(repo, {
      claims: license.license.claims,
      email,
      password: body.password,
      newSchoolId: randomUUID,
    });
    if (!provisioned.ok) {
      return NextResponse.json({ error: provisioned.error }, { status: provisioned.status });
    }
    const response = NextResponse.json({
      ok: true,
      email,
      school: {
        id: provisioned.school.id,
        name: provisioned.school.name,
        slug: provisioned.school.slug,
      },
      created_school: provisioned.createdSchool,
      created_account: provisioned.createdAccount,
      already_ready: provisioned.alreadyReady,
      subscription: {
        package: provisioned.subscription.packageName,
        plan_code: provisioned.subscription.planCode,
        modules: provisioned.subscription.modules,
        status: provisioned.subscription.status,
        current_period_start: provisioned.subscription.periodStart,
        current_period_end: provisioned.subscription.periodEnd,
        grace_days: provisioned.subscription.graceDays,
      },
      session_opened: Boolean(provisioned.session),
    });
    if (provisioned.session) setSessionCookies(response, provisioned.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_indisponible" }, { status: 503 });
  }
}
