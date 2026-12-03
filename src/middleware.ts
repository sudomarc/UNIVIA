
import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, SESSION_COOKIE, clearSessionCookies, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccountWithStatus, accountHome } from "@/lib/account-access";

/** Page protection and refresh-token rotation. API handlers keep their own authorization checks. */
const PROTECTED_PAGES = ["/dashboard"];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === "/platform" || pathname.startsWith("/platform/")) {
    const accountResolution = await resolveSignedInAccountWithStatus(
      request.cookies.get(SESSION_COOKIE)?.value ?? "",
      request.cookies.get(REFRESH_COOKIE)?.value
    );
    const account = accountResolution.account;
    if (!account) return redirectToLogin(request, accountResolution.invalidSession);

    if (account.role !== "dev") {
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

  const tenantMatch = pathname.match(/^\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(dashboard|team|school-life|accounting)$/);
  if (tenantMatch) {
    const accountResolution = await resolveSignedInAccountWithStatus(
      request.cookies.get(SESSION_COOKIE)?.value ?? "",
      request.cookies.get(REFRESH_COOKIE)?.value
    );
    const account = accountResolution.account;
    if (!account) return redirectToLogin(request, accountResolution.invalidSession);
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
    (p) => pathname === p || pathname.startsWith(p + "/")
  );
  if (!isProtectedPage) return NextResponse.next();

  const accountResolution = await resolveSignedInAccountWithStatus(
    request.cookies.get(SESSION_COOKIE)?.value ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  const account = accountResolution.account;
  if (!account) return redirectToLogin(request, accountResolution.invalidSession);

  if (account.role === "dev") {
    const url = request.nextUrl.clone();
    url.pathname = "/platform/schools";
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (account.school) {
    const url = request.nextUrl.clone();
    url.pathname = accountHome(account);
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (account.role !== "admin") return redirectToLogin(request);

  if (account.session) {
    request.cookies.set(SESSION_COOKIE, account.session.access_token);
    request.cookies.set(REFRESH_COOKIE, account.session.refresh_token);
  }
  const response = NextResponse.next({ request });
  if (account.session) setSessionCookies(response, account.session);
  return response;
}

function redirectToLogin(request: NextRequest, clearInvalidSession = false) {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "?next=" + encodeURIComponent(request.nextUrl.pathname);
  const response = NextResponse.redirect(url);
  if (clearInvalidSession) clearSessionCookies(response);
  return response;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/platform/:path*",
    "/:slug/dashboard",
    "/:slug/team",
    "/:slug/school-life",
    "/:slug/accounting",
  ],
};
