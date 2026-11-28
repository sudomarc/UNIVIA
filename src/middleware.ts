import { NextResponse, type NextRequest } from "next/server";
import {
  REFRESH_COOKIE,
  SESSION_COOKIE,
  setSessionCookies,
} from "@/lib/auth";
import { resolveSignedInAccount, accountHome } from "@/lib/account-access";

/**
 * Protection des routes admin (Sprint 1).
 * - `/dashboard` exige une session admin valide ;
 * - le JWT est vérifié auprès de Supabase (pas une simple présence de cookie) ;
 * - si l'access token est expiré, la session est renouvelée via le refresh
 *   token (cookie 8 h) et les cookies sont ré-écrits (rotation) ;
 * - les endpoints `/api/**` gèrent leur propre auth (401 JSON) ;
 * - la PWA scanner (`/scanner/`, fichiers statiques) s'authentifie elle-même
 *   via `/api/**`, elle n'est donc pas couverte par ce middleware.
 */

const PROTECTED_PAGES = ["/dashboard"];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/platform/schools") {
    const account = await resolveSignedInAccount(
      request.cookies.get(SESSION_COOKIE)?.value ?? "",
      request.cookies.get(REFRESH_COOKIE)?.value
    );
    if (!account || account.role !== "dev") return redirectToLogin(request);
    if (account.session) {
      request.cookies.set(SESSION_COOKIE, account.session.access_token);
      request.cookies.set(REFRESH_COOKIE, account.session.refresh_token);
    }
    const response = NextResponse.next({ request });
    if (account.session) setSessionCookies(response, account.session);
    return response;
  }

  const tenantMatch = pathname.match(/^\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(dashboard|team|school-life|accounting)$/);
  if (tenantMatch) {
    const account = await resolveSignedInAccount(
      request.cookies.get(SESSION_COOKIE)?.value ?? "",
      request.cookies.get(REFRESH_COOKIE)?.value
    );
    if (!account) return redirectToLogin(request);
    if (account.role !== "dev" && account.school?.slug !== tenantMatch[1]) {
      const url = request.nextUrl.clone();
      url.pathname = accountHome(account);
      url.search = "";
      return NextResponse.redirect(url);
    }
    if (account.session) {
      request.cookies.set(SESSION_COOKIE, account.session.access_token);
      request.cookies.set(REFRESH_COOKIE, account.session.refresh_token);
    }
    const response = NextResponse.next({ request });
    if (account.session) setSessionCookies(response, account.session);
    return response;
  }

  const isProtectedPage = PROTECTED_PAGES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
  if (!isProtectedPage) return NextResponse.next();

  const account = await resolveSignedInAccount(
    request.cookies.get(SESSION_COOKIE)?.value ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!account) return redirectToLogin(request);
  // School accounts use their tenant dashboard, never the legacy platform UI.
  if (account.school) {
    const url = request.nextUrl.clone();
    url.pathname = accountHome(account);
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (account.role !== "admin" && account.role !== "dev") {
    return redirectToLogin(request);
  }

  if (account.session) {
    request.cookies.set(SESSION_COOKIE, account.session.access_token);
    request.cookies.set(REFRESH_COOKIE, account.session.refresh_token);
  }
  const response = NextResponse.next({ request });
  if (account.session) setSessionCookies(response, account.session);
  return response;
}

function redirectToLogin(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(request.nextUrl.pathname)}`;
  const response = NextResponse.redirect(url);
  response.cookies.delete(SESSION_COOKIE);
  return response;
}

export const config = {
  matcher: ["/dashboard/:path*", "/platform/schools", "/:slug/dashboard", "/:slug/team", "/:slug/school-life", "/:slug/accounting"],
};
