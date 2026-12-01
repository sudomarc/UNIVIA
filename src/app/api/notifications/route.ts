import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";

/**
 * GET /api/notifications — Liste les notifications de l'utilisateur connecté.
 * Query params: status?, channel?, limit?, offset?
 */
export async function GET(request: NextRequest) {
  const accessToken = requestAccessToken(request);

  const supabase = createServerSupabase(accessToken);
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.json({ error: "session_requise" }, { status: 401 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "api:notifications:list" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const status = params.get("status");
  const channel = params.get("channel");
  const limit = Math.min(100, Math.max(1, Number(params.get("limit") ?? 50)));
  const offset = Math.max(0, Number(params.get("offset") ?? 0));

  let query = supabase
    .from("user_notifications")
    .select("id, template_code, title, body, channel, priority, status, data, action_url, action_label, thread_id, sent_at, read_at, created_at", { count: "exact" })
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (status) query = query.eq("status", status);
  if (channel) query = query.eq("channel", channel);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "notifications_indisponibles" }, { status: 500 });

  return NextResponse.json({ notifications: data ?? [], total: count ?? 0, limit, offset });
}

/**
 * PATCH /api/notifications — Actions en lot sur les notifications (mark read, archive)
 * Body: { action: "read" | "archive", ids: string[] }
 */
export async function PATCH(request: NextRequest) {
  const accessToken = requestAccessToken(request);

  const supabase = createServerSupabase(accessToken);
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.json({ error: "session_requise" }, { status: 401 });
  }

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "";
  const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string") : [];

  if (!["read", "archive"].includes(action) || ids.length === 0 || ids.length > 100) {
    return NextResponse.json({ error: "action_ou_ids_invalides" }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (action === "read") {
    updates.status = "read";
    updates.read_at = new Date().toISOString();
  } else {
    updates.status = "archived";
  }

  const { error } = await supabase
    .from("user_notifications")
    .update(updates)
    .eq("user_id", user.id)
    .in("id", ids);

  if (error) return NextResponse.json({ error: "action_impossible" }, { status: 500 });

  return NextResponse.json({ updated: ids.length });
}