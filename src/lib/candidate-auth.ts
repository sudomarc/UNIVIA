import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createServerSupabase } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

export const CANDIDATE_ACCESS_COOKIE = "sb-candidate-access-token";
export const CANDIDATE_REFRESH_COOKIE = "sb-candidate-refresh-token";

const ACCESS_COOKIE_MAX_AGE = 60 * 60; // 1 h, aligned with the Supabase access token
const REFRESH_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 d

export type CandidateSession = {
  ok: true;
  user: User;
  accessToken: string;
  candidate: { id: string; is_active: boolean };
  refreshedSession?: {
    access_token: string;
    refresh_token: string;
  };
};

export type CandidateSessionResult = CandidateSession | { ok: false };

const isSecure = () => process.env.NODE_ENV === "production" || process.env.VERCEL === "1";

export function setCandidateSessionCookies(
  response: NextResponse,
  session: { access_token: string; refresh_token: string }
) {
  const secure = isSecure();
  response.cookies.set(CANDIDATE_ACCESS_COOKIE, session.access_token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: ACCESS_COOKIE_MAX_AGE,
  });
  response.cookies.set(CANDIDATE_REFRESH_COOKIE, session.refresh_token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: REFRESH_COOKIE_MAX_AGE,
  });
}

export function clearCandidateSessionCookies(response: NextResponse) {
  response.cookies.delete(CANDIDATE_ACCESS_COOKIE);
  response.cookies.delete(CANDIDATE_REFRESH_COOKIE);
}

export function candidateJson(
  auth: CandidateSessionResult,
  body: unknown,
  init?: ResponseInit
) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "no-store");
  if (auth.ok && auth.refreshedSession) {
    setCandidateSessionCookies(response, auth.refreshedSession);
  }
  return response;
}

/** Apply no-store to authentication responses that do not go through candidateJson. */
export function markCandidateResponsePrivate<T extends NextResponse>(response: T): T {
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/** Best-effort revocation: a missing admin configuration must not turn a 401 into a 500. */
async function revokeCandidateSessionQuietly(accessToken: string) {
  try {
    await createSupabaseAdmin().auth.admin.signOut(accessToken, "global");
  } catch {
    // The caller still denies access; cookies are cleared by the response.
  }
}

/**
 * Resolve the candidate session from HTTP-only cookies.
 * The returned accessToken is always a real Supabase JWT, never a user UUID.
 */
export async function resolveCandidateSession(request: NextRequest): Promise<CandidateSessionResult> {
  const accessToken = request.cookies.get(CANDIDATE_ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(CANDIDATE_REFRESH_COOKIE)?.value;

  if (accessToken) {
    const client = createServerSupabase(accessToken);
    const { data, error } = await client.auth.getUser(accessToken);
    if (!error && data.user) {
      if (!data.user.email_confirmed_at) {
        await revokeCandidateSessionQuietly(accessToken);
        return { ok: false };
      }
      const { data: candidate, error: candidateError } = await client.from("candidates")
        .select("id,is_active")
        .eq("id", data.user.id)
        .maybeSingle();
      if (!candidateError && candidate?.is_active) {
        return { ok: true, user: data.user, accessToken, candidate };
      }
      if (!candidateError) {
        await revokeCandidateSessionQuietly(accessToken);
        return { ok: false };
      }
    }
  }

  if (refreshToken) {
    const client = createServerSupabase();
    const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
    if (!error && data.session && data.user) {
      if (!data.user.email_confirmed_at) {
        await revokeCandidateSessionQuietly(data.session.access_token);
        return { ok: false };
      }
      const userClient = createServerSupabase(data.session.access_token);
      const { data: candidate, error: candidateError } = await userClient.from("candidates")
        .select("id,is_active")
        .eq("id", data.user.id)
        .maybeSingle();
      if (!candidateError && candidate?.is_active) {
        return {
          ok: true,
          user: data.user,
          accessToken: data.session.access_token,
          candidate,
          refreshedSession: {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
          },
        };
      }
      if (!candidateError) {
        await revokeCandidateSessionQuietly(data.session.access_token);
        return { ok: false };
      }
    }
  }

  return { ok: false };
}
