/**
 * Gestion des erreurs Supabase Auth liées à la protection contre les
 * mots de passe compromis (HaveIBeenPwned / "Leaked Password Protection").
 *
 * Quand cette protection est activée dans Supabase Auth, toute tentative de
 * création ou de changement de mot de passe avec un mot de passe présent dans
 * les listes de fuites publiques est refusée. Supabase retourne alors une
 * erreur dont le code est généralement `weak_password` et dont le message
 * mentionne que le mot de passe est compromis / trop faible / découvert dans
 * une fuite de données.
 *
 * Ce module ne communique jamais le mot de passe ni aucun secret : il se
 * contente de traduire le code d'erreur de Supabase en un message utilisateur
 * en français, sans jamais exposer le mot de passe tenté.
 */

export type SupabaseAuthError = {
  code?: string | null;
  message?: string | null;
  status?: number | null;
  [key: string]: unknown;
};

/** Codes d'erreur Supabase Auth pouvant signaler un mot de passe compromis. */
const LEAKED_PASSWORD_ERROR_CODES = new Set([
  "weak_password",
  "password_leaked",
  "leaked_password",
  "compromised_password",
]);

/**
 * Détermine si une erreur Supabase Auth indique un mot de passe compromis
 * (HaveIBeenPwned). La détection repose sur le code d'erreur et, en repli,
 * sur le libellé du message, sans jamais lire ni exposer le mot de passe.
 */
export function isLeakedPasswordError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as SupabaseAuthError;

  if (err.code && typeof err.code === "string" && LEAKED_PASSWORD_ERROR_CODES.has(err.code)) {
    return true;
  }

  const message = (err.message ?? "").toLowerCase();
  const status = err.status ?? err.statusCode;
  // Un code HTTP 422/400 avec un libellé évoquant une fuite ou un mot de passe
  // compromis est un signal supplémentaire, jamais suffisant seul.
  const leakedKeywords = ["leaked", "compromised", "breach", "pwned", "trouvé dans une fuite", "déjà compromis"];
  if (
    (status === 400 || status === 422) &&
    leakedKeywords.some((keyword) => message.includes(keyword))
  ) {
    return true;
  }

  return false;
}

/**
 * Retourne un message utilisateur en français pour une erreur de mot de passe
 * compromis. Ne contient jamais le mot de passe ni aucun identifiant utilisateur.
 */
export function leakedPasswordUserMessage(): string {
  return (
    "Ce mot de passe a déjà été découvert dans une fuite de données publique " +
    "et ne peut pas être utilisé. Veuillez en choisir un autre, n'ayant pas " +
    "été exposé sur un autre service."
  );
}

/**
 * Transforme une erreur Supabase Auth en un objet d'erreur lisible côté client.
 * Retourne `null` si l'erreur n'est pas une erreur de mot de passe compromis,
 * laissant l'appelant gérer les autres cas (identifiants invalides, etc.).
 *
 * L'appelant reste responsable de ne jamais logger le mot de passe en clair.
 */
export function classifyAuthError(error: unknown): { leakedPassword: boolean } | null {
  if (!isLeakedPasswordError(error)) return null;
  return { leakedPassword: true };
}
