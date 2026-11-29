import { pathToFileURL } from "node:url";

const PRODUCTION_SUPABASE_PROJECT_REF = "hdfefhltqyxiqnuruhlp";
const PROJECT_REF_PATTERN = /^[a-z0-9]{20}$/;

function readProjectRef(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL doit être une URL Supabase HTTPS valide.");
  }

  if (url.protocol !== "https:") {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL doit utiliser HTTPS.");
  }

  const match = url.hostname.toLowerCase().match(/^([a-z0-9]{20})\.supabase\.co$/);
  if (!match) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL doit viser un projet Supabase géré (ref.supabase.co).");
  }

  return match[1];
}

/**
 * Fait échouer les builds Vercel quand une cible de déploiement est reliée au
 * mauvais projet Supabase. Les valeurs des variables ne sont jamais affichées.
 * @param {Record<string, string | undefined>} [env=process.env]
 */
export function validateSupabaseDeploymentTarget(env = process.env) {
  const deployment = env.VERCEL_ENV;

  // Les tests locaux et la CI GitHub utilisent des URLs factices et ne sont
  // pas des déploiements Vercel : ils ne doivent pas être bloqués.
  if (deployment !== "production" && deployment !== "preview") {
    return { deployment: "local-or-ci", projectRef: null };
  }

  const rawUrl = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!rawUrl) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL est requis pour tout déploiement Vercel.");
  }

  const actualRef = readProjectRef(rawUrl);

  if (!env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) {
    throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY est requis pour tout déploiement Vercel.");
  }

  if (!env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY doit être configurée comme variable secrète serveur.");
  }

  if (deployment === "production") {
    if (actualRef !== PRODUCTION_SUPABASE_PROJECT_REF) {
      throw new Error("Le déploiement Production doit pointer vers le projet Supabase Production autorisé.");
    }
    return { deployment, projectRef: actualRef };
  }

  const expectedRef = env.UNIVIA_STAGING_SUPABASE_PROJECT_REF?.trim();
  if (!expectedRef || !PROJECT_REF_PATTERN.test(expectedRef)) {
    throw new Error("UNIVIA_STAGING_SUPABASE_PROJECT_REF doit contenir la référence du projet Supabase staging.");
  }

  if (expectedRef === PRODUCTION_SUPABASE_PROJECT_REF || actualRef === PRODUCTION_SUPABASE_PROJECT_REF) {
    throw new Error("Un déploiement Preview ne peut jamais utiliser le projet Supabase Production.");
  }

  if (actualRef !== expectedRef) {
    throw new Error("L'URL Supabase Preview ne correspond pas à la référence du projet staging configurée.");
  }

  return { deployment, projectRef: actualRef };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = validateSupabaseDeploymentTarget();
    if (result.deployment !== "local-or-ci") {
      console.log(`Cible Supabase Vercel validée : ${result.deployment}.`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Validation de la cible Supabase échouée.");
    process.exitCode = 1;
  }
}
