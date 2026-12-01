import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";

/**
 * POST /api/admissions/candidates/auth/login
 * Connexion candidat (retourne session cookies).
 */
export async function POST(request: NextRequest) {
  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "public:candidates:login" });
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
  const password = typeof body.password === "string" ? body.password : "";

  if (!isValidEmailAddress(email) || !password) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = createServerSupabase();

  // Sign in with email/password
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data.session || !data.user) {
    return NextResponse.json({ error: "identifiants_invalides" }, { status: 401 });
  }

  // Vérifier que l'utilisateur est un candidat (a un profil dans candidates)
  const { data: candidate, error: candidateError } = await supabase.from("candidates")
    .select("id,email,full_name,phone,is_active")
    .eq("id", data.user.id)
    .maybeSingle();

  if (candidateError || !candidate || !candidate.is_active) {
    await supabase.auth.signOut();
    return NextResponse.json({ error: "compte_inactif_ou_inexistant" }, { status: 403 });
  }

  const response = NextResponse.json({
    candidate: { id: candidate.id, email: candidate.email, full_name: candidate.full_name },
    session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
  });

  // Set cookies
  response.cookies.set("sb-candidate-access-token", data.session.access_token, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: 60 * 15, // 15 minutes
    path: "/",
  });
  response.cookies.set("sb-candidate-refresh-token", data.session.refresh_token, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30, // 30 jours
    path: "/",
  });

  return response;
}