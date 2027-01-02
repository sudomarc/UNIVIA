import "server-only";

import { createServerSupabase } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { resolveTenantRole, type SchoolRole } from "@/lib/school-permissions";

export type SchoolAccess = {
  supabase: ReturnType<typeof createServerSupabase>;
  userId: string;
  email: string | null;
  school: { id: string; name: string; slug: string; status: string; is_demo: boolean };
  role: SchoolRole;
  teacherId: string | null;
  session?: { access_token: string; refresh_token: string };
};

export async function resolveSchoolAccess(
  accessToken: string | null | undefined,
  slug: string,
  refreshToken?: string | null
): Promise<
  | { ok: true; access: SchoolAccess }
  | { ok: false; status: 401 | 403 | 404; error: string }
> {
  if (!accessToken || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return { ok: false, status: accessToken ? 404 : 401, error: accessToken ? "etablissement_introuvable" : "session_requise" };
  }

  const account = await resolveSignedInAccount(accessToken, refreshToken);
  if (!account) return { ok: false, status: 401, error: "session_invalide" };
  if (account.mustChangePassword) {
    return { ok: false, status: 403, error: "mot_de_passe_temporaire_a_changer" };
  }

  const role = resolveTenantRole(account.role, account.school?.slug ?? null, slug);
  if (!role) return { ok: false, status: 403, error: "acces_etablissement_refuse" };

  const school = account.school;
  if (!school || school.slug !== slug || school.status !== "active") {
    return { ok: false, status: 404, error: "etablissement_introuvable" };
  }
  const supabase = createServerSupabase(account.session?.access_token ?? accessToken);

  return {
    ok: true,
    access: {
      supabase,
      userId: account.user.id,
      email: account.user.email,
      school,
      role,
      teacherId: account.teacherId,
      session: account.session,
    },
  };
}
