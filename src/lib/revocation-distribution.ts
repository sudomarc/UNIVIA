import {
  UNIVIA_LICENSE_PUBLIC_KEYS_B64URL,
  verifyRevocationListToken,
  type VerifiedRevocationList,
} from "./desktop-onboarding.ts";

/**
 * Distribution serveur de la liste signée de révocation (#646).
 *
 * Source officielle : la variable serveur `UNIVIA_REVOCATION_LIST_TOKEN`
 * (jamais `NEXT_PUBLIC_*`), publiée par l'administration Carbone qui seule
 * détient la clé privée Ed25519. Ce module ne connaît que la clé publique :
 * il revérifie signature, séquence, dates et expiration avant de servir.
 * Une liste absente, invalide ou expirée n'est jamais servie (503 côté
 * route) plutôt qu'une liste vide qui laisserait passer une licence révoquée.
 * Procédure de publication/rotation : docs/REVOCATION_LIST.md.
 */
export type RevocationDistribution =
  | { ok: true; list: VerifiedRevocationList }
  | { ok: false; error: "not_configured" | "invalid" | "expired" };

export async function configuredRevocationList(
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date()
): Promise<RevocationDistribution> {
  const token = env.UNIVIA_REVOCATION_LIST_TOKEN?.trim();
  if (!token) return { ok: false, error: "not_configured" };
  const verified = await verifyRevocationListToken(
    token,
    UNIVIA_LICENSE_PUBLIC_KEYS_B64URL,
    { now }
  );
  if (!verified.ok) {
    return {
      ok: false,
      error: verified.error === "revocation_expired" ? "expired" : "invalid",
    };
  }
  return { ok: true, list: verified.list };
}
