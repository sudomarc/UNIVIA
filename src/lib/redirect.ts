/**
 * Cible de redirection sûre après connexion (paramètre next).
 * N'accepte qu'un chemin interne et rejette les URL externes.
 */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/dashboard";
  }
  return value;
}

/** Destination par défaut selon le rôle vérifié côté serveur. */
export function accountHomePath(role: string, schoolSlug: string | null): string {
  if (role === "dev") return "/platform/schools";
  if (role === "admissions" && schoolSlug) return `/${schoolSlug}/admissions`;
  if (role === "student" && schoolSlug) return `/${schoolSlug}/student-portal`;
  if (role === "student") return "/login";
  return schoolSlug ? "/" + schoolSlug : "/dashboard";
}
