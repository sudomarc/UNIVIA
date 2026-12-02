import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { requirePlatformDev } from "@/lib/platform-access";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { isIsoDate } from "@/lib/dashboard";
import { parsePlatformAuditScope } from "@/lib/platform-audit-scope";

const AUDIT_ACTIONS = new Set([
  "INSERT", "UPDATE", "DELETE",
  "INVITE", "ROLE_CHANGE", "ACCOUNT_DISABLE", "ACCOUNT_ENABLE", "PASSWORD_RESET",
  "SUPPORT_ACCESS_GRANTED", "SUPPORT_ACCESS_REVOKED", "SUPPORT_SESSION_START", "SUPPORT_SESSION_END",
  "LOGIN_SUCCESS", "LOGIN_FAILED", "LOGOUT", "SESSION_REFRESH", "MFA_CHANGE",
  "RLS_POLICY_CHANGE", "MIGRATION_APPLIED", "BACKUP_CREATED", "BACKUP_RESTORED", "FEATURE_FLAG_CHANGE",
  "PII_EXPORT", "PII_ACCESSED", "STUDENT_PHOTO_ACCESSED", "FINANCIAL_REPORT_EXPORT",
]);

export async function GET(request: NextRequest) {
  const auth = await requirePlatformDev(requestAccessToken(request), request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const params = request.nextUrl.searchParams;
  if (!parsePlatformAuditScope(params)) {
    return NextResponse.json({ error: "portee_invalide" }, { status: 400 });
  }

  const page = Math.max(1, Number(params.get("page") ?? 1));
  const perPage = Math.max(1, Math.min(100, Number(params.get("perPage") ?? 50)));
  const from = params.get("from");
  const to = params.get("to");
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to)) || (from && to && from > to)) {
    return NextResponse.json({ error: "periode_invalide" }, { status: 400 });
  }

  const action = params.get("action");
  if (action && !AUDIT_ACTIONS.has(action)) {
    return NextResponse.json({ error: "action_invalide" }, { status: 400 });
  }

  const entity = params.get("entity");
  const actor = params.get("actor");
  const entityId = params.get("entityId");

  try {
    const admin = createSupabaseAdmin();
    let query = admin.from("audit_logs").select(
      "id,actor_id,actor_role,action,entity_table,entity_id,created_at",
      { count: "exact" }
    ).is("school_id", null)
      .order("created_at", { ascending: false })
      .range((page - 1) * perPage, page * perPage - 1);

    if (action) query = query.eq("action", action);
    if (entity) query = query.eq("entity_table", entity);
    if (actor) query = query.eq("actor_id", actor);
    if (entityId) query = query.eq("entity_id", entityId);
    if (from) query = query.gte("created_at", `${from}T00:00:00Z`);
    if (to) query = query.lt("created_at", `${to}T23:59:59.999Z`);

    const { data, error, count } = await query;
    if (error) return NextResponse.json({ error: "journal_indisponible" }, { status: 500 });

    const response = NextResponse.json({ events: data ?? [], page, perPage, total: count ?? 0 });
    if (auth.access.session) setSessionCookies(response, auth.access.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requirePlatformDev(requestAccessToken(request), request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }
  const body = payload as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "";
  const entity_table = typeof body.entity_table === "string" ? body.entity_table : "";
  const entity_id = body.entity_id === undefined || body.entity_id === "" ? null : typeof body.entity_id === "string" ? body.entity_id : null;
  const reason = body.reason === undefined || body.reason === "" ? null : typeof body.reason === "string" ? body.reason.trim() : null;
  const old_data = body.old_data === undefined ? null : body.old_data;
  const new_data = body.new_data === undefined ? null : body.new_data;

  if (!AUDIT_ACTIONS.has(action) || !entity_table) {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }
  if (entity_id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(entity_id)) {
    return NextResponse.json({ error: "entity_id_invalide" }, { status: 400 });
  }
  if (reason !== null && reason.length > 500) {
    return NextResponse.json({ error: "raison_trop_longue" }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.rpc("log_support_action", {
      p_actor_id: auth.access.user.id,
      p_actor_role: auth.access.user.role,
      p_action: action,
      p_entity_table: entity_table,
      p_entity_id: entity_id,
      p_reason: reason,
      p_old_data: old_data,
      p_new_data: new_data,
    });
    if (error) return NextResponse.json({ error: "journal_indisponible" }, { status: 500 });

    const response = NextResponse.json({ logged: true, id: data }, { status: 201 });
    if (auth.access.session) setSessionCookies(response, auth.access.session);
    return response;
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
}