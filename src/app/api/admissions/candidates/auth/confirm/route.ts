import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { markCandidateResponsePrivate, setCandidateSessionCookies } from "@/lib/candidate-auth";

/**
 * POST /api/admissions/candidates/auth/confirm
 * Verify a Supabase signup/email token hash, synchronise the candidate profile
 * and open an HTTP-only candidate session. Tokens are never returned in JSON.
 */
export async function POST(request: NextRequest) {
  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "public:candidates:confirm" });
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
  const type = body.type === "email" ? "email" : "signup";
  if (tokenHash.length < 20 || tokenHash.length > 512) {
    return NextResponse.json({ error: "token_confirmation_invalide" }, { status: 400 });
  }

  const supabase = createServerSupabase();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error || !data.session || !data.user) {
    return NextResponse.json({ error: "token_confirmation_invalide_ou_expire" }, { status: 401 });
  }

  const admin = createSupabaseAdmin();
  const { data: candidate, error: candidateError } = await admin.from("candidates")
    .select("id,is_active,email_confirmed_at")
    .eq("id", data.user.id)
    .maybeSingle();
  if (candidateError || !candidate || !candidate.is_active) {
    await admin.auth.admin.signOut(data.session.access_token, "local");
    return NextResponse.json({ error: "compte_candidat_introuvable" }, { status: 403 });
  }

  if (!candidate.email_confirmed_at) {
    const { error: syncError } = await admin.from("candidates")
      .update({ email_confirmed_at: data.user.email_confirmed_at ?? new Date().toISOString() })
      .eq("id", data.user.id);
    if (syncError) {
      await admin.auth.admin.signOut(data.session.access_token, "local");
      return NextResponse.json({ error: "confirmation_non_enregistree" }, { status: 500 });
    }
  }

  const response = NextResponse.json({
    ok: true,
    candidate: { id: candidate.id },
  });
  setCandidateSessionCookies(response, {
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
  return markCandidateResponsePrivate(response);
}
