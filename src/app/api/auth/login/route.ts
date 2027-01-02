import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies, supabaseAnonKey, supabaseUrl } from "@/lib/auth";
import { createClient } from "@supabase/supabase-js";
import { applyRateLimit } from "@/lib/rate-limit";
import { resolveSignedInAccount, accountHome } from "@/lib/account-access";

export async function POST(request: NextRequest) {
  const rl = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "auth:login" });
  if (!rl.allowed) {
    const retryAfter = Math.ceil((rl.resetAt - Date.now()) / 1000);
    return NextResponse.json({ error: "trop_de_requetes", retryAfter }, {
      status: 429,
      headers: { "Retry-After": String(retryAfter) },
    });
  }

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as { email?: unknown; password?: unknown };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) return NextResponse.json({ error: "champs_requis" }, { status: 400 });

  const supabase = createClient(supabaseUrl(), supabaseAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user || !data.session) {
    return NextResponse.json({ error: "identifiants_invalides" }, { status: 401 });
  }

  const account = await resolveSignedInAccount(data.session.access_token);
  if (!account) {
    await supabase.auth.signOut().catch(() => {});
    return NextResponse.json({ error: "acces_non_autorise" }, { status: 403 });
  }

  const response = NextResponse.json({
    ok: true,
    role: account.role,
    school: account.school,
    must_change_password: account.mustChangePassword === true,
    redirectTo: account.mustChangePassword ? "/changer-mot-de-passe" : accountHome(account),
  });
  setSessionCookies(response, data.session);
  return response;
}
