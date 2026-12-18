/**
 * Cache mémoire court pour les listes métier (#551, latence par clic).
 *
 * Retour sur un écran déjà vu : les données s'affichent immédiatement
 * depuis le cache, puis la requête réseau revalide en arrière-plan
 * (stale-while-revalidate). TTL court pour ne jamais montrer une donnée
 * périmée durablement ; aucune donnée n'est persistée (mémoire de l'onglet).
 */

const TTL_MS = 30_000;

type Entry = { at: number; value: unknown };

const store = new Map<string, Entry>();

export function readListCache<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > TTL_MS) {
    store.delete(key);
    return null;
  }
  return entry.value as T;
}

export function writeListCache<T>(key: string, value: T): void {
  store.set(key, { at: Date.now(), value });
}

export function invalidateListCache(prefix: string): void {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}
