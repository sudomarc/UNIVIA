import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";
import { markCandidateResponsePrivate } from "@/lib/candidate-auth";
import { classifyAuthError, leakedPasswordUserMessage } from "@/lib/auth-error";

function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

export async function POST(request: NextRequest) {
  const rl = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "public:candidates:register" });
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
  const full_name = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const phoneProvided = body.phone !== undefined && body.phone !== null && body.phone !== "";
  const birthDateProvided = body.date_of_birth !== undefined && body.date_of_birth !== null && body.date_of_birth !== "";
  const nationalityProvided = body.nationality !== undefined && body.nationality !== null && body.nationality !== "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : null;
  const date_of_birth = typeof body.date_of_birth === "string" ? body.date_of_birth : null;
  const nationality = typeof body.nationality === "string" ? body.nationality.trim() : null;
  const validBirthDate = date_of_birth === null || (
    /^\d{4}-\d{2}-\d{2}$/.test(date_of_birth) &&
    !Number.isNaN(Date.parse(`${date_of_birth}T00:00:00.000Z`)) &&
    new Date(`${date_of_birth}T00:00:00.000Z`).toISOString().slice(0, 10) === date_of_birth
  );

  if (!isValidEmailAddress(email) || password.length < 8 || new TextEncoder().encode(password).length > 72 ||
      !validText(full_name, 200) ||
      (phoneProvided && (phone === null || !/^\+?[0-9\s().-]{7,32}$/.test(phone))) ||
      (birthDateProvided && (date_of_birth === null || !validBirthDate)) ||
      (nationalityProvided && (nationality === null || !validText(nationality, 100)))) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const admin = createSupabaseAdmin();
  const { data: existing, error: existingError } = await admin.from("candidates")
    .select("id").eq("email", email).maybeSingle();
  if (existingError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  if (existing) return NextResponse.json({ error: "email_deja_utilise" }, { status: 409 });

  // signUp (anon key) owns password handling and sends the Auth confirmation email.
  const supabase = createServerSupabase();
  const confirmationRedirect = process.env.AUTH_CANDIDATE_EMAIL_CONFIRM_REDIRECT_URL;
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name },
      ...(confirmationRedirect?.startsWith("https://") ? { emailRedirectTo: confirmationRedirect } : {}),
    },
  });

  if (error || !data.user) {
    // Mot de passe compromis (HaveIBeenPwned) : message clair sans exposer le mot de passe.
    if (classifyAuthError(error)?.leakedPassword) {
      return NextResponse.json({ error: "mot_de_passe_compromis", message: leakedPasswordUserMessage() }, { status: 400 });
    }
    return NextResponse.json({ error: (error?.code === "user_already_exists" || error?.code === "email_exists") ? "email_deja_utilise" : "inscription_impossible" }, { status: (error?.code === "user_already_exists" || error?.code === "email_exists") ? 409 : 400 });
  }
  if (data.user.identities?.length === 0) {
    return NextResponse.json({ error: "email_deja_utilise" }, { status: 409 });
  }

  const { data: candidate, error: candidateError } = await admin.from("candidates").insert({
    id: data.user.id,
    email,
    full_name,
    phone,
    date_of_birth,
    nationality,
    email_confirmed_at: data.user.email_confirmed_at ?? null,
    is_active: true,
  }).select("id,email,full_name,phone,date_of_birth,nationality,created_at,email_confirmed_at,is_active").single();

  if (candidateError) {
    await admin.auth.admin.deleteUser(data.user.id);
    return NextResponse.json({ error: "creation_profil_impossible" }, { status: 500 });
  }

  return markCandidateResponsePrivate(NextResponse.json({
    candidate,
    email_verification_required: !data.user.email_confirmed_at,
  }, { status: 201 }));
}
