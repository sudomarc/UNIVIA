import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  REFRESH_COOKIE,
  requestAccessToken,
  createServerSupabase,
  setSessionCookies,
  supabaseAnonKey,
  supabaseUrl,
} from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { isSchoolRole } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { classifyAuthError, leakedPasswordUserMessage } from "@/lib/auth-error";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { MUST_CHANGE_PASSWORD_KEY } from "@/lib/platform-school-accounts";

/**
 * POST /api/auth/password — « Mon compte » : changer son mot de passe.
 *
 * Ouvert à tout membre staff actif d'une école (director, admin,
 * accountant, registrar, teacher, admissions, attendance_agent), pas
 * seulement director/admin. Les comptes élèves et parents n'ont pas de
 * school_membership : ils sont refusés (lecture seule). Le mot de passe
 * actuel est revérifié et le nouveau passe le contrôle anti-fuite
 * Supabase, comme avant.
 */
export async function POST(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!accessToken) return NextResponse.json({ error: "session_requise" }, { status: 401 });
  const account = await resolveSignedInAccount(accessToken, refreshToken);
  if (!account) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  if (!isSchoolRole(account.role) || !account.school) {
    return NextResponse.json({ error: "compte_personnel_requis" }, { status: 403 });
  }
  const auth = { user: account.user, session: account.session };

  const rateLimit = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "auth:password-change" });
  if (!rateLimit.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as { current_password?: unknown; new_password?: unknown; confirm_password?: unknown };
  if (typeof body.current_password !== "string" || !body.current_password ||
      typeof body.new_password !== "string" || body.new_password.length < 12 || body.new_password.length > 128 ||
      body.new_password !== body.confirm_password || body.new_password === body.current_password) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }
  if (!auth.user.email) return NextResponse.json({ error: "email_compte_indisponible" }, { status: 400 });

  const verifier = createClient(supabaseUrl(), supabaseAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: verified, error: verifyError } = await verifier.auth.signInWithPassword({
    email: auth.user.email,
    password: body.current_password,
  });
  if (verifyError || verified.user?.id !== auth.user.id) {
    return NextResponse.json({ error: "mot_de_passe_actuel_incorrect" }, { status: 401 });
  }

  const effectiveAccessToken = auth.session?.access_token ?? accessToken;
  const effectiveRefreshToken = auth.session?.refresh_token ?? refreshToken;
  if (!effectiveAccessToken || !effectiveRefreshToken) {
    return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  }

  const supabase = createServerSupabase();
  const { error: sessionError } = await supabase.auth.setSession({
    access_token: effectiveAccessToken,
    refresh_token: effectiveRefreshToken,
  });
  if (sessionError) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const { error: updateError } = await supabase.auth.updateUser({ password: body.new_password });
  if (updateError) {
    if (classifyAuthError(updateError)?.leakedPassword) {
      return NextResponse.json({ error: "mot_de_passe_compromis", message: leakedPasswordUserMessage() }, { status: 400 });
    }
    return NextResponse.json({ error: "modification_mot_de_passe_impossible" }, { status: 400 });
  }

  // Lever le drapeau de changement obligatoire (app_metadata, service_role).
  try {
    const admin = createSupabaseAdmin();
    const { data: fresh } = await admin.auth.admin.getUserById(auth.user.id);
    const appMetadata = { ...(fresh?.user?.app_metadata ?? {}) };
    delete appMetadata[MUST_CHANGE_PASSWORD_KEY];
    await admin.auth.admin.updateUserById(auth.user.id, { app_metadata: appMetadata });
  } catch {
    return NextResponse.json({ error: "modification_mot_de_passe_impossible" }, { status: 500 });
  }

  const response = NextResponse.json({ ok: true, message: "mot_de_passe_modifie" });
  if (auth.session) setSessionCookies(response, auth.session);
  return response;
}
