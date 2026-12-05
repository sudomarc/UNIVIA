import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/auth";
import { candidateJson, resolveCandidateSession } from "@/lib/candidate-auth";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * GET /api/admissions/candidates/me/notifications
 * Liste les notifications du candidat connecté.
 */
export async function GET(request: NextRequest) {
  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "candidate:notifications" });
  if (!rl.allowed) return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const unreadOnly = params.get("unread") === "true";
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(20, Number(params.get("perPage") ?? 10)));

  const supabaseAdmin = createServerSupabase(accessToken);

  let query = supabaseAdmin.from("candidate_notifications")
    .select("id, application_id, notification_type, title, message, is_read, read_at, created_at", { count: "exact" })
    .eq("candidate_id", user.id)
    .order("created_at", { ascending: false });

  if (unreadOnly) query = query.eq("is_read", false);
  query = query.range((page - 1) * perPage, page * perPage - 1);

  const { data, error, count } = await query;
  if (error) return candidateJson(auth, { error: "erreur_base" }, { status: 500 });

  return candidateJson(auth, { notifications: data ?? [], page, perPage, total: count ?? 0 });
}

/**
 * PATCH /api/admissions/candidates/me/notifications
 * Marque une ou plusieurs notifications comme lues.
 */
export async function PATCH(request: NextRequest) {
  const auth = await resolveCandidateSession(request);
  if (!auth.ok) return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  const { user, accessToken } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "candidate:notifications:read" });
  if (!rl.allowed) return candidateJson(auth, { error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return candidateJson(auth, { error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return candidateJson(auth, { error: "corps_invalide" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const notificationIds = (body.notification_ids ?? []) as string[];
  const markAllAsRead = body.mark_all_as_read === true;

  if (!markAllAsRead && (!Array.isArray(notificationIds) || notificationIds.length === 0)) {
    return candidateJson(auth, { error: "champs_invalides" }, { status: 400 });
  }

  const supabaseAdmin = createServerSupabase(accessToken);

  let query = supabaseAdmin.from("candidate_notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("candidate_id", user.id)
    .eq("is_read", false);

  if (!markAllAsRead) {
    const validIds = notificationIds.filter((id: string) => UUID.test(id));
    if (validIds.length === 0) {
      return candidateJson(auth, { error: "identifiants_invalides" }, { status: 400 });
    }
    query = query.in("id", validIds);
  }

  const { error } = await query;
  if (error) return candidateJson(auth, { error: "mise_a_jour_impossible" }, { status: 500 });

  return candidateJson(auth, { ok: true });
}