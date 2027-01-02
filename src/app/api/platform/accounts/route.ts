
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { requirePlatformAccess, withActorSession } from "@/lib/platform-service-auth";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  MUST_CHANGE_PASSWORD_KEY,
  generateTemporaryPassword,
  mustChangePassword,
  parseCreateSchoolAccount,
} from "@/lib/platform-school-accounts";


export async function GET(request: NextRequest) {
  const guard = await requirePlatformAccess(request);
  if ("response" in guard) return guard.response;

  try {
    const admin = createSupabaseAdmin();
    const memberships: Array<{
      id: string;
      user_id: string;
      school_id: string;
      role: string;
      status: string;
      created_at: string;
    }> = [];

    for (let page = 0; page < 20; page += 1) {
      const { data, error } = await admin.from("school_memberships")
        .select("id,user_id,school_id,role,status,created_at")
        .order("id", { ascending: true })
        .range(page * 1000, page * 1000 + 999);
      if (error) return NextResponse.json({ error: "comptes_indisponibles" }, { status: 500 });
      const batch = data ?? [];
      memberships.push(...batch);
      if (batch.length < 1000) break;
    }

    const users: Array<{
      id: string;
      email?: string;
      user_metadata?: Record<string, unknown>;
      created_at?: string;
      last_sign_in_at?: string;
      email_confirmed_at?: string;
    }> = [];

    for (let page = 1; page <= 20; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return NextResponse.json({ error: "comptes_indisponibles" }, { status: 500 });
      const batch = data.users ?? [];
      users.push(...batch);
      if (batch.length < 1000) break;
    }

    const schools: Array<{
      id: string;
      name: string;
      slug: string;
      status: string;
    }> = [];

    for (let page = 0; page < 20; page += 1) {
      const { data, error } = await admin.from("schools")
        .select("id,name,slug,status")
        .order("id", { ascending: true })
        .range(page * 1000, page * 1000 + 999);
      if (error) return NextResponse.json({ error: "comptes_indisponibles" }, { status: 500 });
      const batch = data ?? [];
      schools.push(...batch);
      if (batch.length < 1000) break;
    }

    const usersById = new Map(users.map((user) => [user.id, user]));
    const schoolsById = new Map(schools.map((school) => [school.id, school]));
    const accounts = memberships.flatMap((membership) => {
      const user = usersById.get(membership.user_id);
      const school = schoolsById.get(membership.school_id);
      if (!user || !school) return [];
      return [{
        user_id: user.id,
        email: user.email ?? "",
        full_name: typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "",
        email_confirmed_at: user.email_confirmed_at ?? null,
        created_at: user.created_at ?? membership.created_at,
        last_sign_in_at: user.last_sign_in_at ?? null,
        school_id: school.id,
        school_name: school.name,
        school_slug: school.slug,
        school_status: school.status,
        role: membership.role,
        membership_status: membership.status,
        must_change_password: mustChangePassword(user as { app_metadata?: Record<string, unknown> }),
      }];
    }).sort((a, b) =>
      a.school_name.localeCompare(b.school_name, "fr") ||
      a.role.localeCompare(b.role, "fr") ||
      a.email.localeCompare(b.email, "fr")
    );

    const schoolFilter = new URL(request.url).searchParams.get("school_id");
    const visible = schoolFilter
      ? accounts.filter((a) => a.school_id === schoolFilter)
      : accounts;
    return withActorSession(
      NextResponse.json({ accounts: visible }, {
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      }),
      guard.actor,
    );
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}

/**
 * Créer un compte d'école avec mot de passe temporaire (phase 3).
 * Le temporaire est généré ici, retourné une seule fois, jamais
 * journalisé ni stocké en clair. Changement obligatoire à la
 * première connexion (app_metadata must_change_password).
 */
export async function POST(request: NextRequest) {
  const guard = await requirePlatformAccess(request);
  if ("response" in guard) return guard.response;

  const rateLimit = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "platform:accounts:create",
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const input = parseCreateSchoolAccount(payload as Record<string, unknown>);
  if (!input) return NextResponse.json({ error: "champs_invalides" }, { status: 400 });

  try {
    const admin = createSupabaseAdmin();
    const { data: school, error: schoolError } = await admin.from("schools")
      .select("id,name,slug,status,is_demo")
      .eq("id", input.schoolId)
      .maybeSingle();
    if (schoolError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    if (!school) return NextResponse.json({ error: "ecole_introuvable" }, { status: 404 });
    if (school.status !== "active") {
      return NextResponse.json({ error: "ecole_archivee" }, { status: 409 });
    }

    if (input.role === "director" && !input.confirmSecondDirector) {
      const { count, error } = await admin.from("school_memberships")
        .select("id", { count: "exact", head: true })
        .eq("school_id", school.id)
        .eq("role", "director")
        .eq("status", "active");
      if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
      if ((count ?? 0) >= 1) {
        return NextResponse.json({
          error: "directeur_deja_existant",
          warning: "Cette école a déjà un directeur actif. Confirmez pour en créer un deuxième.",
        }, { status: 409 });
      }
    }

    const temporaryPassword = generateTemporaryPassword();
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: input.email,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: input.fullName ? { full_name: input.fullName } : {},
      app_metadata: { [MUST_CHANGE_PASSWORD_KEY]: true },
    });
    if (createError || !created.user) {
      const message = createError?.message ?? "";
      const duplicate = /already|exists|registered/i.test(message);
      return NextResponse.json(
        { error: duplicate ? "email_deja_utilise" : "creation_compte_impossible" },
        { status: duplicate ? 409 : 500 },
      );
    }

    const { error: membershipError } = await admin.from("school_memberships").insert({
      school_id: school.id,
      user_id: created.user.id,
      role: input.role,
      status: "active",
    });
    if (membershipError) {
      // Compte fraîchement créé sans rattachement : le retirer pour ne
      // pas laisser une identité orpheline avec un mot de passe connu.
      await admin.auth.admin.deleteUser(created.user.id).catch(() => {});
      return NextResponse.json({ error: "affectation_impossible" }, { status: 500 });
    }

    const { error: auditError } = await admin.from("audit_logs").insert({
      school_id: school.id,
      actor_id: guard.actor.userId,
      actor_role: guard.actor.role,
      action: "ACCOUNT_CREATE",
      entity_table: "school_memberships",
      entity_id: created.user.id,
      new_data: { email: input.email, role: input.role, temporary_password: true },
      reason: guard.actor.kind === "service" ? "Pont admin Carbone" : null,
    });

    return withActorSession(
      NextResponse.json({
        account: {
          user_id: created.user.id,
          email: input.email,
          full_name: input.fullName,
          role: input.role,
          membership_status: "active",
          school_id: school.id,
          school_name: school.name,
          school_slug: school.slug,
          must_change_password: true,
        },
        temporary_password: temporaryPassword,
        audit_warning: Boolean(auditError),
      }, { status: 201, headers: { "Cache-Control": "private, no-store, max-age=0" } }),
      guard.actor,
    );
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
