import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Context = { params: Promise<{ slug: string; id: string }> };
const STATUSES = new Set(["pending", "verified", "rejected"]);

/** PATCH — verify or reject an application document. */
export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "admissions_write")) {
    return NextResponse.json({ error: "permission_admissions_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module admissions
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "admissions");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:admissions:document:verify" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const status = typeof body.status === "string" ? body.status : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : "";
  const correlationId = typeof body.correlation_id === "string" && UUID.test(body.correlation_id)
    ? body.correlation_id
    : crypto.randomUUID();

  if (!STATUSES.has(status) || (status === "rejected" && reason.length < 5)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const { data: document, error: docError } = await access.supabase.from("application_documents")
    .select("id, application_id, applications!inner(school_id)")
    .eq("id", id)
    .eq("applications.school_id", access.school.id)
    .maybeSingle();
  if (docError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!document) return NextResponse.json({ error: "document_introuvable" }, { status: 404 });

  const { data, error } = await access.supabase.rpc("verify_application_document", {
    p_document_id: id,
    p_status: status,
    p_reason: reason || null,
    p_correlation_id: correlationId,
  });
  if (error) {
    if (error.message?.includes("rejection reason required")) {
      return NextResponse.json({ error: "motif_rejet_requis" }, { status: 400 });
    }
    return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
  }

  const response = NextResponse.json({ document: data, correlation_id: correlationId });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
