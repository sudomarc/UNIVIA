import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const YEAR_LABEL = /^\d{4}-\d{4}$/;

type Context = { params: Promise<{ slug: string; yearId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, yearId } = await context.params;
  if (!UUID.test(yearId)) return NextResponse.json({ error: "annee_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const { data, error } = await access.supabase.from("academic_years")
    .select("id,label,start_date,end_date,is_current,created_at")
    .eq("id", yearId).eq("school_id", access.school.id).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "annee_introuvable" }, { status: 404 });

  const response = NextResponse.json({ academic_year: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, yearId } = await context.params;
  if (!UUID.test(yearId)) return NextResponse.json({ error: "annee_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:academic-years:patch" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: curErr } = await access.supabase.from("academic_years")
    .select("id,label,start_date,end_date,is_current").eq("id", yearId).eq("school_id", access.school.id).maybeSingle();
  if (curErr) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "annee_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.label !== undefined) {
    if (typeof body.label !== "string" || !YEAR_LABEL.test(body.label.trim())) return NextResponse.json({ error: "label_invalide" }, { status: 400 });
    changes.label = body.label.trim();
  }
  if (body.start_date !== undefined) {
    if (typeof body.start_date !== "string" || !body.start_date) return NextResponse.json({ error: "date_invalide" }, { status: 400 });
    changes.start_date = body.start_date;
  }
  if (body.end_date !== undefined) {
    if (typeof body.end_date !== "string" || !body.end_date) return NextResponse.json({ error: "date_invalide" }, { status: 400 });
    changes.end_date = body.end_date;
  }
  const makeCurrent = body.is_current === true;
  if (body.is_current !== undefined && typeof body.is_current !== "boolean") return NextResponse.json({ error: "statut_invalide" }, { status: 400 });

  if (Object.keys(changes).length === 0 && body.is_current === undefined) {
    return NextResponse.json({ error: "aucune_modification" }, { status: 400 });
  }

  if (makeCurrent) {
    await access.supabase.from("academic_years").update({ is_current: false })
      .eq("school_id", access.school.id).eq("is_current", true).neq("id", yearId);
    changes.is_current = true;
  } else if (body.is_current === false) {
    changes.is_current = false;
  }

  const { data, error } = await access.supabase.from("academic_years").update(changes)
    .eq("id", yearId).eq("school_id", access.school.id)
    .select("id,label,start_date,end_date,is_current,created_at").single();
  if (error) return NextResponse.json({ error: "modification_impossible" }, { status: 500 });

  const response = NextResponse.json({ academic_year: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, yearId } = await context.params;
  if (!UUID.test(yearId)) return NextResponse.json({ error: "annee_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:academic-years:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { count } = await access.supabase.from("semesters")
    .select("id", { count: "exact", head: true }).eq("academic_year_id", yearId).eq("school_id", access.school.id);
  if ((count ?? 0) > 0) {
    return NextResponse.json({ error: "annee_avec_semestres" }, { status: 409 });
  }

  const { error } = await access.supabase.from("academic_years").delete().eq("id", yearId).eq("school_id", access.school.id);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
