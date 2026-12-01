import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";

/**
 * POST /api/admissions/candidates/auth/logout
 * Déconnexion candidat.
 */
export async function POST(request: NextRequest) {
  const supabase = createServerSupabase();

  // Récupérer le refresh token depuis le cookie
  const refreshToken = request.cookies.get("sb-candidate-refresh-token")?.value;

  if (refreshToken) {
    await supabase.auth.signOut();
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.delete("sb-candidate-access-token");
  response.cookies.delete("sb-candidate-refresh-token");
  return response;
}