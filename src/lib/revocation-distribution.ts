import {
  UNIVIA_LICENSE_PUBLIC_KEYS_B64URL,
  verifyRevocationListToken,
  type VerifiedRevocationList,
} from "./desktop-onboarding.ts";

/**
 * Distribution serveur de la liste signée de révocation (#646).
 *
 * Source de vérité : l'administration Carbone, seule détentrice de la clé
 * privée Ed25519 et du registre des révocations. Elle signe la liste à la
 * demande sur GET /api/licence/revocation-list (jeton public UNIVIA-REV1).
 * Ce module ne connaît que la clé publique : il revérifie signature,
 * séquence, dates et expiration avant de servir, quelle que soit la source.
 *
 * Ordre : 1) variable serveur `UNIVIA_REVOCATION_LIST_TOKEN` si elle est
 * posée et valide (publication manuelle historique) ; 2) sinon récupération
 * de la liste signée auprès de l'administration Carbone
 * (`UNIVIA_REVOCATION_LIST_URL` pour surcharger, HTTPS obligatoire).
 * Sans liste fraîche vérifiable : jamais de liste vide silencieuse, la
 * route répond 503 et l'activation est refusée explicitement.
 * Procédure de publication/rotation : docs/REVOCATION_LIST.md.
 */
export const DEFAULT_REVOCATION_LIST_URL =
  "https://admin.carbone-tech.online/api/licence/revocation-list";

export type RevocationDistribution =
  | { ok: true; list: VerifiedRevocationList }
  | { ok: false; error: "not_configured" | "invalid" | "expired" | "unreachable" };

export type RevocationDistributionOptions = {
  fetcher?: typeof fetch;
  publicKeys?: string | string[];
  timeoutMs?: number;
};

export async function configuredRevocationList(
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
  options: RevocationDistributionOptions = {}
): Promise<RevocationDistribution> {
  const publicKeys = options.publicKeys ?? UNIVIA_LICENSE_PUBLIC_KEYS_B64URL;
  const token = env.UNIVIA_REVOCATION_LIST_TOKEN?.trim();
  if (token) {
    const verified = await verifyRevocationListToken(token, publicKeys, { now });
    if (verified.ok) return { ok: true, list: verified.list };
    // Variable posée mais invalide/expirée : on tente la source admin
    // plutôt que de bloquer toutes les activations sur une liste périmée.
  }
  const url = env.UNIVIA_REVOCATION_LIST_URL?.trim() || DEFAULT_REVOCATION_LIST_URL;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: "not_configured" };
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    return { ok: false, error: "not_configured" };
  }
  const fetcher = options.fetcher ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 5000);
  let remoteToken: unknown;
  try {
    const response = await fetcher(parsed.toString(), {
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false, error: "unreachable" };
    const body = (await response.json()) as { token?: unknown } | null;
    remoteToken = body?.token;
  } catch {
    return { ok: false, error: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
  if (typeof remoteToken !== "string" || !remoteToken) {
    return { ok: false, error: "invalid" };
  }
  const verified = await verifyRevocationListToken(remoteToken, publicKeys, { now });
  if (!verified.ok) {
    return {
      ok: false,
      error: verified.error === "revocation_expired" ? "expired" : "invalid",
    };
  }
  return { ok: true, list: verified.list };
}

/**
 * Double vérification en ligne auprès du registre Carbone (bug 2027-01-02 :
 * une licence révoquée puis supprimée avec son école avait perdu son
 * identifiant et passait au setup, absente de la liste signée).
 * Le registre admin connaît chaque licence émise et chaque révocation
 * permanente : licence inconnue ou révoquée = refusée. Le setup exige
 * déjà une liste de révocation fraîche en ligne, donc l'indisponibilité
 * du registre refuse aussi, explicitement, jamais en silence.
 */
export const DEFAULT_LICENCE_VERIFY_URL =
  "https://admin.carbone-tech.online/api/licence/verify";

export type LicenceOnlineCheck =
  | { ok: true; state: string }
  | { ok: false; error: "revoked" | "unknown" | "refused" | "unreachable" };

export async function verifyLicenceOnline(
  licenseToken: string,
  env: Record<string, string | undefined> = process.env,
  options: RevocationDistributionOptions = {}
): Promise<LicenceOnlineCheck> {
  const url = env.UNIVIA_LICENCE_VERIFY_URL?.trim() || DEFAULT_LICENCE_VERIFY_URL;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: "unreachable" };
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    return { ok: false, error: "unreachable" };
  }
  const fetcher = options.fetcher ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 5000);
  try {
    const response = await fetcher(parsed.toString(), {
      method: "POST",
      headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ code: licenseToken }),
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    const body = (await response.json().catch(() => null)) as
      | { ok?: unknown; state?: unknown }
      | null;
    if (response.ok && body?.ok === true) {
      return { ok: true, state: typeof body.state === "string" ? body.state : "active" };
    }
    if (body?.state === "revoquee") return { ok: false, error: "revoked" };
    if (body?.state === "inconnue") return { ok: false, error: "unknown" };
    if (response.status === 403 || response.status === 400) {
      return { ok: false, error: "refused" };
    }
    return { ok: false, error: "unreachable" };
  } catch {
    return { ok: false, error: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}
