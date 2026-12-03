import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { isValidEmailAddress } from "@/lib/validation";
import { canAssignSchoolMemberRole, canManageSchoolMembers, classifySchoolMembershipConflict } from "@/lib/school-membership-policy";
import { findAuthUserByEmail, type AuthUserLookupRecord } from "@/lib/auth-user-lookup";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function authorize(request: NextRequest, slug: string) {
  const access = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!access.ok) return { response: NextResponse.json({ error: access.error }, { status: access.status }) };
  if (!canManageSchoolMembers(access.access.role)) {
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

  if (!isValidEmailAddress(email) || !canAssignSchoolMemberRole(guard.access.role, role) ||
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

    // 1. Trouver l'utilisateur Auth par email, en parcourant toutes les pages.
    let user: AuthUserLookupRecord | null;
    try {
      user = await findAuthUserByEmail(email, async (page, perPage) => {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
        if (error) throw error;
        return { users: data.users, nextPage: data.nextPage };
      });
    } catch {
      return NextResponse.json({ error: "comptes_indisponibles" }, { status: 500 });
    }
    if (!user) {
      return NextResponse.json({ error: "compte_auth_introuvable" }, { status: 404 });
    }

    const userId = user.id;

    // One lookup checks both duplicate assignment and a different-school
    // membership. The UNIQUE(user_id) constraint remains the race-safe guard.
    const { data: memberships, error: membershipCheckError } = await admin.from("school_memberships")
      .select("school_id,role,status,teacher_id")
      .eq("user_id", userId);

    if (membershipCheckError) return NextResponse.json({ error: "verification_impossible" }, { status: 500 });

    const conflict = classifySchoolMembershipConflict(memberships ?? [], schoolId);
    if (conflict.kind === "same_school") {
      return NextResponse.json({
        error: "compte_deja_rattache_cet_etablissement",
        existing_role: conflict.membership.role,
        existing_status: conflict.membership.status,
      }, { status: 409 });
    }
    if (conflict.kind === "other_school") {
      return NextResponse.json({
        error: "conflit_single_identity",
        message: "Ce compte est déjà rattaché à un autre établissement",
      }, { status: 409 });
    }

    // 4. Vérifier l'état Auth (email confirmé, pas de verrouillage suspect)
    if (!user.email_confirmed_at) {
      return NextResponse.json({
        error: "email_non_confirme",
        message: "Le compte doit avoir un email confirmé avant rattachement"
      }, { status: 400 });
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