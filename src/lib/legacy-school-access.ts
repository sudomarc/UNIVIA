import "server-only";

import { createServerSupabase, REFRESH_COOKIE, requestAccessToken } from "@/lib/auth";
import { resolveSignedInAccountWithStatus } from "@/lib/account-access";
import { EntitlementError, requireModuleAccess } from "@/lib/entitlements";
import {
  isSchoolRole,
  roleCanAccess,
  type SchoolCapability,
  type SchoolRole,
} from "@/lib/school-permissions";

type RequestLike = {
  method?: string;
  headers: { get(name: string): string | null };
  cookies: { get(name: string): { value: string } | undefined };
};

export type LegacySchoolCapability = Extract<
  SchoolCapability,
  "student_finance_read" | "finance_write"
>;

export async function resolveLegacySchoolCapability(
  request: RequestLike,
  capability: LegacySchoolCapability
): Promise<
  | {
      ok: true;
      access: {
        schoolId: string;
        role: SchoolRole;
        supabase: ReturnType<typeof createServerSupabase>;
        session?: { access_token: string; refresh_token: string };
      };
    }
  | { ok: false; status: 401 | 403 | 503; error: string }
> {
  const accessToken = requestAccessToken(request);
  if (!accessToken) return { ok: false, status: 401, error: "session_requise" };

  const resolution = await resolveSignedInAccountWithStatus(
    accessToken,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  const account = resolution.account;
  if (!account) return { ok: false, status: 401, error: "session_invalide" };
  if (!account.school) return { ok: false, status: 403, error: "acces_etablissement_refuse" };
  if (!isSchoolRole(account.role) || !roleCanAccess(account.role, capability)) {
    return { ok: false, status: 403, error: "permission_finance_requise" };
  }

  try {
    await requireModuleAccess(account.session?.access_token ?? accessToken, {
      requiredModule: "finance",
      requiredCapability: capability,
      expectedSchoolId: account.school.id,
      allowGracePeriod: true,
    });
  } catch (error) {
    if (error instanceof EntitlementError) {
      return { ok: false, status: error.status as 401 | 403 | 503, error: error.message };
    }
    return { ok: false, status: 503, error: "verification_entitlements_echouee" };
  }

  return {
    ok: true,
    access: {
      schoolId: account.school.id,
      role: account.role,
      supabase: createServerSupabase(account.session?.access_token ?? accessToken),
      session: account.session,
    },
  };
}
