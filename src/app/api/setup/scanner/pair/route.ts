import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";
import { applyRateLimit } from "@/lib/rate-limit";

const SCANNER_ROLES = new Set(["admin", "director"]);

export async function POST(request: NextRequest) {
  const limit = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "setup:scanner-pair" });
  if (!limit.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, {
      status: 429,
      headers: { "Retry-After": String(Math.ceil((limit.resetAt - Date.now()) / 1000)) },
    });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as { expectedSchoolId?: unknown; expectedUserId?: unknown };
  if (
    typeof body.expectedSchoolId !== "string" || !body.expectedSchoolId ||
    typeof body.expectedUserId !== "string" || !body.expectedUserId
  ) {
    return NextResponse.json({ error: "champs_requis" }, { status: 400 });
  }

  const account = await resolveSignedInAccount(
    requestAccessToken(request) ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (
    account?.school &&
    account.school.id === body.expectedSchoolId &&
    account.school.status === "active" &&
    account.user.id === body.expectedUserId &&
    SCANNER_ROLES.has(account.role)
  ) {
    const response = NextResponse.json({
      userId: account.user.id,
      role: account.role,
      schoolId: account.school.id,
    });
    if (account.session) setSessionCookies(response, account.session);
    return response;
  }

  const localAccessToken = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!localAccessToken) {
    return NextResponse.json({ error: "session_requise" }, { status: 401 });
  }
  const localContext = await fetch(new URL("/api/auth/context", request.url), {
    headers: { Authorization: `Bearer ${localAccessToken}`, Accept: "application/json" },
    cache: "no-store",
    redirect: "error",
  }).catch(() => null);
  if (!localContext?.ok) {
    return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  }
  const localAccount = await localContext.json().catch(() => null) as {
    user?: { id?: unknown };
    role?: unknown;
    schoolId?: unknown;
  } | null;
  if (
    localAccount?.user?.id !== body.expectedUserId ||
    localAccount.schoolId !== body.expectedSchoolId ||
    localAccount.role !== "director"
  ) {
    return NextResponse.json({ error: "etablissement_incorrect" }, { status: 403 });
  }
  return NextResponse.json({
    userId: localAccount.user.id,
    role: localAccount.role,
    schoolId: localAccount.schoolId,
  });
}
