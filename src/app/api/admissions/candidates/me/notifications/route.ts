import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET /api/admissions/candidates/me/notifications
 * Liste les notifications du candidat connecté.
 */
export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get("sb-candidate-access-token")?.value;
  const refreshToken = request.cookies.get("sb-candidate-refresh-token")?.value;

  const supabase = createServerSupabase(accessToken);
  let user = null;
  if (accessToken) {
    const { data: { user: u }, error } = await supabase.auth.getUser(accessToken);
    if (!error && u) user = u;
  }
  if (!user && refreshToken) {
    const { data: refreshed, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
    if (!error && refreshed.session) user = refreshed.session.user;
  }

  if (!user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "candidate:notifications" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const unreadOnly = params.get("unread") === "true";
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(20, Number(params.get("perPage") ?? 10)));

  const supabaseAdmin = createServerSupabase(user.id);

  let query = supabaseAdmin.from("candidate_notifications")
    .select("id, application_id, notification_type, title, message, is_read, read_at, created_at")
    .eq("candidate_id", user.id)
    .order("created_at", { ascending: false });

  if (unreadOnly) query = query.eq("is_read", false);
  query = query.range((page - 1) * perPage, page * perPage - 1);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  return NextResponse.json({ notifications: data ?? [], page, perPage, total: count ?? 0 });
}

/**
 * PATCH /api/admissions/candidates/me/notifications
 * Marque une ou plusieurs notifications comme lues.
 */
export async function PATCH(request: NextRequest) {
  const accessToken = request.cookies.get("sb-candidate-access-token")?.value;
  const refreshToken = request.cookies.get("sb-candidate-refresh-token")?.value;

  const supabase = createServerSupabase(accessToken);
  let user = null;
  if (accessToken) {
    const { data: { user: u }, error } = await supabase.auth.getUser(accessToken);
    if (!error && u) user = u;
  }
  if (!user && refreshToken) {
    const { data: refreshed, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
    if (!error && refreshed.session) user = refreshed.session.user;
  }

  if (!user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "candidate:notifications:read" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const notificationIds = (body.notification_ids ?? []) as string[];
  const markAllAsRead = body.mark_all_as_read === true;

  if (!markAllAsRead && (!Array.isArray(notificationIds) || notificationIds.length === 0)) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }

  const supabaseAdmin = createServerSupabase(user.id);

  let query = supabaseAdmin.from("candidate_notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("candidate_id", user.id)
    .eq("is_read", false);

  if (!markAllAsRead) {
    const validIds = notificationIds.filter((id: string) => UUID.test(id));
    if (validIds.length === 0) {
      return NextResponse.json({ error: "identifiants_invalides" }, { status: 400 });
    }
    query = query.in("id", validIds);
  }

  const { error } = await query;
  if (error) return NextResponse.json({ error: "mise_a_jour_impossible" }, { status: 500 });

  return NextResponse.json({ ok: true });
}