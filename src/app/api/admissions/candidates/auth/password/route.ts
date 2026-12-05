import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";
import { clearCandidateSessionCookies, markCandidateResponsePrivate } from "@/lib/candidate-auth";
import { classifyAuthError, leakedPasswordUserMessage } from "@/lib/auth-error";

export async function POST(request: NextRequest) {
  const rl = applyRateLimit(request, { max: 3, windowMs: 60_000, keyPrefix: "public:candidates:password:forgot" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const email = typeof (payload as Record<string, unknown>).email === "string"
    ? ((payload as Record<string, unknown>).email as string).trim().toLowerCase()
    : "";
  if (!isValidEmailAddress(email)) return NextResponse.json({ error: "champs_invalides" }, { status: 400 });

  const redirectTo = process.env.AUTH_PASSWORD_RESET_REDIRECT_URL;
  if (!redirectTo || !redirectTo.startsWith("https://")) {
    return NextResponse.json({ error: "configuration_manquante" }, { status: 500 });
  }

  const admin = createSupabaseAdmin();
  const { data: candidate, error: candidateError } = await admin.from("candidates")
    .select("id").eq("email", email).maybeSingle();
  if (candidateError) return NextResponse.json({ error: "demande_impossible" }, { status: 500 });

  // Keep the response identical whether or not the email belongs to a candidate.
  if (candidate) {
    const { error } = await createServerSupabase().auth.resetPasswordForEmail(email, { redirectTo });
    if (error) return NextResponse.json({ error: "envoi_impossible" }, { status: 500 });
  }

  return markCandidateResponsePrivate(NextResponse.json({ ok: true, message: "Si cette adresse correspond à un compte candidat, une instruction de récupération sera envoyée." }));
}

export async function PATCH(request: NextRequest) {
  const rl = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "public:candidates:password:reset" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const tokenHash = typeof body.token_hash === "string" ? body.token_hash.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (tokenHash.length < 20 || tokenHash.length > 512 || password.length < 8 || password.length > 72) {
    return NextResponse.json({ error: "mot_de_passe_ou_token_invalide" }, { status: 400 });
  }

  const supabase = createServerSupabase();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
  if (error || !data.session || !data.user) {
    return NextResponse.json({ error: "token_recuperation_invalide_ou_expire" }, { status: 401 });
  }

  const admin = createSupabaseAdmin();
  const { data: candidate, error: candidateError } = await admin.from("candidates")
    .select("id,is_active").eq("id", data.user.id).maybeSingle();
  if (candidateError || !candidate?.is_active) {
    await admin.auth.admin.signOut(data.session.access_token, "local");
    return NextResponse.json({ error: "token_recuperation_invalide_ou_expire" }, { status: 401 });
  }

  const userClient = createServerSupabase(data.session.access_token);
  const { error: updateError } = await userClient.auth.updateUser({ password });
  if (updateError) {
    if (classifyAuthError(updateError)?.leakedPassword) {
      return NextResponse.json({ error: "mot_de_passe_compromis", message: leakedPasswordUserMessage() }, { status: 400 });
    }
    return NextResponse.json({ error: "mise_a_jour_impossible" }, { status: 400 });
  }

  await createSupabaseAdmin().auth.admin.signOut(data.session.access_token, "local");
  const response = NextResponse.json({ ok: true });
  clearCandidateSessionCookies(response);
  return markCandidateResponsePrivate(response);
}
