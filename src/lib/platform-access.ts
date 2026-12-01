import "server-only";

import { resolveSignedInAccount } from "@/lib/account-access";

export type PlatformDevAccess = {
  user: { id: string; email: string | null; role: "dev" };
  session?: { access_token: string; refresh_token: string };
};

/** Platform-only guard. It never grants access to an establishment context. */
export async function requirePlatformDev(
  accessToken?: string | null,
  refreshToken?: string | null
): Promise<
  | { ok: true; access: PlatformDevAccess }
  | { ok: false; status: 401 | 403; error: string }
> {
  if (!accessToken) return { ok: false, status: 401, error: "session_requise" };

  const account = await resolveSignedInAccount(accessToken, refreshToken);
  if (!account) return { ok: false, status: 401, error: "session_invalide" };
  if (account.role !== "dev") return { ok: false, status: 403, error: "role_dev_requis" };

  return {
    ok: true,
    access: {
      user: { ...account.user, role: "dev" },
      session: account.session,
    },
  };
}
