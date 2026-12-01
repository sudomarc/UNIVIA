import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies, createServerSupabase } from "@/lib/auth";
import { requirePlatformDev } from "@/lib/platform-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Context) {
  const auth = await requirePlatformDev(requestAccessToken(request), request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "identifiant_invalide" }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.auth.admin.getUserById(id);
    const email = data.user?.email;
    if (error || !email) return NextResponse.json({ error: "compte_introuvable" }, { status: 404 });

    const redirectTo = process.env.AUTH_ACCOUNT_REDIRECT_URL;
    if (!redirectTo || !redirectTo.startsWith("https://") || !redirectTo.endsWith("/auth/complete")) {
      return NextResponse.json({ error: "url_retour_auth_non_configuree" }, { status: 503 });
    }
    const publicClient = createServerSupabase();
    const { error: resetError } = await publicClient.auth.resetPasswordForEmail(email, { redirectTo });
    if (resetError) return NextResponse.json({ error: "envoi_reinitialisation_echoue" }, { status: 502 });

    await admin.from("audit_logs").insert({
      actor_id: auth.access.user.id,
      actor_role: "dev",
      action: "PASSWORD_RESET",
      entity_table: "auth.users",
      entity_id: id,
      new_data: { requested: true },
    });

    const response = NextResponse.json({ ok: true });
    if (auth.access.session) setSessionCookies(response, auth.access.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}
