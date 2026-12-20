import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LMD_CODES = new Set(["L", "M", "D"]);
const LMD_NAMES = new Set(["Licence", "Master", "Doctorat"]);

type Context = { params: Promise<{ slug: string; levelId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, levelId } = await context.params;
  if (!UUID.test(levelId)) return NextResponse.json({ error: "niveau_lmd_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const { data, error } = await access.supabase.from("lmd_levels")
    .select("id,name,code,cycle_order,standard_duration_years,created_at").eq("id", levelId).eq("school_id", access.school.id).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "niveau_lmd_introuvable" }, { status: 404 });

  const response = NextResponse.json({ lmd_level: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, levelId } = await context.params;
  if (!UUID.test(levelId)) return NextResponse.json({ error: "niveau_lmd_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:lmd-levels:patch" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: curErr } = await access.supabase.from("lmd_levels")
    .select("id,name,code,cycle_order,standard_duration_years").eq("id", levelId).eq("school_id", access.school.id).maybeSingle();
  if (curErr) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "niveau_lmd_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !LMD_NAMES.has(body.name)) return NextResponse.json({ error: "nom_invalide" }, { status: 400 });
    changes.name = body.name;
  }
  if (body.code !== undefined) {
    if (typeof body.code !== "string" || !LMD_CODES.has(body.code)) return NextResponse.json({ error: "code_invalide" }, { status: 400 });
    changes.code = body.code;
  }
  if (body.cycle_order !== undefined) {
    const n = Number(body.cycle_order);
    if (!Number.isInteger(n) || n < 1 || n > 3) return NextResponse.json({ error: "ordre_invalide" }, { status: 400 });
    changes.cycle_order = n;
  }
  if (body.standard_duration_years !== undefined) {
    const n = Number(body.standard_duration_years);
    if (!Number.isInteger(n) || n < 1) return NextResponse.json({ error: "duree_invalide" }, { status: 400 });
    changes.standard_duration_years = n;
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("lmd_levels").update(changes).eq("id", levelId).eq("school_id", access.school.id)
    .select("id,name,code,cycle_order,standard_duration_years,created_at").single();
  if (error) return NextResponse.json({ error: "modification_impossible" }, { status: 500 });

  const response = NextResponse.json({ lmd_level: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, levelId } = await context.params;
  if (!UUID.test(levelId)) return NextResponse.json({ error: "niveau_lmd_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:lmd-levels:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { count } = await access.supabase.from("programs")
    .select("id", { count: "exact", head: true }).eq("lmd_level_id", levelId).eq("school_id", access.school.id);
  if ((count ?? 0) > 0) return NextResponse.json({ error: "niveau_lmd_avec_programmes" }, { status: 409 });

  const { error } = await access.supabase.from("lmd_levels").delete().eq("id", levelId).eq("school_id", access.school.id);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
