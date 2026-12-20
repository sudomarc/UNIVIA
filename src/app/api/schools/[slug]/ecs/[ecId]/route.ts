import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EC_CODE = /^[A-Z0-9][A-Z0-9_-]{0,39}$/;
const EVAL_TYPES = new Set(["cc", "examen", "tp", "projet", "oral"]);

type Context = { params: Promise<{ slug: string; ecId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, ecId } = await context.params;
  if (!UUID.test(ecId)) return NextResponse.json({ error: "ec_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const { data, error } = await access.supabase.from("ecs")
    .select("id,ue_id,code,name,credits,volume_horaire_cm,volume_horaire_td,volume_horaire_tp,teacher_id,salle_id,evaluation_type,created_at")
    .eq("id", ecId).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "ec_introuvable" }, { status: 404 });

  const response = NextResponse.json({ ec: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, ecId } = await context.params;
  if (!UUID.test(ecId)) return NextResponse.json({ error: "ec_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:ecs:patch" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: curErr } = await access.supabase.from("ecs")
    .select("id,code,name,credits,volume_horaire_cm,volume_horaire_td,volume_horaire_tp,teacher_id,salle_id,evaluation_type").eq("id", ecId).maybeSingle();
  if (curErr) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "ec_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.code !== undefined) {
    if (typeof body.code !== "string" || !EC_CODE.test(body.code.trim().toUpperCase())) return NextResponse.json({ error: "code_invalide" }, { status: 400 });
    changes.code = body.code.trim().toUpperCase();
  }
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 160) return NextResponse.json({ error: "nom_invalide" }, { status: 400 });
    changes.name = body.name.trim();
  }
  if (body.credits !== undefined) {
    const n = Number(body.credits);
    if (!Number.isInteger(n) || n < 1 || n > 30) return NextResponse.json({ error: "credits_invalide" }, { status: 400 });
    changes.credits = n;
  }
  for (const f of ["volume_horaire_cm", "volume_horaire_td", "volume_horaire_tp"] as const) {
    if (body[f] !== undefined) {
      const n = Number(body[f]);
      if (!Number.isInteger(n) || n < 0 || n > 2000) return NextResponse.json({ error: "volume_invalide" }, { status: 400 });
      changes[f] = n;
    }
  }
  if (body.teacher_id !== undefined) {
    if (body.teacher_id === null || body.teacher_id === "") changes.teacher_id = null;
    else if (typeof body.teacher_id === "string" && UUID.test(body.teacher_id)) changes.teacher_id = body.teacher_id;
    else return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
  }
  if (body.salle_id !== undefined) {
    if (body.salle_id === null || body.salle_id === "") changes.salle_id = null;
    else if (typeof body.salle_id === "string" && UUID.test(body.salle_id)) changes.salle_id = body.salle_id;
    else return NextResponse.json({ error: "salle_invalide" }, { status: 400 });
  }
  if (body.evaluation_type !== undefined) {
    if (body.evaluation_type === null || body.evaluation_type === "") changes.evaluation_type = null;
    else if (typeof body.evaluation_type === "string" && EVAL_TYPES.has(body.evaluation_type)) changes.evaluation_type = body.evaluation_type;
    else return NextResponse.json({ error: "evaluation_invalide" }, { status: 400 });
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("ecs").update(changes).eq("id", ecId)
    .select("id,ue_id,code,name,credits,volume_horaire_cm,volume_horaire_td,volume_horaire_tp,teacher_id,salle_id,evaluation_type,created_at").single();
  if (error) return NextResponse.json({ error: "modification_impossible" }, { status: 500 });

  const response = NextResponse.json({ ec: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, ecId } = await context.params;
  if (!UUID.test(ecId)) return NextResponse.json({ error: "ec_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:ecs:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { count } = await access.supabase.from("teaching_assignments")
    .select("id", { count: "exact", head: true }).eq("ec_id", ecId);
  if ((count ?? 0) > 0) return NextResponse.json({ error: "ec_avec_affectations" }, { status: 409 });

  const { error } = await access.supabase.from("ecs").delete().eq("id", ecId);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
