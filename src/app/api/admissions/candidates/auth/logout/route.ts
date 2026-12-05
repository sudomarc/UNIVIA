import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { clearCandidateSessionCookies, markCandidateResponsePrivate, CANDIDATE_ACCESS_COOKIE, CANDIDATE_REFRESH_COOKIE } from "@/lib/candidate-auth";

export async function POST(request: NextRequest) {
  const accessToken = request.cookies.get(CANDIDATE_ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(CANDIDATE_REFRESH_COOKIE)?.value;
  const admin = createSupabaseAdmin();

  try {
    let tokenToRevoke = accessToken;
    if (!tokenToRevoke && refreshToken) {
      const { data } = await createServerSupabase().auth.refreshSession({ refresh_token: refreshToken });
      tokenToRevoke = data.session?.access_token;
    }
    if (tokenToRevoke) {
      await admin.auth.admin.signOut(tokenToRevoke, "local");
    }
  } catch {
    // Cookies are cleared even if the remote revocation endpoint is unavailable.
  }

  const response = NextResponse.json({ ok: true });
  clearCandidateSessionCookies(response);
  return markCandidateResponsePrivate(response);
}
