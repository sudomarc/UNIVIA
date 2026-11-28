import "server-only";

import { createServerSupabase } from "@/lib/auth";

export type SignedInRole = "admin" | "dev" | "director" | "accountant" | "registrar" | "teacher";
export type SignedInAccount = {
  user: { id: string; email: string | null };
  role: SignedInRole;
  school: { id: string; name: string; slug: string } | null;
};

export async function resolveSignedInAccount(accessToken: string): Promise<SignedInAccount | null> {
  const supabase = createServerSupabase(accessToken);
  const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
  if (authError || !authData.user) return null;

  const user = authData.user;
  const [{ data: platformRole, error: platformRoleError }, { data: membership, error: membershipError }] = await Promise.all([
    supabase.from("app_user_roles").select("role,is_active").eq("user_id", user.id).maybeSingle(),
    supabase.from("school_memberships").select("school_id,role,status").eq("user_id", user.id).eq("status", "active").maybeSingle(),
  ]);
  if (platformRoleError || membershipError) return null;

  if (platformRole?.is_active === true && (platformRole.role === "dev" || platformRole.role === "admin")) {
    return {
      user: { id: user.id, email: user.email ?? null },
      role: platformRole.role,
      school: null,
    };
  }

  if (!membership) return null;
  if (!["director", "admin", "accountant", "registrar", "teacher"].includes(membership.role)) return null;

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
  };
}

export function accountHome(account: SignedInAccount): string {
  return account.school ? `/${account.school.slug}` : "/dashboard";
}
