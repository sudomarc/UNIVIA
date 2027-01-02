import "server-only";

import { createServerSupabase } from "@/lib/auth";
import { accountHomePath } from "@/lib/redirect";
import { resolveSchoolMembership } from "@/lib/school-membership-policy";
import { mustChangePassword } from "@/lib/platform-school-accounts";

export type SignedInRole = "admin" | "dev" | "director" | "accountant" | "registrar" | "teacher" | "admissions" | "attendance_agent" | "student";
export type SignedInAccount = {
  user: { id: string; email: string | null };
  role: SignedInRole;
  school: { id: string; name: string; slug: string; status: string; is_demo: boolean } | null;
  teacherId: string | null;
  studentId?: string | null;
  /** Mot de passe temporaire à changer avant tout accès école (phase 3). */
  mustChangePassword?: boolean;
  session?: { access_token: string; refresh_token: string };
};

export type SignedInAccountResolution = {
  account: SignedInAccount | null;
  invalidSession: boolean;
};

function isInvalidAuthFailure(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("status" in error)) return false;
  const status = error.status;
  return typeof status === "number" && [400, 401, 403].includes(status);
}

export async function resolveSignedInAccountWithStatus(
  accessToken: string,
  refreshToken?: string | null
): Promise<SignedInAccountResolution> {
  let effectiveToken = accessToken;
  let session: SignedInAccount["session"];
  let supabase = createServerSupabase(effectiveToken);
  const initialAuth = await supabase.auth.getUser(effectiveToken);
  let user = initialAuth.data?.user ?? null;
  let authError = initialAuth.error;
  let invalidSession = false;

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
    } else {
      invalidSession = isInvalidAuthFailure(refreshed.error);
    }
  }
  if (authError || !user) {
    return {
      account: null,
      invalidSession: refreshToken ? invalidSession : isInvalidAuthFailure(authError),
    };
  }

  // These independent authorization reads can run concurrently after the
  // Auth identity has been verified. Keep both results fail-closed below.
  const [platformRoleResult, membershipResult] = await Promise.all([
    supabase
      .from("app_user_roles")
      .select("role,is_active")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("school_memberships")
      .select("school_id,role,status")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);
  const { data: platformRole, error: platformRoleError } = platformRoleResult;
  const { data: membershipData, error: membershipError } = membershipResult;
  if (platformRoleError) return { account: null, invalidSession: false };

  const resolution = resolveSchoolMembership({
    platformRole: platformRole?.role ?? null,
    platformRoleActive: platformRole?.is_active === true,
    membership: membershipData ?? null,
    membershipErrorCode: membershipError?.code ?? null,
  });

  // DEV remains a platform principal and never receives a school membership.
  if (resolution.kind === "platform_dev") {
    return {
      account: {
        user: { id: user.id, email: user.email ?? null },
        role: "dev",
        school: null,
        teacherId: null,
        session,
      },
      invalidSession: false,
    };
  }

  // Legacy ADMIN access is allowed only while the membership table is absent.
  if (resolution.kind === "legacy_admin") {
    return {
      account: {
        user: { id: user.id, email: user.email ?? null },
        role: "admin",
        school: null,
        teacherId: null,
        session,
      },
      invalidSession: false,
    };
  }

  if (resolution.kind !== "school_member") {
    // Student accounts have no school_memberships row: identity comes from
    // the active account↔student link created by the institution (#203).
    // RLS only exposes the caller's own active link. The "student" role is
    // deliberately absent from SchoolRole, so every staff route resolved
    // through resolveSchoolAccess stays closed to it.
    const { data: link, error: linkError } = await supabase
      .from("student_account_links")
      .select("school_id,student_id,status")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();
    if (linkError || !link) return { account: null, invalidSession: false };

    const { data: studentSchool, error: studentSchoolError } = await supabase
      .from("schools")
      .select("id,name,slug,status,is_demo")
      .eq("id", link.school_id)
      .eq("status", "active")
      .maybeSingle();
    if (studentSchoolError || !studentSchool) {
      return { account: null, invalidSession: false };
    }

    return {
      account: {
        user: { id: user.id, email: user.email ?? null },
        role: "student",
        school: studentSchool,
        teacherId: null,
        studentId: link.student_id,
        session,
      },
      invalidSession: false,
    };
  }
  const membership = resolution.membership;

  const { data: school, error: schoolError } = await supabase.from("schools")
    .select("id,name,slug,status,is_demo")
    .eq("id", membership.school_id)
    .eq("status", "active")
    .maybeSingle();
  if (schoolError || !school) return { account: null, invalidSession: false };

  return {
    account: {
      user: { id: user.id, email: user.email ?? null },
      role: membership.role as SignedInRole,
      mustChangePassword: mustChangePassword(user),
      school,
      // school_memberships has no teacher_id column in the deployed schema.
      // Teacher-to-account linkage must be modeled separately before populating this.
      teacherId: null,
      session,
    },
    invalidSession: false,
  };
}

export async function resolveSignedInAccount(
  accessToken: string,
  refreshToken?: string | null
): Promise<SignedInAccount | null> {
  return (await resolveSignedInAccountWithStatus(accessToken, refreshToken)).account;
}

export function accountHome(account: SignedInAccount): string {
  return accountHomePath(account.role, account.school?.slug ?? null);
}
