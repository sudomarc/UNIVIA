/**
 * Complete a local logout even if the remote/session sign-out request fails.
 * Purge errors are intentionally propagated so callers can report that local
 * data removal could not be confirmed.
 */
export async function logoutAndPurge(
  signOut: () => Promise<unknown>,
  purgeLocalData: () => Promise<void>
): Promise<void> {
  try {
    await signOut();
  } catch {
    // Keep logout best-effort, but never let this skip the local purge.
  }

  await purgeLocalData();
}

/**
 * End an expired session without purging local data: queued scans stay
 * retryable after the agent signs in again. Only an explicit, confirmed
 * logout (logoutAndPurge) destroys the local queue.
 */
export async function expireSessionWithoutPurge(
  signOut: () => Promise<unknown>
): Promise<void> {
  try {
    await signOut();
  } catch {
    // The session is already unusable; local data must survive for retry.
  }
}
