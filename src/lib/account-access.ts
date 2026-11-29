import "server-only";

import { createServerSupabase } from "@/lib/auth";
import { accountHomePath } from "@/lib/redirect";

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
  const initialAuth = await supabase.auth.getUser(effectiveToken);
  let user = initialAuth.data?.user ?? null;
  let authError = initialAuth.error;

  if ((authError || !user) && refreshToken) {
    const refreshed = await supabase.auth.refreshSession({ refresh_token: refreshToken });
    if (!refreshed.error && refreshed.data.session && refreshed.data.user) {
      session = {
        access_token: refreshed.data.session.access_token,
        refresh_token: refreshed.data.session.refresh_token,
      };
      effectiveToken = session.access_token;
      supabase = createServerSupabase(effectiveToken);
      user = refreshed.data.user;
      authError = null;
    }
  }
  if (authError || !user) return null;

  const { data: platformRole, error: platformRoleError } = await supabase
    .from("app_user_roles")
    .select("role,is_active")
    .eq("user_id", user.id)
    .maybeSingle();
  if (platformRoleError) return null;

  // DEV is a platform principal. Its access must not depend on tenant tables
  // being migrated or on having a school membership.
  if (platformRole?.is_active === true && platformRole.role === "dev") {
    return {
      user: { id: user.id, email: user.email ?? null },
      role: "dev",
      school: null,
      teacherId: null,
      session,
    };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("school_memberships")
    .select("school_id,role,status,teacher_id")
    .eq("user_id", user.id)
    .maybeSingle();

  // A suspended membership is an explicit revocation, never a legacy admin fallback.
  if (membership && membership.status !== "active") return null;

  // Preserve legacy ADMIN access only when the tenant membership table is
  // not yet installed. A transient Data API/permission error must fail closed.
  if (membershipError) {
    const missingMembershipTable = membershipError.code === "PGRST205" || membershipError.code === "42P01";
    if (missingMembershipTable && platformRole?.is_active === true && platformRole.role === "admin") {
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

  if (!membership) {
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

  if (!["director", "admin", "accountant", "registrar", "teacher"].includes(membership.role)) {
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
  return accountHomePath(account.role, account.school?.slug ?? null);
}
