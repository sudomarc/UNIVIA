import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";


function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

/**
 * POST /api/admissions/candidates/auth/register
 * Inscription d'un nouveau candidat.
 * Accessible sans authentification (creation de compte).
 */
export async function POST(request: NextRequest) {
  const rl = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "public:candidates:register" });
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
  const full_name = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const phone = body.phone === undefined || body.phone === "" ? null : typeof body.phone === "string" ? body.phone.trim() : null;
  const date_of_birth = body.date_of_birth === undefined || body.date_of_birth === "" ? null : typeof body.date_of_birth === "string" ? body.date_of_birth : null;
  const nationality = body.nationality === undefined || body.nationality === "" ? null : typeof body.nationality === "string" ? body.nationality.trim() : null;

  if (!isValidEmailAddress(email) || password.length < 8 || password.length > 72 ||
      !validText(full_name, 200) ||
      phone !== null && (!validText(phone, 32)) ||
      date_of_birth !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date_of_birth) ||
      nationality !== null && !validText(nationality, 100)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabase = createServerSupabase();

  // Vérifier si l'email existe déjà
  const { data: existing } = await supabase.from("candidates")
    .select("id").eq("email", email).maybeSingle();
  if (existing) {
    return NextResponse.json({ error: "email_deja_utilise" }, { status: 409 });
  }

  // Hasher le mot de passe (via Supabase Auth admin)
  // On utilise createUser avec email/password, puis on récupère l'utilisateur créé
  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: false,
    user_metadata: { full_name },
  });

  if (authError || !authUser.user) {
    return NextResponse.json({ error: authError?.message ?? "creation_impossible" }, { status: 500 });
  }

  const userId = authUser.user.id;

  // Créer le profil candidat
  const { data: candidate, error: candidateError } = await supabase.from("candidates").insert({
    id: userId,
    email,
    full_name,
    phone,
    date_of_birth,
    nationality,
    password_hash: "", // Supabase gère le hash côté Auth
    email_confirmed_at: null,
    is_active: true,
  }).select("id,email,full_name,phone,date_of_birth,nationality,created_at,email_confirmed_at").single();

  if (candidateError) {
    // Rollback: supprimer l'utilisateur Auth si échec création profil
    await supabase.auth.admin.deleteUser(userId);
    return NextResponse.json({ error: "creation_profil_impossible" }, { status: 500 });
  }

  return NextResponse.json({ candidate }, { status: 201 });
}