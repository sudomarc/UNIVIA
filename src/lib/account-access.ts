import "server-only";

import { createServerSupabase } from "@/lib/auth";

export type SignedInRole = "admin" | "dev" | "director" | "accountant" | "registrar" | "teacher";
export type SignedInAccount = {
  user: { id: string; email: string | null };
  role: SignedInRole;
  school: { id: string; name: string; slug: string } | null;
  teacherId: string | null;
  session?: { access_token: string; refresh_token: string };
};

export async function resolveSignedInAccount(
  accessToken: string,
  refreshToken?: string | null
): Promise<SignedInAccount | null> {
  let effectiveToken = accessToken;
  let session: SignedInAccount["session"];
  let supabase = createServerSupabase(effectiveToken);
  let { data: authData, error: authError } = await supabase.auth.getUser(effectiveToken);

  if ((authError || !authData.user) && refreshToken) {
    const refreshed = await supabase.auth.refreshSession({ refresh_token: refreshToken });
    if (!refreshed.error && refreshed.data.session && refreshed.data.user) {
      session = {
        access_token: refreshed.data.session.access_token,
        refresh_token: refreshed.data.session.refresh_token,
      };
      effectiveToken = session.access_token;
      supabase = createServerSupabase(effectiveToken);
      authData = { user: refreshed.data.user } as typeof authData;
      authError = null;
    }
  }

  if (authError || !authData.user) return null;
  const user = authData.user;

  const [{ data: platformRole, error: platformRoleError }, { data: membership, error: membershipError }] = await Promise.all([
    supabase.from("app_user_roles").select("role,is_active").eq("user_id", user.id).maybeSingle(),
    supabase.from("school_memberships").select("school_id,role,status,teacher_id").eq("user_id", user.id).eq("status", "active").maybeSingle(),
  ]);
  if (platformRoleError || membershipError) return null;

  if (platformRole?.is_active === true && platformRole.role === "dev") {
    return {
      user: { id: user.id, email: user.email ?? null },
      role: "dev",
      school: null,
      teacherId: null,
      session,
    };
  }

  if (!membership || !["director", "admin", "accountant", "registrar", "teacher"].includes(membership.role)) {
    if (platformRole?.is_active === true && platformRole.role === "admin") {
      return {
        user: { id: user.id, email: user.email ?? null },
        role: "admin",
        school: null,
        teacherId: null,
        session,
      };
    }
    return null;
  }

  const { data: school, error: schoolError } = await supabase.from("schools")
    .select("id,name,slug")
    .eq("id", membership.school_id)
    .eq("status", "active")
    .maybeSingle();
  if (schoolError || !school) return null;

  return {
    user: { id: user.id, email: user.email ?? null },
    role: membership.role as SignedInRole,
    school,
    teacherId: membership.teacher_id ?? null,
    session,
  };
}

export function accountHome(account: SignedInAccount): string {
  return account.school ? `/${account.school.slug}` : "/dashboard";
}
