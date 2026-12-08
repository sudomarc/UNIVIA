import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Context = { params: Promise<{ slug: string; id: string }> };

/**
 * POST /api/schools/[slug]/admissions/applications/[id]/convert
 *
 * Controlled transfer from Admissions to Scolarité. Only academic staff
 * (director/admin/registrar) may invoke it, and only for an accepted
 * application whose required documents were verified. The database RPC is
 * transactional and idempotent: a double click or concurrent request returns
 * the same student and matricule instead of creating a duplicate.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
  }

  // Vérifier l'entitlement pour le module admissions
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "admissions");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:admissions:convert" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const classeId = typeof body.classe_id === "string" ? body.classe_id : "";
  const curriculumVersionId = typeof body.curriculum_version_id === "string" ? body.curriculum_version_id : "";
  const correlationId = typeof body.correlation_id === "string" && UUID.test(body.correlation_id)
    ? body.correlation_id
    : crypto.randomUUID();

  if (!UUID.test(classeId) || !UUID.test(curriculumVersionId)) {
    return NextResponse.json({ error: "classe_et_maquette_requises" }, { status: 400 });
  }

  // Cheap pre-check (the RPC re-checks under lock and enforces RLS scope).
  const { data: application, error: appError } = await access.supabase.from("applications")
    .select("id,status")
    .eq("id", id)
    .eq("school_id", access.school.id)
    .maybeSingle();
  if (appError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!application) return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });
  if (application.status !== "accepted" && application.status !== "converted") {
    return NextResponse.json({ error: "candidature_non_acceptee" }, { status: 409 });
  }

  const { data, error } = await access.supabase.rpc("convert_application_to_student", {
    p_application_id: id,
    p_classe_id: classeId,
    p_curriculum_version_id: curriculumVersionId,
    p_correlation_id: correlationId,
  });

  if (error) {
    const message = error.message ?? "";
    // The RPC and its triggers refuse with explicit SQLSTATE-backed messages;
    // map each refusal to the status the caller deserves instead of a 500.
    if (message.includes("required document not verified")) {
      return NextResponse.json({ error: "pieces_non_verifiees" }, { status: 409 });
    }
    if (message.includes("curriculum does not match")) {
      return NextResponse.json({ error: "maquette_incoherente" }, { status: 409 });
    }
    if (message.includes("class outside school") || message.includes("outside current school")) {
      return NextResponse.json({ error: "etablissement_invalide" }, { status: 403 });
    }
    if (message.includes("only an accepted application")) {
      return NextResponse.json({ error: "candidature_non_acceptee" }, { status: 409 });
    }
    if (message.includes("official decision required")) {
      return NextResponse.json({ error: "decision_officielle_manquante" }, { status: 409 });
    }
    if (message.includes("candidate already converted in this school")) {
      return NextResponse.json({ error: "candidat_deja_converti" }, { status: 409 });
    }
    if (message.includes("authentication required")) {
      return NextResponse.json({ error: "session_requise" }, { status: 401 });
    }
    if (message.includes("scolarity permission required")
      || message.includes("permission_scolarite_requise")) {
      return NextResponse.json({ error: "permission_scolarite_requise" }, { status: 403 });
    }
    if (message.includes("application not found") || message.includes("conversion source not found")) {
      return NextResponse.json({ error: "candidature_introuvable" }, { status: 404 });
    }
    if (message.includes("invalid application transition")) {
      return NextResponse.json({ error: "candidature_non_acceptee" }, { status: 409 });
    }
    return NextResponse.json({ error: "conversion_impossible" }, { status: 500 });
  }

  const response = NextResponse.json({ conversion: data, correlation_id: correlationId });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
