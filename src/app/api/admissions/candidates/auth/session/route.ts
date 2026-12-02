import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import {
  candidateJson,
  clearCandidateSessionCookies,
  resolveCandidateSession,
} from "@/lib/candidate-auth";

export async function GET(request: NextRequest) {
  const auth = await resolveCandidateSession(request);
  if (!auth.ok || !auth.user.email_confirmed_at) {
    const response = NextResponse.json({ authenticated: false });
    clearCandidateSessionCookies(response);
    return response;
  }

  const userClient = createServerSupabase(auth.accessToken);
  const { data: candidate, error } = await userClient.from("candidates")
    .select("id,email,full_name,phone,date_of_birth,nationality,is_active,email_confirmed_at,created_at")
    .eq("id", auth.user.id)
    .maybeSingle();

  if (error || !candidate || !candidate.is_active) {
    await createSupabaseAdmin().auth.admin.signOut(auth.accessToken, "local");
    const response = NextResponse.json({ authenticated: false });
    clearCandidateSessionCookies(response);
    return response;
  }

  if (!candidate.email_confirmed_at && auth.user.email_confirmed_at) {
    await createSupabaseAdmin().from("candidates")
      .update({ email_confirmed_at: auth.user.email_confirmed_at })
      .eq("id", auth.user.id);
    candidate.email_confirmed_at = auth.user.email_confirmed_at;
  }

  return candidateJson(auth, { authenticated: true, candidate });
}
