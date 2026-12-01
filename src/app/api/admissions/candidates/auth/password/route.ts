import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";

/**
 * POST /api/admissions/candidates/auth/password/forgot
 * Demande de réinitialisation de mot de passe.
 */
export async function POST(request: NextRequest) {
  const rl = applyRateLimit(request, { max: 3, windowMs: 60_000, keyPrefix: "public:candidates:password:forgot" });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "trop_de_requetes", retryAfter: Math.ceil((rl.resetAt - Date.now()) / 1000) },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } }
    );
  }

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

  if (!isValidEmailAddress(email)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = createServerSupabase();

  // Vérifier si le candidat existe
  const { data: candidate, error: candidateError } = await supabase.from("candidates")
    .select("id,email")
    .eq("email", email)
    .maybeSingle();

  if (candidateError || !candidate) {
    // Ne pas révéler si l'email existe ou non (réponse générique)
    return NextResponse.json({ ok: true, message: "Si l'email existe, un lien de réinitialisation a été envoyé" });
  }

  // Envoyer email de réinitialisation via Supabase Auth
  const redirectTo = process.env.AUTH_PASSWORD_RESET_REDIRECT_URL;
  if (!redirectTo || !redirectTo.startsWith("https://")) {
    return NextResponse.json({ error: "configuration_manquante" }, { status: 500 });
  }

  const { error } = await supabase.auth.admin.generateLink({
    type: "recovery",
    email,
    options: { redirectTo },
  });

  if (error) {
    return NextResponse.json({ error: "envoi_impossible" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, message: "Si l'email existe, un lien de réinitialisation a été envoyé" });
}

/**
 * PATCH /api/admissions/candidates/auth/password/reset
 * Réinitialisation du mot de passe avec le token reçu par email.
 */
export async function PATCH(request: NextRequest) {
  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const password = typeof body.password === "string" ? body.password : "";

  if (!password || password.length < 8 || password.length > 72) {
    return NextResponse.json({ error: "mot_de_passe_invalide" }, { status: 400 });
  }

  // Le token de récupération est dans l'URL (géré par Supabase Auth)
  // Ici on met juste à jour le mot de passe via l'admin API
  // Note: Dans la pratique, le token est géré côté client via Supabase Auth
  // Cet endpoint est pour l'admin qui voudrait forcer un reset

  return NextResponse.json({ error: "non_implémenté_utiliser_supabase_auth" }, { status: 501 });
}