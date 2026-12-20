import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ slug: string; versionId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, versionId } = await context.params;
  if (!UUID.test(versionId)) return NextResponse.json({ error: "version_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const { data, error } = await access.supabase.from("curriculum_versions")
    .select("id,program_id,version,academic_year_id,effective_from,effective_to,total_credits,is_published,created_at")
    .eq("id", versionId).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "version_introuvable" }, { status: 404 });

  const response = NextResponse.json({ curriculum_version: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, versionId } = await context.params;
  if (!UUID.test(versionId)) return NextResponse.json({ error: "version_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:curriculum-versions:patch" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: curErr } = await access.supabase.from("curriculum_versions")
    .select("id,version,academic_year_id,effective_from,effective_to,total_credits,is_published").eq("id", versionId).maybeSingle();
  if (curErr) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "version_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.version !== undefined) {
    if (typeof body.version !== "string" || !body.version.trim()) return NextResponse.json({ error: "version_invalide" }, { status: 400 });
    changes.version = body.version.trim();
  }
  if (body.academic_year_id !== undefined) {
    if (typeof body.academic_year_id !== "string" || !UUID.test(body.academic_year_id)) return NextResponse.json({ error: "annee_invalide" }, { status: 400 });
    changes.academic_year_id = body.academic_year_id;
  }
  if (body.effective_from !== undefined) {
    if (typeof body.effective_from !== "string" || !body.effective_from) return NextResponse.json({ error: "date_invalide" }, { status: 400 });
    changes.effective_from = body.effective_from;
  }
  if (body.effective_to !== undefined) {
    if (body.effective_to === null || body.effective_to === "") changes.effective_to = null;
    else if (typeof body.effective_to === "string") changes.effective_to = body.effective_to;
    else return NextResponse.json({ error: "date_invalide" }, { status: 400 });
  }
  if (body.total_credits !== undefined) {
    if (body.total_credits === null || body.total_credits === "") changes.total_credits = null;
    else {
      const n = Number(body.total_credits);
      if (!Number.isInteger(n) || n < 0 || n > 2000) return NextResponse.json({ error: "credits_invalide" }, { status: 400 });
      changes.total_credits = n;
    }
  }
  if (body.is_published !== undefined) {
    if (typeof body.is_published !== "boolean") return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    changes.is_published = body.is_published;
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("curriculum_versions").update(changes).eq("id", versionId)
    .select("id,program_id,version,academic_year_id,effective_from,effective_to,total_credits,is_published,created_at").single();
  if (error) return NextResponse.json({ error: "modification_impossible" }, { status: 500 });

  const response = NextResponse.json({ curriculum_version: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, versionId } = await context.params;
  if (!UUID.test(versionId)) return NextResponse.json({ error: "version_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:curriculum-versions:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { count: ueCount } = await access.supabase.from("ues")
    .select("id", { count: "exact", head: true }).eq("curriculum_version_id", versionId);
  if ((ueCount ?? 0) > 0) return NextResponse.json({ error: "version_avec_ues" }, { status: 409 });

  const { error } = await access.supabase.from("curriculum_versions").delete().eq("id", versionId);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
