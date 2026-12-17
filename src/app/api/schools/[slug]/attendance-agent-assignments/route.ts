import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { canManageAttendanceAgentAssignments } from "@/lib/attendance-agent";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Affectations limitées de l'Agent de pointage (#458).
 * Lecture/écriture réservées à la Direction et à l'Administration de
 * l'établissement ; tout est borné au tenant résolu côté serveur.
 */
async function authorize(request: NextRequest, slug: string) {
  const access = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!access.ok) {
    return { response: NextResponse.json({ error: access.error }, { status: access.status }) };
  }
  if (!canManageAttendanceAgentAssignments(access.access.role)) {
    return {
      response: NextResponse.json(
        { error: "permission_gestion_affectations_requise" },
        { status: 403 }
      ),
    };
  }
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(access.access, "admin");
  if (!entitlementCheck.ok) {
    return {
      response: NextResponse.json(
        { error: entitlementCheck.error },
        { status: entitlementCheck.status }
      ),
    };
  }
  return { access: access.access };
}

function respond(
  access: { session?: { access_token: string; refresh_token: string } },
  body: unknown,
  status = 200
) {
  const response = NextResponse.json(body, { status });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;

  try {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin
      .from("attendance_agent_assignments")
      .select(
        "id,agent_user_id,course_id,valid_from,valid_until,revoked_at,revoked_by,created_by,created_at"
      )
      .eq("school_id", guard.access.school.id)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) return respond(guard.access, { error: "affectations_indisponibles" }, 503);
    return respond(guard.access, { assignments: data ?? [] });
  } catch {
    return respond(guard.access, { error: "configuration_admin_indisponible" }, 503);
  }
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return respond(guard.access, { error: "corps_invalide" }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return respond(guard.access, { error: "corps_invalide" }, 400);
  }
  const body = payload as {
    agent_user_id?: unknown;
    course_id?: unknown;
    valid_from?: unknown;
    valid_until?: unknown;
  };
  if (
    typeof body.agent_user_id !== "string" ||
    !UUID.test(body.agent_user_id) ||
    typeof body.course_id !== "string" ||
    !UUID.test(body.course_id)
  ) {
    return respond(guard.access, { error: "parametres_invalides" }, 400);
  }
  const validFrom =
    typeof body.valid_from === "string" && body.valid_from ? body.valid_from : null;
  const validUntil =
    typeof body.valid_until === "string" && body.valid_until ? body.valid_until : null;
  if (
    (validFrom && Number.isNaN(Date.parse(validFrom))) ||
    (validUntil && Number.isNaN(Date.parse(validUntil))) ||
    (validFrom && validUntil && Date.parse(validFrom) > Date.parse(validUntil))
  ) {
    return respond(guard.access, { error: "periode_invalide" }, 400);
  }

  try {
    const admin = createSupabaseAdmin();
    const schoolId = guard.access.school.id;

    const { data: membership, error: membershipError } = await admin
      .from("school_memberships")
      .select("user_id,role,status")
      .eq("school_id", schoolId)
      .eq("user_id", body.agent_user_id)
      .maybeSingle();
    if (membershipError) return respond(guard.access, { error: "affectations_indisponibles" }, 503);
    if (!membership || membership.role !== "attendance_agent" || membership.status !== "active") {
      return respond(guard.access, { error: "agent_pointage_introuvable" }, 404);
    }

    const { data: course, error: courseError } = await admin
      .from("courses")
      .select("id")
      .eq("id", body.course_id)
      .eq("school_id", schoolId)
      .eq("is_demo", guard.access.school.is_demo)
      .is("archived_at", null)
      .maybeSingle();
    if (courseError) return respond(guard.access, { error: "affectations_indisponibles" }, 503);
    if (!course) return respond(guard.access, { error: "cours_introuvable" }, 404);

    const { data, error } = await admin
      .from("attendance_agent_assignments")
      .insert({
        school_id: schoolId,
        agent_user_id: body.agent_user_id,
        course_id: body.course_id,
        valid_from: validFrom,
        valid_until: validUntil,
        created_by: guard.access.userId,
      })
      .select(
        "id,agent_user_id,course_id,valid_from,valid_until,revoked_at,created_by,created_at"
      )
      .single();
    if (error) {
      const duplicate = error.code === "23505";
      return respond(
        guard.access,
        { error: duplicate ? "affectation_deja_active" : "affectations_indisponibles" },
        duplicate ? 409 : 503
      );
    }
    return respond(guard.access, { assignment: data }, 201);
  } catch {
    return respond(guard.access, { error: "configuration_admin_indisponible" }, 503);
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;

  const id = request.nextUrl.searchParams.get("id");
  if (!id || !UUID.test(id)) {
    return respond(guard.access, { error: "parametres_invalides" }, 400);
  }

  try {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin
      .from("attendance_agent_assignments")
      .update({ revoked_at: new Date().toISOString(), revoked_by: guard.access.userId })
      .eq("id", id)
      .eq("school_id", guard.access.school.id)
      .is("revoked_at", null)
      .select("id,revoked_at,revoked_by")
      .maybeSingle();
    if (error) return respond(guard.access, { error: "affectations_indisponibles" }, 503);
    if (!data) return respond(guard.access, { error: "affectation_introuvable" }, 404);
    return respond(guard.access, { assignment: data });
  } catch {
    return respond(guard.access, { error: "configuration_admin_indisponible" }, 503);
  }
}
