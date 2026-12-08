/**
 * Validation des variables d'environnement au démarrage.
 *
 * Les paramètres publics du projet Supabase UNIVIA sont des valeurs par défaut
 * intégrées au code. Render peut donc démarrer sans les déclarer dans son
 * tableau de bord. Les variables d'environnement gardent la priorité pour
 * permettre un override explicite dans les environnements qui en ont besoin.
 *
 * Ne jamais ajouter ici une clé secrète (service_role / secret key).
 */

const PUBLIC_ENV_DEFAULTS = {
  NEXT_PUBLIC_SUPABASE_URL: "https://hdfefhltqyxiqnuruhlp.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_6QbAwQ2hnt8qCeUPVCXJ5w_MSO0APSP",
} as const;

const REQUIRED_ENV = {
  NEXT_PUBLIC_SUPABASE_URL: {
    validate: (v: string) => v.startsWith("https://") && v.includes(".supabase.co"),
    error: "NEXT_PUBLIC_SUPABASE_URL doit être une URL Supabase valide (https://xxx.supabase.co)",
  },
  NEXT_PUBLIC_SUPABASE_ANON_KEY: {
    validate: (v: string) => v.length > 20 && (v.startsWith("eyJ") || v.startsWith("sb_publishable_")),
    error: "NEXT_PUBLIC_SUPABASE_ANON_KEY doit être une clé Supabase valide (commence par eyJ ou sb_publishable_)",
  },
} as const;

type EnvKey = keyof typeof REQUIRED_ENV;

/**
 * Utiliser des accès directs à process.env.NEXT_PUBLIC_* : Next.js sait les
 * remplacer à la compilation pour le code client. Les valeurs intégrées
 * restent disponibles lorsque Render ne fournit aucune variable.
 */
function resolveEnv(key: string): string | undefined {
  switch (key) {
    case "NEXT_PUBLIC_SUPABASE_URL":
      return process.env.NEXT_PUBLIC_SUPABASE_URL || PUBLIC_ENV_DEFAULTS.NEXT_PUBLIC_SUPABASE_URL;
    case "NEXT_PUBLIC_SUPABASE_ANON_KEY":
      return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || PUBLIC_ENV_DEFAULTS.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    default:
      return undefined;
  }
}

/**
 * Valide les paramètres Supabase effectifs.
 * Ne s'exécute PAS à l'import pour permettre les tests sans variables d'env.
 */
export function validateEnv(): void {
  const invalid: { key: string; value: string }[] = [];

  for (const key of Object.keys(REQUIRED_ENV)) {
    const value = resolveEnv(key);
    if (!value) continue;

    const { validate } = REQUIRED_ENV[key as EnvKey];
    if (!validate(value)) {
      invalid.push({ key, value: value.slice(0, 10) + "..." });
    }
  }

  if (invalid.length > 0) {
    const lines = [
      "❌ Variables d'environnement invalides :",
      ...invalid.map(({ key, value }) => `  - ${key}: INVALIDE (${value}) — ${REQUIRED_ENV[key as EnvKey].error}`),
    ];
    throw new Error(lines.join("\n"));
  }
}

/** Accès typé aux paramètres effectifs (variable d'environnement ou défaut public). */
export function getEnv(key: string): string {
  const value = resolveEnv(key);
  if (!value) throw new Error(`${key} non définie (aucune valeur par défaut disponible)`);
  return value;
}

export const Env = {
  SUPABASE_URL: () => getEnv("NEXT_PUBLIC_SUPABASE_URL"),
  SUPABASE_ANON_KEY: () => getEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
} as const;
