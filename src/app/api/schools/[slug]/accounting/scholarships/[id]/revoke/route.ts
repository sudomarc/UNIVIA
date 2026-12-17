import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";

/**
 * POST .../accounting/scholarships/[id]/revoke (#314)
 * Révocation par le rôle director uniquement, historisée (auteur/date),
 * jamais de suppression silencieuse de la décision.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (access.role !== "director") {
    return NextResponse.json({ error: "permission_direction_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:scholarship-revoke",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const { data, error } = await access.supabase
    .from("scholarships")
    .update({
      status: "revoked",
      revoked_by: access.userId,
      revoked_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("school_id", access.school.id)
    .eq("status", "active")
    .select("id,status,revoked_by,revoked_at")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "revocation_impossible" }, { status: 500 });
  if (!data) {
    return NextResponse.json({ error: "avantage_introuvable_ou_deja_revoque" }, { status: 409 });
  }

  const response = NextResponse.json({ scholarship: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
