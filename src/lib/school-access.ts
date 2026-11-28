import "server-only";

import { createServerSupabase } from "@/lib/auth";

export type SchoolRole = "director" | "admin" | "accountant" | "registrar" | "teacher";
export type SchoolAccess = {
  supabase: ReturnType<typeof createServerSupabase>;
  userId: string;
  email: string | null;
  school: { id: string; name: string; slug: string; status: string; is_demo: boolean };
  role: "dev" | SchoolRole;
  teacherId: string | null;
};

export async function resolveSchoolAccess(accessToken: string | null | undefined, slug: string): Promise<
  | { ok: true; access: SchoolAccess }
  | { ok: false; status: 401 | 403 | 404; error: string }
> {
  if (!accessToken || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return { ok: false, status: accessToken ? 404 : 401, error: accessToken ? "etablissement_introuvable" : "session_requise" };
  }

  const supabase = createServerSupabase(accessToken);
  const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
  const user = authData.user;
  if (authError || !user) return { ok: false, status: 401, error: "session_invalide" };

  const [{ data: roleRow }, { data: school }] = await Promise.all([
    supabase.from("app_user_roles").select("role,is_active").eq("user_id", user.id).maybeSingle(),
    supabase.from("schools").select("id,name,slug,status,is_demo").eq("slug", slug).eq("status", "active").maybeSingle(),
  ]);
  if (!school) return { ok: false, status: 404, error: "etablissement_introuvable" };

  const isDev = roleRow?.role === "dev" && roleRow.is_active === true;
  if (isDev) {
    return { ok: true, access: { supabase, userId: user.id, email: user.email ?? null, school, role: "dev", teacherId: null } };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("school_memberships")
    .select("role,status,teacher_id")
    .eq("user_id", user.id)
    .eq("school_id", school.id)
    .eq("status", "active")
    .maybeSingle();

  if (membershipError || !membership) return { ok: false, status: 403, error: "acces_etablissement_refuse" };
  const role = membership.role as SchoolRole;
  if (!["director", "admin", "accountant", "registrar", "teacher"].includes(role)) {
    return { ok: false, status: 403, error: "role_invalide" };
  }

  return {
    ok: true,
    access: {
      supabase,
      userId: user.id,
      email: user.email ?? null,
      school,
      role,
      teacherId: membership.teacher_id ?? null,
    },
  };
}

export function roleCanAccess(
  role: SchoolAccess["role"],
  capability: "platform" | "school_read" | "academic_write" | "finance_read" | "finance_write" | "teacher_workspace"
): boolean {
  const grants: Record<SchoolAccess["role"], readonly string[]> = {
    dev: ["platform", "school_read", "academic_write", "finance_read", "finance_write", "teacher_workspace"],
    director: ["school_read", "academic_write", "finance_read", "finance_write"],
    admin: ["school_read", "academic_write", "finance_read", "finance_write"],
    accountant: ["school_read", "finance_read", "finance_write"],
    registrar: ["school_read", "academic_write", "finance_read"],
    teacher: ["school_read", "teacher_workspace"],
  };
  return grants[role].includes(capability);
}
