import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";
import { markCandidateResponsePrivate, setCandidateSessionCookies } from "@/lib/candidate-auth";

export async function POST(request: NextRequest) {
  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "public:candidates:login" });
  if (!rl.allowed) {
    const retryAfter = Math.ceil((rl.resetAt - Date.now()) / 1000);
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429, headers: { "Retry-After": String(retryAfter) } });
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
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) {
    const status = error?.code === "email_not_confirmed" ? 403 : 401;
    return NextResponse.json({ error: status === 403 ? "email_non_confirme" : "identifiants_invalides" }, { status });
  }
  if (!data.user.email_confirmed_at) {
    await createSupabaseAdmin().auth.admin.signOut(data.session.access_token, "local");
    return NextResponse.json({ error: "email_non_confirme" }, { status: 403 });
  }

  const userClient = createServerSupabase(data.session.access_token);
  const { data: candidate, error: candidateError } = await userClient.from("candidates")
    .select("id,email,full_name,phone,is_active,email_confirmed_at")
    .eq("id", data.user.id)
    .maybeSingle();

  if (candidateError || !candidate || !candidate.is_active) {
    await createSupabaseAdmin().auth.admin.signOut(data.session.access_token, "local");
    return NextResponse.json({ error: "compte_inactif_ou_inexistant" }, { status: 403 });
  }

  const response = NextResponse.json({
    candidate: { id: candidate.id, email: candidate.email, full_name: candidate.full_name },
  });
  setCandidateSessionCookies(response, {
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
  return markCandidateResponsePrivate(response);
}