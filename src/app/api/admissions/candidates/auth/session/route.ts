import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { candidateJson, resolveCandidateSession } from "@/lib/candidate-auth";

/**
 * GET /api/admissions/candidates/auth/session
 * Récupère le profil du candidat connecté sans exposer ses jetons.
 * Les jetons Supabase restent dans des cookies HTTP-only.
 */
export async function GET(request: NextRequest) {
  const auth = await resolveCandidateSession(request);
  if (!auth.ok) {
    return NextResponse.json({ authenticated: false });
  }

  const { user, accessToken } = auth;
  const supabase = createServerSupabase(accessToken);
  const { data: candidate, error } = await supabase.from("candidates")
    .select("id,email,full_name,phone,date_of_birth,nationality,is_active,email_confirmed_at,created_at")
    .eq("id", user.id)
    .maybeSingle();

  if (error || !candidate || !candidate.is_active || !candidate.email_confirmed_at) {
    return candidateJson(auth, { authenticated: false });
  }

  return candidateJson(auth, {
    authenticated: true,
    candidate,
  });
}
