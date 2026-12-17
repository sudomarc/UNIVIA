import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";

/**
 * POST .../official-documents/[id]/revoke (#386)
 * Révocation immédiate et historisée, direction/admin du tenant, motif
 * obligatoire. La vérification publique reflète le statut révoqué.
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
    return NextResponse.json({ error: "permission_documents_requise" }, { status: 403 });
  }

  const rateLimit = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:official-documents:revoke",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = (payload ?? {}) as { reason?: unknown };
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 3 || reason.length > 500) {
    return NextResponse.json({ error: "motif_revocation_requis" }, { status: 400 });
  }

  const { data, error } = await access.supabase
    .from("official_documents")
    .update({
      status: "revoked",
      revoked_by: access.userId,
      revoked_at: new Date().toISOString(),
      revocation_reason: reason,
    })
    .eq("id", id)
    .eq("school_id", access.school.id)
    .eq("status", "valid")
    .select("id,reference,status,revoked_at")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "revocation_impossible" }, { status: 500 });
  if (!data) {
    return NextResponse.json({ error: "document_introuvable_ou_deja_revoque" }, { status: 409 });
  }

  const response = NextResponse.json({ document: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
