import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ slug: string; userId: string }> };
type MemberRole = "director" | "admin" | "accountant" | "registrar" | "teacher";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function canAssign(actorRole: string, targetRole: unknown): targetRole is MemberRole {
  if (!["director", "admin", "accountant", "registrar", "teacher"].includes(String(targetRole))) return false;
  if (actorRole === "dev") return true;
  if (actorRole === "director") return targetRole !== "director";
  if (actorRole === "admin") return ["accountant", "registrar", "teacher"].includes(String(targetRole));
  return false;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, userId } = await context.params;
  if (!UUID.test(userId)) return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });

  const access = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const actor = access.access;
  if (!["dev", "director", "admin"].includes(actor.role)) {
    return NextResponse.json({ error: "permission_gestion_equipe_requise" }, { status: 403 });
  }
  if (actor.userId === userId) return NextResponse.json({ error: "modification_propre_compte_interdite" }, { status: 409 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as { role?: unknown; status?: unknown; teacher_id?: unknown };
  if (body.role === undefined && body.status === undefined && body.teacher_id === undefined) {
    return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
  }
  if (body.role !== undefined && !canAssign(actor.role, body.role)) {
    return NextResponse.json({ error: "role_non_autorise" }, { status: 403 });
  }
  if (body.status !== undefined && body.status !== "active" && body.status !== "suspended") {
    return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
  }
  if (body.teacher_id !== undefined && body.teacher_id !== null &&
      (typeof body.teacher_id !== "string" || !UUID.test(body.teacher_id))) {
    return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    const { data: target, error: targetError } = await admin.from("school_memberships")
      .select("id,user_id,role,status,teacher_id")
      .eq("school_id", actor.school.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (targetError || !target) return NextResponse.json({ error: "membre_introuvable" }, { status: 404 });

    if (actor.role !== "dev" && target.role === "director") {
      return NextResponse.json({ error: "gestion_directeur_reservee_dev" }, { status: 403 });
    }
    if (actor.role === "admin" && target.role === "admin") {
      return NextResponse.json({ error: "gestion_admin_reservee_direction" }, { status: 403 });
    }

    const nextRole = body.role === undefined ? target.role as MemberRole : body.role;
    const nextStatus = body.status === undefined ? target.status : body.status;
    let teacherId = body.teacher_id === undefined ? target.teacher_id : body.teacher_id;

    if (nextRole === "teacher" && !teacherId) {
      return NextResponse.json({ error: "association_enseignant_requise" }, { status: 400 });
    }
    if (nextRole !== "teacher") teacherId = null;
    if (teacherId) {
      const { data: teacher, error } = await admin.from("teachers")
        .select("id")
        .eq("id", teacherId)
        .eq("school_id", actor.school.id)
        .eq("is_demo", actor.school.is_demo)
        .is("archived_at", null)
        .maybeSingle();
      if (error || !teacher) return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
    }

    if (target.role === "director" && target.status === "active" &&
        (nextRole !== "director" || nextStatus !== "active")) {
      const { count, error } = await admin.from("school_memberships")
        .select("id", { count: "exact", head: true })
        .eq("school_id", actor.school.id)
        .eq("role", "director")
        .eq("status", "active");
      if (error || (count ?? 0) <= 1) {
        return NextResponse.json({ error: "dernier_directeur_protege" }, { status: 409 });
      }
    }

    const { error: updateError } = await admin.from("school_memberships")
      .update({ role: nextRole, status: nextStatus, teacher_id: teacherId })
      .eq("id", target.id);
    if (updateError) return NextResponse.json({ error: "mise_a_jour_membre_impossible" }, { status: 500 });

    await admin.from("audit_logs").insert({
      school_id: actor.school.id,
      actor_id: actor.userId,
      actor_role: actor.role,
      action: target.role !== nextRole ? "SCHOOL_MEMBER_ROLE_CHANGE" : nextStatus === "active" ? "SCHOOL_MEMBER_ENABLE" : "SCHOOL_MEMBER_SUSPEND",
      entity_table: "school_memberships",
      entity_id: userId,
      old_data: { role: target.role, status: target.status, teacher_id: target.teacher_id },
      new_data: { role: nextRole, status: nextStatus, teacher_id: teacherId },
    });

    const response = NextResponse.json({
      ok: true,
      member: { user_id: userId, role: nextRole, status: nextStatus, teacher_id: teacherId },
    });
    if (actor.session) setSessionCookies(response, actor.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
