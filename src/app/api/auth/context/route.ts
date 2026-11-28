import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSignedInAccount, accountHome } from "@/lib/account-access";

export async function GET(request: NextRequest) {
  const account = await resolveSignedInAccount(
    requestAccessToken(request) ?? "",
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!account) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const response = NextResponse.json({
    user: account.user,
    role: account.role,
    school: account.school,
    redirectTo: accountHome(account),
  });
  if (account.session) setSessionCookies(response, account.session);
  return response;
}
