import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";

/**
 * POST /api/schools/[slug]/accounting/fee-schedules/[id]/publish (#312)
 * Direction/admin uniquement. Publication atomique via RPC : archive la
 * version publiée précédente de la même formation/année, publie le
 * brouillon, qui devient immuable. Aucune obligation historique touchée.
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
  if (!["director", "admin"].includes(access.role)) {
    return NextResponse.json({ error: "permission_bareme_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:accounting:fee-schedule-publish",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const { data, error } = await access.supabase.rpc("publish_fee_schedule", {
    p_schedule_id: id,
  });
  if (error) {
    const message = error.message ?? "";
    const status = message.includes("not_found")
      ? 404
      : message.includes("not_draft") || message.includes("empty")
        ? 409
        : 500;
    return NextResponse.json({ error: "publication_bareme_impossible" }, { status });
  }

  const response = NextResponse.json({ fee_schedule: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
