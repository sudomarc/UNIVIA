export type ScannerIdentity = { userId: string; schoolSlug: string };

const USER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SCHOOL_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseScannerIdentity(value: unknown): ScannerIdentity | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as { userId?: unknown; schoolSlug?: unknown };
  if (
    typeof candidate.userId !== "string" ||
    !USER_ID_PATTERN.test(candidate.userId) ||
    typeof candidate.schoolSlug !== "string" ||
    !SCHOOL_SLUG_PATTERN.test(candidate.schoolSlug)
  ) {
    return null;
  }

  return { userId: candidate.userId, schoolSlug: candidate.schoolSlug };
}

export function parseCachedScannerIdentity(
  serialized: string | null,
  currentUserId: string
): ScannerIdentity | null {
  if (!USER_ID_PATTERN.test(currentUserId) || !serialized) return null;

  try {
    const identity = parseScannerIdentity(JSON.parse(serialized) as unknown);
    if (!identity || identity.userId.toLowerCase() !== currentUserId.toLowerCase()) return null;
    return identity;
  } catch {
    return null;
  }
}

export function canUseCachedScannerIdentity(reason: unknown): boolean {
  return reason === "school_context_unavailable";
}

export async function resolveScannerIdentityForQueue(
  currentUserId: string,
  resolveOnline: () => Promise<ScannerIdentity | null>,
  loadCached: (userId: string) => Promise<ScannerIdentity | null>
): Promise<ScannerIdentity | null> {
  try {
    const onlineIdentity = parseScannerIdentity(await resolveOnline());
    if (!onlineIdentity || onlineIdentity.userId.toLowerCase() !== currentUserId.toLowerCase()) {
      return null;
    }
    return onlineIdentity;
  } catch (error) {
    const reason = error instanceof Error ? error.message : error;
    if (!canUseCachedScannerIdentity(reason)) return null;

    try {
      const cachedIdentity = parseScannerIdentity(await loadCached(currentUserId));
      if (!cachedIdentity || cachedIdentity.userId.toLowerCase() !== currentUserId.toLowerCase()) {
        return null;
      }
      return cachedIdentity;
    } catch {
      return null;
    }
  }
}
