import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { isServiceTokenValid } from "@/lib/service-token";

export type PlatformApiActor =
  | {
      kind: "service";
      id: null;
      role: "service:carbone-admin";
    }
  | {
      kind: "developer";
      id: string;
      role: "dev";
      session?: { access_token: string; refresh_token: string };
    };

export type PlatformApiGuard =
  | { actor: PlatformApiActor }
  | { response: ReturnType<typeof NextResponse.json> };

/**
 * Platform school/account bridge. A configured server-side service token is
 * accepted alongside the existing DEV session; school roles never qualify.
 */
export async function requirePlatformApiActor(request: NextRequest): Promise<PlatformApiGuard> {
  if (isServiceTokenValid(request)) {
    return {
      actor: {
        kind: "service",
        id: null,
        role: "service:carbone-admin",
      },
    };
  }

  const account = await resolveSignedInAccount(
    requestAccessToken(request) ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value,
  );
  if (!account) {
    return { response: NextResponse.json({ error: "session_invalide" }, { status: 401 }) };
  }
  if (account.role !== "dev") {
    return { response: NextResponse.json({ error: "role_dev_requis" }, { status: 403 }) };
  }

  return {
    actor: {
      kind: "developer",
      id: account.user.id,
      role: "dev",
      session: account.session,
    },
  };
}
