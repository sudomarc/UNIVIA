import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

/**
 * PATCH /api/schools/[slug]/attendance/[id] (bloc E)
 * Corps : { statut: "present" | "absent" | "retard", motif: string }
 *
 * Correction traçable d'une présence dans la surface tenant : jusqu'ici
 * seule la route legacy hors slug (`/api/attendance/[id]`, requireAdmin)
 * permettait de corriger. Motif obligatoire, acteur et date horodatés,
 * portée strictement limitée à l'établissement du slug.
 */

type Context = { params: Promise<{ slug: string; id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["present", "absent", "retard"]);

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "presence_invalide" }, { status: 400 });
  }

  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) {
    return NextResponse.json({ error: "permission_presence_requise" }, { status: 403 });
  }
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access, "academic");
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const rateLimit = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:attendance:patch",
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
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as { statut?: unknown; motif?: unknown };
  if (
    typeof body.statut !== "string" || !STATUSES.has(body.statut) ||
    typeof body.motif !== "string" || body.motif.trim().length < 3 || body.motif.trim().length > 500
  ) {
    return NextResponse.json({ error: "statut_et_justification_requis" }, { status: 400 });
  }

  const { data: existing, error: readError } = await access.supabase.from("attendance")
    .select("id").eq("id", id).eq("school_id", access.school.id).maybeSingle();
  if (readError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!existing) return NextResponse.json({ error: "presence_introuvable" }, { status: 404 });

  const { data, error } = await access.supabase.from("attendance").update({
    statut: body.statut,
    motif: body.motif.trim(),
    updated_by: access.userId,
    updated_at: new Date().toISOString(),
  }).eq("id", id).eq("school_id", access.school.id)
    .select("id,school_id,student_id,course_id,scanned_at,statut,source,motif,updated_by")
    .single();
  if (error) return NextResponse.json({ error: "correction_impossible" }, { status: 500 });

  const response = NextResponse.json({ attendance: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
