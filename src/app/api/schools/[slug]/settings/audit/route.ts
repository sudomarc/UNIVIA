import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { applyRateLimit } from "@/lib/rate-limit";
import { canManageSettings } from "@/lib/settings-hub";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { fetchSettingsAudit } from "../audit-query";

type Context = { params: Promise<{ slug: string }> };

/**
 * GET /api/schools/[slug]/settings/audit — journal d'audit (synthèse).
 * Director/admin uniquement, propre école, 20 dernières entrées.
 * Aucun verrou d'abonnement.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!canManageSettings(access.role)) {
    return NextResponse.json({ error: "permission_parametres_requise" }, { status: 403 });
  }

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:settings:audit" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { audit, error } = await fetchSettingsAudit(access, 20);
  if (error) return NextResponse.json({ error: "audit_indisponible" }, { status: 500 });

  const response = NextResponse.json({ audit });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

/**
 * DELETE /api/schools/[slug]/settings/audit — effacer le journal.
 * Directeur uniquement, propre école. Une ligne de trace reste
 * (qui a effacé, combien d'entrées) : le nettoyage n'est jamais invisible.
 */
export async function DELETE(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await resolveSchoolAccess(
    requestAccessToken(request),
    slug,
    request.cookies.get(REFRESH_COOKIE)?.value
  );
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (access.role !== "director") {
    return NextResponse.json({ error: "directeur_requis" }, { status: 403 });
  }
  const rl = applyRateLimit(request, { max: 5, windowMs: 60_000, keyPrefix: "tenant:settings:audit:clear" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const admin = createSupabaseAdmin();
  const { count, error: countError } = await admin
    .from("audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("school_id", access.school.id);
  if (countError) return NextResponse.json({ error: "audit_indisponible" }, { status: 500 });

  const { error: deleteError } = await admin
    .from("audit_logs")
    .delete()
    .eq("school_id", access.school.id);
  if (deleteError) return NextResponse.json({ error: "audit_indisponible" }, { status: 500 });

  await admin.from("audit_logs").insert({
    school_id: access.school.id,
    actor_id: access.userId ?? null,
    actor_role: access.role,
    action: "DELETE",
    entity_table: "audit_logs",
    entity_id: null,
  });

  const response = NextResponse.json({ ok: true, cleared: count ?? 0 });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
