import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";

type Context = { params: Promise<{ slug: string }> };
type MemberRole = "director" | "admin" | "accountant" | "registrar" | "teacher";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function canManage(role: string): boolean {
  return role === "dev" || role === "director" || role === "admin";
}

function canAssign(actorRole: string, targetRole: unknown): targetRole is MemberRole {
  if (!["director", "admin", "accountant", "registrar", "teacher"].includes(String(targetRole))) return false;
  if (actorRole === "dev") return true;
  if (actorRole === "director") return targetRole !== "director";
  if (actorRole === "admin") return ["accountant", "registrar", "teacher"].includes(String(targetRole));
  return false;
}

async function authorize(request: NextRequest, slug: string) {
  const access = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!access.ok) return { response: NextResponse.json({ error: access.error }, { status: access.status }) };
  if (!canManage(access.access.role)) {
    return { response: NextResponse.json({ error: "permission_gestion_equipe_requise" }, { status: 403 }) };
  }
  return { access: access.access };
}

/**
 * POST /api/schools/[slug]/members/link
 * Rattacher un compte Supabase Auth existant à l'établissement.
 *
 * Cas d'usage :
 * - Un utilisateur a déjà un compte Auth (créé via invitation précédente, migration, etc.)
 * - L'admin veut le rattacher à cet établissement sans nouvelle invitation
 * - Vérifie : unicité single, rôle, état Auth, pas de conflit membership
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;

  const rl = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "school:members:link" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as { email?: unknown; role?: unknown; teacher_id?: unknown };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const role = body.role;
  const teacherId = typeof body.teacher_id === "string" && body.teacher_id ? body.teacher_id : null;

  if (!isValidEmailAddress(email) || !canAssign(guard.access.role, role) ||
      (teacherId && !UUID.test(teacherId)) ||
      (role === "teacher" && !teacherId) || (role !== "teacher" && teacherId)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    const schoolId = guard.access.school.id;

    if (teacherId) {
      const { data: teacher, error } = await admin.from("teachers")
        .select("id")
        .eq("id", teacherId)
        .eq("school_id", schoolId)
        .eq("is_demo", guard.access.school.is_demo)
        .is("archived_at", null)
        .maybeSingle();
      if (error || !teacher) return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
    }

    // 1. Trouver l'utilisateur Auth par email
    const { data: users, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listError) return NextResponse.json({ error: "comptes_indisponibles" }, { status: 500 });

    const user = users.users?.find(u => u.email?.toLowerCase() === email);
    if (!user) {
      return NextResponse.json({ error: "compte_auth_introuvable" }, { status: 404 });
    }

    const userId = user.id;

    // 2. Vérifier que le compte n'est pas déjà rattaché à CET établissement
    const { data: existingMembership, error: membershipCheckError } = await admin.from("school_memberships")
      .select("id,role,status")
      .eq("school_id", schoolId)
      .eq("user_id", userId)
      .maybeSingle();

    if (membershipCheckError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
    if (existingMembership) {
      return NextResponse.json({
        error: "compte_deja_rattache_cet_etablissement",
        existing_role: existingMembership.role,
        existing_status: existingMembership.status,
      }, { status: 409 });
    }

    // 3. Vérifier l'unicité single : le compte est-il déjà rattaché à UN AUTRE établissement ?
    const { data: otherMemberships, error: otherCheckError } = await admin.from("school_memberships")
      .select("id,school_id,role,status")
      .eq("user_id", userId)
      .neq("school_id", schoolId);

    if (otherCheckError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });
    if (otherMemberships && otherMemberships.length > 0) {
      // Conflit single : le compte appartient déjà à un autre établissement
      const otherSchoolIds = [...new Set(otherMemberships.map(m => m.school_id))];
      let otherSchoolNames = "";
      if (otherSchoolIds.length > 0) {
        const { data: schools } = await admin.from("schools")
          .select("id,name")
          .in("id", otherSchoolIds);
        otherSchoolNames = schools?.map(s => s.name).join(", ") ?? "";
      }
      return NextResponse.json({
        error: "conflit_single_identity",
        message: "Ce compte est déjà rattaché à un autre établissement",
        other_schools: otherSchoolNames,
        other_roles: otherMemberships.map(m => m.role),
      }, { status: 409 });
    }

    // 4. Vérifier l'état Auth (email confirmé, pas de verrouillage suspect)
    if (!user.email_confirmed_at) {
      return NextResponse.json({
        error: "email_non_confirme",
        message: "Le compte doit avoir un email confirmé avant rattachement"
      }, { status: 400 });
    }

    // 5. Vérifier l'enseignant si rôle teacher
    if (teacherId) {
      const { data: teacher, error } = await admin.from("teachers")
        .select("id")
        .eq("id", teacherId)
        .eq("school_id", schoolId)
        .eq("is_demo", guard.access.school.is_demo)
        .is("archived_at", null)
        .maybeSingle();
      if (error || !teacher) return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
    }

    // 6. Créer le membership
    const { error: membershipError } = await admin.from("school_memberships").insert({
      school_id: schoolId,
      user_id: userId,
      role,
      status: "active",
      teacher_id: teacherId,
    });
    if (membershipError) {
      return NextResponse.json({
        error: membershipError.code === "23505" ? "compte_deja_rattache" : "affectation_impossible",
      }, { status: membershipError.code === "23505" ? 409 : 500 });
    }

    // 7. Audit log
    await admin.from("audit_logs").insert({
      school_id: schoolId,
      actor_id: guard.access.userId,
      actor_role: guard.access.role,
      action: "LINK_ACCOUNT",
      entity_table: "school_memberships",
      entity_id: userId,
      new_data: { email, role, teacher_id: teacherId, linked_by: "admin" },
    });

    const response = NextResponse.json({
      ok: true,
      member: { user_id: userId, email, role, status: "active", teacher_id: teacherId },
    }, { status: 201 });
    if (guard.access.session) setSessionCookies(response, guard.access.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}