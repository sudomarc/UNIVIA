import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FACULTY_CODE = /^[A-Z]{2,6}$/;

type Context = { params: Promise<{ slug: string; facultyId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, facultyId } = await context.params;
  if (!UUID.test(facultyId)) return NextResponse.json({ error: "faculte_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const { data, error } = await access.supabase.from("faculties")
    .select("id,name,code,description,is_active,created_at").eq("id", facultyId).eq("school_id", access.school.id).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "faculte_introuvable" }, { status: 404 });

  const response = NextResponse.json({ faculty: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, facultyId } = await context.params;
  if (!UUID.test(facultyId)) return NextResponse.json({ error: "faculte_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:faculties:patch" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: curErr } = await access.supabase.from("faculties")
    .select("id,name,code,description,is_active").eq("id", facultyId).eq("school_id", access.school.id).maybeSingle();
  if (curErr) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "faculte_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 160) return NextResponse.json({ error: "nom_invalide" }, { status: 400 });
    changes.name = body.name.trim();
  }
  if (body.code !== undefined) {
    if (typeof body.code !== "string" || !FACULTY_CODE.test(body.code.trim().toUpperCase())) return NextResponse.json({ error: "code_invalide" }, { status: 400 });
    changes.code = body.code.trim().toUpperCase();
  }
  if (body.description !== undefined) {
    if (body.description === null || body.description === "") changes.description = null;
    else if (typeof body.description === "string" && body.description.trim().length <= 500) changes.description = body.description.trim();
    else return NextResponse.json({ error: "description_invalide" }, { status: 400 });
  }
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    changes.is_active = body.is_active;
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("faculties").update(changes).eq("id", facultyId).eq("school_id", access.school.id)
    .select("id,name,code,description,is_active,created_at").single();
  if (error) return NextResponse.json({ error: "modification_impossible" }, { status: 500 });

  const response = NextResponse.json({ faculty: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, facultyId } = await context.params;
  if (!UUID.test(facultyId)) return NextResponse.json({ error: "faculte_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:faculties:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { count } = await access.supabase.from("departments")
    .select("id", { count: "exact", head: true }).eq("faculty_id", facultyId).eq("school_id", access.school.id);
  if ((count ?? 0) > 0) return NextResponse.json({ error: "faculte_avec_departements" }, { status: 409 });

  const { error } = await access.supabase.from("faculties").delete().eq("id", facultyId).eq("school_id", access.school.id);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
