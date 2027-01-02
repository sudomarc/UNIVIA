import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Logique pure du pont de service admin Carbone (testable sans Next).
 * Voir platform-service-auth.ts pour la garde de routes.
 */

export const SERVICE_ACTOR_ROLE = "service:carbone-admin";

/** Routes plateforme ouvertes au jeton de service, par méthode. */
const SERVICE_SCOPE: ReadonlyArray<{ method: string; pattern: RegExp }> = [
  { method: "GET", pattern: /^\/api\/platform\/schools$/ },
  { method: "POST", pattern: /^\/api\/platform\/schools$/ },
  { method: "PATCH", pattern: /^\/api\/platform\/schools\/[^/]+$/ },
  { method: "GET", pattern: /^\/api\/platform\/accounts$/ },
  { method: "POST", pattern: /^\/api\/platform\/accounts$/ },
  { method: "PATCH", pattern: /^\/api\/platform\/accounts\/[^/]+$/ },
];

export function isServiceScopeAllowed(method: string, pathname: string): boolean {
  return SERVICE_SCOPE.some(
    (entry) => entry.method === method.toUpperCase() && entry.pattern.test(pathname),
  );
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Comparaison en temps constant via empreintes SHA-256 (longueur fixe),
 * pour ne fuiter ni la longueur ni le préfixe du secret. Sans secret
 * configuré (ou trop court), aucun jeton n'est accepté : pont inactif.
 */
export function isValidServiceToken(
  authorizationHeader: string | null,
  expectedToken: string | undefined,
): boolean {
  if (!expectedToken || expectedToken.length < 32) return false;
  if (!authorizationHeader) return false;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) return false;
  const provided = match[1].trim();
  if (!provided) return false;
  return timingSafeEqual(digest(provided), digest(expectedToken));
}
