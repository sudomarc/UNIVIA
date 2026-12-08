/**
 * Session d'authentification UNIVIA mobile.
 * Supabase Auth natif (email + mot de passe) — le rôle et l'établissement sont
 * vérifiés via /api/auth/context, puis chaque appel API porte le JWT en Bearer.
 * Les tokens sont persistés par supabase-js dans AsyncStorage (React Native).
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, type SupabaseClient, type Session } from "@supabase/supabase-js";
import "react-native-url-polyfill/auto";
import { getConfig } from "../lib/configStore";

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!client) {
    const cfg = getConfig();
    client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: {
        storage: AsyncStorage as never,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
  }
  return client;
}

export type LoginResult =
  | { ok: true; email: string }
  | { ok: false; error: "identifiants" | "reseau" | "role" | "champs" };

/** Connexion admin. Le rôle est revérifié par chaque endpoint serveur (RLS). */
export async function login(email: string, password: string): Promise<LoginResult> {
  if (!email.trim() || !password) return { ok: false, error: "champs" };
  try {
    const { data, error } = await supabase().auth.signInWithPassword({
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
      await supabase().auth.signOut().catch(() => {});
      return { ok: false, error: "reseau" };
    }

    if (!accountResponse.ok) {
      await supabase().auth.signOut().catch(() => {});
      return { ok: false, error: "role" };
    }
    const account = await accountResponse.json() as { role?: unknown };
    const allowedRoles = new Set(["dev", "admin", "director", "registrar", "teacher", "attendance_agent"]);
    if (typeof account.role !== "string" || !allowedRoles.has(account.role)) {
      await supabase().auth.signOut().catch(() => {});
      return { ok: false, error: "role" };
    }
    return { ok: true, email: data.user.email ?? email.trim() };
  } catch {
    return { ok: false, error: "reseau" };
  }
}

export async function logout(): Promise<void> {
  await supabase().auth.signOut().catch(() => {});
}

export async function session(): Promise<Session | null> {
  try {
    const { data } = await supabase().auth.getSession();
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
