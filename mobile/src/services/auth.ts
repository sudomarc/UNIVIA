/**
 * Session d'authentification UNIVIA mobile.
 * Supabase Auth natif (email + mot de passe) — le rôle et l'établissement sont
 * vérifiés via /api/auth/context, puis chaque appel API porte le JWT en Bearer.
 * Les tokens sont persistés par supabase-js via l'adaptateur SecureStore (iOS Keychain / Android Keystore).
 */

import { createClient, type SupabaseClient, type Session } from "@supabase/supabase-js";
import "react-native-url-polyfill/auto";
import { getConfig } from "../lib/configStore";
import { createSecureStorageAdapter, migrateSupabaseTokensFromAsyncStorage } from "./secureStorage";

let client: SupabaseClient | null = null;
let clientPromise: Promise<SupabaseClient> | null = null;

/**
 * Crée le client Supabase avec l'adaptateur de stockage sécurisé.
 * La création est asynchrone car SecureStore nécessite des opérations async.
 */
async function createSupabaseClient(): Promise<SupabaseClient> {
  const cfg = getConfig();
  const storageAdapter = await createSecureStorageAdapter();

  return createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: {
      storage: storageAdapter,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Retourne le client Supabase, en l'initialisant si nécessaire.
 * Gère la migration automatique depuis AsyncStorage au premier démarrage.
 */
export async function supabase(): Promise<SupabaseClient> {
  if (client) return client;

  if (!clientPromise) {
    clientPromise = (async () => {
      // Migration unique des tokens depuis AsyncStorage vers SecureStore
      await migrateSupabaseTokensFromAsyncStorage();

      const newClient = await createSupabaseClient();
      client = newClient;
      return newClient;
    })();
  }

  return clientPromise;
}

/**
 * Force la réinitialisation du client (utile pour les tests).
 */
export function resetSupabaseClient(): void {
  client = null;
  clientPromise = null;
}

export type LoginResult =
  | { ok: true; email: string }
  | { ok: false; error: "identifiants" | "reseau" | "role" | "champs" };

/** Connexion admin. Le rôle est revérifié par chaque endpoint serveur (RLS). */
export async function login(email: string, password: string): Promise<LoginResult> {
  if (!email.trim() || !password) return { ok: false, error: "champs" };
  try {
    const { data, error } = await (await supabase()).auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error || !data.session) return { ok: false, error: "identifiants" };

    const config = getConfig();
    let accountResponse: Response;
    try {
      accountResponse = await fetch(
        config.apiBaseUrl.replace(/\/+$/, "") + "/api/auth/context",
        { headers: { Authorization: `Bearer ${data.session.access_token}` } }
      );
    } catch {
      await (await supabase()).auth.signOut().catch(() => {});
      return { ok: false, error: "reseau" };
    }

    if (!accountResponse.ok) {
      await (await supabase()).auth.signOut().catch(() => {});
      return { ok: false, error: "role" };
    }
    const account = await accountResponse.json() as { role?: unknown };
    const allowedRoles = new Set(["dev", "admin", "director", "registrar", "teacher"]);
    if (typeof account.role !== "string" || !allowedRoles.has(account.role)) {
      await (await supabase()).auth.signOut().catch(() => {});
      return { ok: false, error: "role" };
    }
    return { ok: true, email: data.user.email ?? email.trim() };
  } catch {
    return { ok: false, error: "reseau" };
  }
}

export async function logout(): Promise<void> {
  await (await supabase()).auth.signOut().catch(() => {});
}

export async function session(): Promise<Session | null> {
  try {
    const { data } = await (await supabase()).auth.getSession();
    return data.session;
  } catch {
    return null;
  }
}

/** JWT courant (Authorization: Bearer) — null si session absente/expirée. */
export async function accessToken(): Promise<string | null> {
  const s = await session();
  return s?.access_token ?? null;
}