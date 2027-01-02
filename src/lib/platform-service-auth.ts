import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccount, type SignedInAccount } from "@/lib/account-access";
import {
  SERVICE_ACTOR_ROLE,
  isServiceScopeAllowed,
  isValidServiceToken,
} from "@/lib/platform-service-token";

export { SERVICE_ACTOR_ROLE, isServiceScopeAllowed, isValidServiceToken };

/**
 * Pont de service admin Carbone <-> UNIVIA (phase 1 symbiose, 2027-01-01).
 *
 * Le dashboard admin Carbone (Worker Cloudflare, serveur uniquement) appelle
 * l'API plateforme UNIVIA avec un jeton de service Bearer comparé en temps
 * constant au secret serveur UNIVIA_ADMIN_SERVICE_TOKEN. Le jeton n'ouvre
 * QUE les routes plateforme explicitement listées ci-dessous ; toute autre
 * route continue d'exiger une session utilisateur normale. Sans variable
 * d'environnement configurée, le pont est inactif (aucun jeton accepté).
 */

export type PlatformActor =
  | { kind: "service"; role: typeof SERVICE_ACTOR_ROLE; userId: null; account: null }
  | { kind: "dev"; role: "dev"; userId: string; account: SignedInAccount };

/**
 * Garde des routes plateforme : jeton de service (dans son périmètre)
 * OU session utilisateur rôle dev, comme avant. Un jeton de service
 * présenté hors périmètre est refusé sans retomber sur la session.
 */
export async function requirePlatformAccess(
  request: NextRequest,
): Promise<{ actor: PlatformActor } | { response: NextResponse }> {
  const authorization = request.headers.get("authorization");
  const expected = process.env.UNIVIA_ADMIN_SERVICE_TOKEN;
  if (authorization && /^Bearer\s+/i.test(authorization)) {
    const pathname = new URL(request.url).pathname;
    if (!isServiceScopeAllowed(request.method, pathname)) {
      return {
        response: NextResponse.json({ error: "jeton_service_hors_perimetre" }, { status: 403 }),
      };
    }
    if (!isValidServiceToken(authorization, expected)) {
      return {
        response: NextResponse.json({ error: "jeton_service_invalide" }, { status: 401 }),
      };
    }
    return {
      actor: { kind: "service", role: SERVICE_ACTOR_ROLE, userId: null, account: null },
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
  return { actor: { kind: "dev", role: "dev", userId: account.user.id, account } };
}

/** Applique les cookies de session rafraîchis quand l'acteur est un dev. */
export function withActorSession(response: NextResponse, actor: PlatformActor): NextResponse {
  if (actor.kind === "dev" && actor.account.session) {
    setSessionCookies(response, actor.account.session);
  }
  return response;
}
