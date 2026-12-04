import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { NextResponse } from "next/server";
import { Env } from "../env.ts";

/**
 * Helpers d'authentification côté serveur (Sprint 1 — Auth admin).
 *
 * Principe de sécurité :
 * - la session admin est stockée dans des cookies httpOnly (access/refresh JWT) ;
 * - tout endpoint sensible vérifie le JWT auprès de Supabase (`auth.getUser`) ;
 * - les API scolaires historiques exigent un membership actif (requireAdmin) ;
 * - les API plateforme utilisent un garde DEV distinct (requirePlatformDev).
 */

export const SESSION_COOKIE = "vc_access";
export const REFRESH_COOKIE = "vc_refresh";

/** URL Supabase validée au démarrage (voir src/env.ts). */
export const supabaseUrl = () => Env.SUPABASE_URL();

/** Clé anonyme Supabase validée au démarrage (voir src/env.ts). */
export const supabaseAnonKey = () => Env.SUPABASE_ANON_KEY();

/** Client Supabase côté serveur, optionnellement porteur du JWT d'un utilisateur. */
export function createServerSupabase(accessToken?: string): SupabaseClient {
  return createClient(supabaseUrl(), supabaseAnonKey(), {
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined,
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const ACCESS_COOKIE_MAX_AGE = 60 * 60; // 1 h
export const REFRESH_COOKIE_MAX_AGE = 60 * 60 * 8; // 8 h — journée scolaire

export type OperationalRole = "admin" | "dev";

export type AuthUser = {
  id: string;
  email: string | null;
  role: OperationalRole;
  schoolId?: string;
};

/** Rôle admin lu dans app_metadata (jamais user_metadata). */
export function isAdminRole(user: {
  app_metadata?: Record<string, unknown> | null;
}): boolean {
  return user.app_metadata?.role === "admin";
}

/** ADMIN and DEV both have operational access; DEV has additional privileges. */
export function isOperationalRole(user: {
  app_metadata?: Record<string, unknown> | null;
}): boolean {
  const role = user.app_metadata?.role;
  return role === "admin" || role === "dev";
}

export function isDevRole(user: {
  app_metadata?: Record<string, unknown> | null;
}): boolean {
  return user.app_metadata?.role === "dev";
}

/** Détermine si l'environnement est production (Vercel, etc.) */
function isProduction(): boolean {
  // VERCEL=1 est défini automatiquement par Vercel à la build ET au runtime
  return process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
}

/** Remove both halves of an invalid web session to prevent stale refresh retries. */
export function clearSessionCookies(response: Pick<NextResponse, "cookies">): void {
  response.cookies.delete(SESSION_COOKIE);
  response.cookies.delete(REFRESH_COOKIE);
}

/** Pose (ou renouvelle) les cookies de session admin sur une réponse. */
export function setSessionCookies(
  response: NextResponse,
  session: { access_token: string; refresh_token: string }
) {
  const secure = isProduction();
  response.cookies.set(SESSION_COOKIE, session.access_token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: ACCESS_COOKIE_MAX_AGE,
  });
  response.cookies.set(REFRESH_COOKIE, session.refresh_token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: REFRESH_COOKIE_MAX_AGE,
  });
}

/**
 * Extrait le JWT de session d'une requête :
 * - header `Authorization: Bearer <jwt>` (application mobile Supabase) ;
 * - sinon cookie httpOnly `vc_access` (web / PWA).
 */
export function requestAccessToken(request: {
  headers: { get(name: string): string | null };
  cookies: { get(name: string): { value: string } | undefined };
}): string | undefined {
  const header = request.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  return request.cookies.get(SESSION_COOKIE)?.value;
}

/**
 * Vérifie le JWT auprès de Supabase et exige le rôle admin dans app_metadata.
 * Si l'access token est expiré mais qu'un refresh token est fourni, la session
 * est renouvelée (`refreshSession`) et la nouvelle session est renvoyée pour
 * que l'appelant ré-écrive les cookies (rotation access + refresh).
 */
export async function requireAdmin(
  accessToken?: string | null,
  refreshToken?: string | null
): Promise<
  | { ok: true; user: AuthUser; session?: { access_token: string; refresh_token: string } }
  | { ok: false; status: 401 | 403; error: string }
> {
  if (!accessToken) {
    return { ok: false, status: 401, error: "session_requise" };
  }
  const supabase = createServerSupabase(accessToken);
  const { data, error } = await supabase.auth.getUser(accessToken);

  let user = data?.user;
  let session: { access_token: string; refresh_token: string } | undefined;

  if ((error || !user) && refreshToken) {
    // Access token expiré/invalide → tentative de renouvellement.
    const refreshed = await supabase.auth.refreshSession({ refresh_token: refreshToken });
    if (!refreshed.error && refreshed.data?.session && refreshed.data.user) {
      session = {
        access_token: refreshed.data.session.access_token,
        refresh_token: refreshed.data.session.refresh_token,
      };
      user = refreshed.data.user;
    }
  }

  if (!user) {
    return { ok: false, status: 401, error: "session_invalide" };
  }
  const effectiveToken = session?.access_token ?? accessToken;
  const roleClient = createServerSupabase(effectiveToken);
  const { data: roleRow, error: roleError } = await roleClient
    .from("app_user_roles")
    .select("role, is_active")
    .eq("user_id", user.id)
    .maybeSingle();

  if (roleError) {
    return { ok: false, status: 403, error: "role_admin_requis" };
  }

  // A platform DEV is never a school administrator. Platform endpoints use
  // the separate requirePlatformDev guard and must not inherit tenant access.
  if (roleRow?.role === "dev") {
    return { ok: false, status: 403, error: "role_admin_requis" };
  }
  const isLegacyAdmin = roleRow?.role === "admin" && roleRow.is_active === true;

  // A school membership, not the old platform role registry, grants access.
  // This prevents a school user downgraded to accountant/registrar/teacher/admissions or
  // suspended from retaining access to legacy ADMIN APIs.
  const { data: membership, error: membershipError } = await roleClient
    .from("school_memberships")
    .select("role,status,school_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (membershipError) {
    // Before the tenant foundation is installed, the table is absent from the
    // Data API. Preserve legacy ADMIN access only for that specific condition.
    const missingMembershipTable = membershipError.code === "PGRST205" || membershipError.code === "42P01";
    if (isLegacyAdmin && missingMembershipTable) {
      return {
        ok: true,
        user: { id: user.id, email: user.email ?? null, role: "admin" },
        session,
      };
    }
    return { ok: false, status: 403, error: "role_admin_requis" };
  }

  if (membership) {
    if (membership.status !== "active" || (membership.role !== "director" && membership.role !== "admin")) {
      return { ok: false, status: 403, error: "role_admin_requis" };
    }
    return {
      ok: true,
      user: { id: user.id, email: user.email ?? null, role: "admin", schoolId: membership.school_id },
      session,
    };
  }

  // With the membership table installed, an unassigned account has no school
  // authority. Legacy fallback is allowed only when that table is absent.
  return { ok: false, status: 403, error: "role_admin_requis" };
}

/**
 * Révoque la session côté Supabase (refresh token invalidé) puis délègue
 * la suppression des cookies à l'appelant.
 */
export async function revokeSession(
  accessToken?: string | null,
  refreshToken?: string | null
): Promise<void> {
  if (!accessToken || !refreshToken) return;
  const supabase = createServerSupabase(accessToken);
  await supabase.auth
    .setSession({ access_token: accessToken, refresh_token: refreshToken })
    .then(() => supabase.auth.signOut())
    .catch(() => {});
}

