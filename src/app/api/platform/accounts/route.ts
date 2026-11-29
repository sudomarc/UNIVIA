
import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

async function requireDeveloper(request: NextRequest) {
  const account = await resolveSignedInAccount(
    requestAccessToken(request) ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!account) return { response: NextResponse.json({ error: "session_invalide" }, { status: 401 }) };
  if (account.role !== "dev") {
    return { response: NextResponse.json({ error: "role_dev_requis" }, { status: 403 }) };
  }
  return { account };
}

export async function GET(request: NextRequest) {
  const guard = await requireDeveloper(request);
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
      }];
    }).sort((a, b) =>
      a.school_name.localeCompare(b.school_name, "fr") ||
      a.role.localeCompare(b.role, "fr") ||
      a.email.localeCompare(b.email, "fr")
    );

    const response = NextResponse.json({ accounts }, {
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
    if (guard.account.session) setSessionCookies(response, guard.account.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
