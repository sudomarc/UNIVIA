import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, REFRESH_COOKIE, requestAccessToken } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const token = requestAccessToken(request);
  if (!token) return NextResponse.json({ error: "session_requise" }, { status: 401 });
  const supabase = createServerSupabase(token);
  const [{ data: auth }, { data: role }] = await Promise.all([
    supabase.auth.getUser(token),
    supabase.from("app_user_roles").select("role,is_active").eq("user_id", (await supabase.auth.getUser(token)).data.user?.id ?? "").maybeSingle(),
  ]);
  if (!auth.user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  if (role?.role !== "dev" || role.is_active !== true) return NextResponse.json({ error: "role_dev_requis" }, { status: 403 });

  const { data: schools, error } = await supabase.from("schools")
    .select("id,name,slug,status,is_demo,created_at")
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  const response = NextResponse.json({ schools: schools ?? [] });
  if (request.cookies.get(REFRESH_COOKIE)?.value) {
    // Do not expose refresh credentials; normal session rotation stays in auth flow.
  }
  return response;
}
