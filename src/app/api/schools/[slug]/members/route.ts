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

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;

  try {
    const admin = createSupabaseAdmin();
    const schoolId = guard.access.school.id;
    const [{ data: memberships, error: membershipError }, { data: users, error: usersError }, { data: teachers, error: teachersError }] = await Promise.all([
      admin.from("school_memberships")
        .select("id,user_id,role,status,teacher_id,created_at")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: true }),
      admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      admin.from("teachers").select("id,nom,prenom").eq("school_id", schoolId).eq("is_demo", guard.access.school.is_demo).is("archived_at", null).order("nom"),
    ]);
    if (membershipError || usersError || teachersError) {
      return NextResponse.json({ error: "equipe_indisponible" }, { status: 500 });
    }

    const userById = new Map((users.users ?? []).map((user) => [user.id, user]));
    const members = (memberships ?? []).map((membership) => {
      const user = userById.get(membership.user_id);
      return {
        id: membership.id,
        user_id: membership.user_id,
        email: user?.email ?? "",
        full_name: typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "",
        role: membership.role,
        status: membership.status,
        teacher_id: membership.teacher_id,
        created_at: membership.created_at,
        last_sign_in_at: user?.last_sign_in_at ?? null,
      };
    });

    const response = NextResponse.json({
      school: { name: guard.access.school.name, slug: guard.access.school.slug },
      current_user_id: guard.access.userId,
      members,
      teachers: teachers ?? [],
    });
    if (guard.access.session) setSessionCookies(response, guard.access.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const guard = await authorize(request, slug);
  if ("response" in guard) return guard.response;

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "school:members:invite" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as { email?: unknown; full_name?: unknown; role?: unknown; teacher_id?: unknown };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const role = body.role;
  const teacherId = typeof body.teacher_id === "string" && body.teacher_id ? body.teacher_id : null;

  if (!isValidEmailAddress(email) || fullName.length < 2 || fullName.length > 100 ||
      !canAssign(guard.access.role, role) || (teacherId && !UUID.test(teacherId)) ||
      (role === "teacher" && !teacherId) || (role !== "teacher" && teacherId)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    if (teacherId) {
      const { data: teacher, error } = await admin.from("teachers")
        .select("id")
        .eq("id", teacherId)
        .eq("school_id", guard.access.school.id)
        .eq("is_demo", guard.access.school.is_demo)
        .is("archived_at", null)
        .maybeSingle();
      if (error || !teacher) return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
    }

    const redirectTo = process.env.AUTH_ACCOUNT_REDIRECT_URL;
    if (!redirectTo || !redirectTo.startsWith("https://") || !redirectTo.endsWith("/auth/complete")) {
      return NextResponse.json({ error: "url_retour_auth_non_configuree" }, { status: 503 });
    }

    const { data: invitation, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName },
      redirectTo,
    });
    if (inviteError || !invitation.user) {
      return NextResponse.json({
        error: inviteError?.message === "User already registered" ? "compte_existant" : "invitation_impossible",
      }, { status: 409 });
    }

    const userId = invitation.user.id;
    const { error: membershipError } = await admin.from("school_memberships").insert({
      school_id: guard.access.school.id,
      user_id: userId,
      role,
      status: "active",
      teacher_id: teacherId,
    });
    if (membershipError) {
      // Keep the Auth identity intact. A failed membership insert must never
      // delete an account that may have existed before this invitation attempt.
      return NextResponse.json({
        error: membershipError.code === "23505" ? "compte_deja_rattache" : "affectation_impossible_invitation_envoyee",
        invitation_sent: true,
        access_granted: false,
      }, { status: membershipError.code === "23505" ? 409 : 500 });
    }

    await admin.from("audit_logs").insert({
      school_id: guard.access.school.id,
      actor_id: guard.access.userId,
      actor_role: guard.access.role,
      action: "SCHOOL_MEMBER_INVITE",
      entity_table: "school_memberships",
      entity_id: userId,
      new_data: { email, full_name: fullName, role, teacher_id: teacherId },
    });

    const response = NextResponse.json({
      ok: true,
      member: { user_id: userId, email, full_name: fullName, role, status: "active", teacher_id: teacherId },
    }, { status: 201 });
    if (guard.access.session) setSessionCookies(response, guard.access.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
