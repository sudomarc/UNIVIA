/**
 * Thèmes UNIVIA (refonte disposition 2, tranche 1).
 *
 * Le thème est un réglage par utilisateur : Clair / Sombre / Éditorial /
 * Système. Il ne change que des tokens CSS (`data-theme` sur <html>,
 * voir globals.css) ; la disposition ne bouge jamais.
 *
 * Persistance : localStorage avec une clé par utilisateur quand on
 * connaît son identité (hachée, jamais l'e-mail en clair dans la clé),
 * sinon clé globale. Un cookie lisible côté client porte le dernier
 * choix pour le script anti-flash du layout (avant premier paint, sans
 * rendre tout le site dynamique côté serveur).
 */

export type ThemePreference = "clair" | "sombre" | "editorial" | "systeme";
export type ResolvedTheme = "clair" | "sombre" | "editorial";

export const THEME_PREFERENCES: readonly ThemePreference[] = [
  "clair",
  "sombre",
  "editorial",
  "systeme",
];

export const THEME_LABEL: Record<ThemePreference, string> = {
  clair: "Clair",
  sombre: "Sombre",
  editorial: "Éditorial",
  systeme: "Système",
};

export const THEME_HINT: Record<ThemePreference, string> = {
  clair: "Fond clair, bleu nuit et or.",
  sombre: "Fond noir, or en accent. Reposant le soir.",
  editorial: "Papier chaud, titres serif, filets or.",
  systeme: "Suit le réglage clair/sombre de l’appareil.",
};

// Défaut Clair : l'apparence actuelle ne change pour personne tant
// que l'utilisateur n'a pas choisi lui-même un autre thème.
export const DEFAULT_THEME_PREFERENCE: ThemePreference = "clair";
export const THEME_COOKIE_NAME = "univia-theme";
export const THEME_GLOBAL_STORAGE_KEY = "univia-theme:v1";
export const THEME_CHANGE_EVENT = "univia:theme-change";

export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === "string" &&
    (THEME_PREFERENCES as readonly string[]).includes(value)
  );
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean
): ResolvedTheme {
  if (preference === "systeme") return systemPrefersDark ? "sombre" : "clair";
  return preference;
}

/**
 * Clé localStorage par utilisateur. L'identifiant (e-mail) est haché
 * (FNV-1a) : sur un appareil partagé, la clé ne révèle pas qui a
 * choisi quoi, et deux comptes gardent chacun leur thème.
 */
export function themeStorageKey(userKey: string | null | undefined): string {
  const normalized = userKey?.trim().toLocaleLowerCase("fr");
  if (!normalized) return THEME_GLOBAL_STORAGE_KEY;
  let hash = 0x811c9dc5;
  for (let index = 0; index < normalized.length; index += 1) {
    hash ^= normalized.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${THEME_GLOBAL_STORAGE_KEY}:${(hash >>> 0).toString(36)}`;
}

/** Lit la préférence dans un en-tête/chaîne cookie, liste blanche stricte. */
export function parseThemeCookie(cookieString: string): ThemePreference | null {
  for (const part of cookieString.split(";")) {
    const [rawName, ...rest] = part.split("=");
    if (rawName?.trim() !== THEME_COOKIE_NAME) continue;
    let value: string;
    try {
      value = decodeURIComponent(rest.join("=").trim());
    } catch {
      return null;
    }
    return isThemePreference(value) ? value : null;
  }
  return null;
}

export function serializeThemeCookie(
  preference: ThemePreference,
  secure: boolean
): string {
  const base = `${THEME_COOKIE_NAME}=${preference}; path=/; max-age=31536000; SameSite=Lax`;
  return secure ? `${base}; Secure` : base;
}

/** Cookie expiré : à poser à la déconnexion (appareil partagé). */
export function expireThemeCookie(secure: boolean): string {
  const base = `${THEME_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
  return secure ? `${base}; Secure` : base;
}

/**
 * Déconnexion sur appareil partagé : le thème du compte qui part ne
 * doit pas colorer l'écran de connexion ni le compte suivant. On efface
 * le cookie anti-flash et la clé globale, et on repose le thème par
 * défaut. La clé par utilisateur reste : si le même compte revient sur
 * cet appareil, il retrouve son choix.
 */
export function clearThemeDeviceState(): void {
  try {
    window.localStorage.removeItem(THEME_GLOBAL_STORAGE_KEY);
  } catch {
    // localStorage indisponible : le cookie ci-dessous suffit.
  }
  document.cookie = expireThemeCookie(window.location.protocol === "https:");
  const root = document.documentElement;
  root.setAttribute("data-theme", DEFAULT_THEME_PREFERENCE);
  root.setAttribute("data-theme-preference", DEFAULT_THEME_PREFERENCE);
  root.style.colorScheme = "light";
  window.dispatchEvent(
    new CustomEvent(THEME_CHANGE_EVENT, { detail: DEFAULT_THEME_PREFERENCE })
  );
}

/**
 * Script anti-flash injecté dans <head> (voir le guide Next.js
 * « preventing-flash-before-hydration ») : lit le cookie puis le
 * localStorage global, résout « Système », pose data-theme avant le
 * premier paint. Valeurs en liste blanche uniquement : un cookie ou un
 * localStorage falsifié ne peut poser que l'un des 4 choix connus.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var p=null;var m=document.cookie.match(/(?:^|; )${THEME_COOKIE_NAME}=([^;]*)/);if(m)p=decodeURIComponent(m[1]);if(!p){try{p=localStorage.getItem("${THEME_GLOBAL_STORAGE_KEY}")}catch(e){}}if(p!=="clair"&&p!=="sombre"&&p!=="editorial"&&p!=="systeme")p="${DEFAULT_THEME_PREFERENCE}";var r=p==="systeme"?(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"sombre":"clair"):p;var el=document.documentElement;el.setAttribute("data-theme",r);el.setAttribute("data-theme-preference",p);el.style.colorScheme=r==="sombre"?"dark":"light";}catch(e){}})();`;
