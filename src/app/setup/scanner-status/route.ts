import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccount } from "@/lib/account-access";

const SCANNER_ROLES = new Set(["attendance_agent", "admin", "director"]);

export async function GET(request: NextRequest) {
  const account = await resolveSignedInAccount(
    requestAccessToken(request) ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!account?.school || account.school.status !== "active" || !SCANNER_ROLES.has(account.role)) {
    return NextResponse.json({ error: "session_requise" }, { status: 401 });
  }

  const response = NextResponse.json(
    { schoolId: account.school.id },
    {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        Vary: "Cookie",
      },
    }
  );
  if (account.session) setSessionCookies(response, account.session);
  return response;
}
