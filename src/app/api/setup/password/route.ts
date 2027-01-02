import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { setSessionCookies, supabaseAnonKey, supabaseUrl } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { configuredRevocationList, verifyLicenceOnline } from "@/lib/revocation-distribution";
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
 * avec la liste de révocation fraîche. Le mot de passe n'est posé que sur
 * le compte directeur/administrateur de CETTE école, et seulement à la
 * première activation (jamais connecté, ou mot de passe temporaire en
 * attente de changement). Un compte déjà activé n'est jamais réinitialisé
 * par cette route : connexion normale ou secours admin.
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
    const schoolKey = license.license.claims.schoolId;
    const { data: schools, error: schoolError } = await admin
      .from("schools")
      .select("id,name,slug,status")
      .or(`slug.eq.${schoolKey},id.eq.${/^[0-9a-f-]{36}$/i.test(schoolKey) ? schoolKey : "00000000-0000-0000-0000-000000000000"}`)
      .limit(2);
    if (schoolError || !schools || schools.length !== 1) {
      return NextResponse.json({ error: "etablissement_introuvable" }, { status: 404 });
    }
    const school = schools[0];
    if (school.status === "suspended" || school.status === "archived") {
      return NextResponse.json({ error: "etablissement_suspendu" }, { status: 409 });
    }

    const { data: memberships, error: membershipError } = await admin
      .from("school_memberships")
      .select("user_id,role,status")
      .eq("school_id", school.id)
      .in("role", ["director", "admin"])
      .eq("status", "active");
    if (membershipError || !memberships?.length) {
      return NextResponse.json({ error: "compte_introuvable" }, { status: 404 });
    }

    let target: { id: string; email?: string; last_sign_in_at?: string | null; app_metadata?: Record<string, unknown> } | null = null;
    for (const membership of memberships) {
      const { data, error } = await admin.auth.admin.getUserById(membership.user_id);
      if (!error && data.user && (data.user.email ?? "").toLowerCase() === email) {
        target = data.user;
        break;
      }
    }
    if (!target) {
      return NextResponse.json({ error: "compte_introuvable" }, { status: 404 });
    }

    const mustChange = target.app_metadata?.must_change_password === true;
    const neverSignedIn = !target.last_sign_in_at;
    if (!mustChange && !neverSignedIn) {
      return NextResponse.json({ error: "compte_deja_active" }, { status: 409 });
    }

    const { error: updateError } = await admin.auth.admin.updateUserById(target.id, {
      password: body.password,
      email_confirm: true,
      app_metadata: {
        ...(target.app_metadata ?? {}),
        must_change_password: false,
        password_chosen_at: new Date().toISOString(),
      },
    });
    if (updateError) {
      return NextResponse.json({ error: "mot_de_passe_refuse" }, { status: 400 });
    }

    await admin.from("audit_logs").insert({
      school_id: school.id,
      actor_id: target.id,
      actor_role: "director",
      action: "UPDATE",
      entity_table: "auth.users",
      entity_id: target.id,
      new_data: { setup_password_chosen: true },
    });

    const verifier = createClient(supabaseUrl(), supabaseAnonKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: signedIn, error: signInError } = await verifier.auth.signInWithPassword({
      email,
      password: body.password,
    });
    const response = NextResponse.json({
      ok: true,
      email,
      school: { id: school.id, name: school.name, slug: school.slug },
      session_opened: !signInError && Boolean(signedIn.session),
    });
    if (!signInError && signedIn.session) setSessionCookies(response, signedIn.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_indisponible" }, { status: 503 });
  }
}
