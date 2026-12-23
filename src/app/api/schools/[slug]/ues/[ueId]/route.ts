import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UE_CODE = /^[A-Z0-9][A-Z0-9_-]{0,39}$/;

type Context = { params: Promise<{ slug: string; ueId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, ueId } = await context.params;
  if (!UUID.test(ueId)) return NextResponse.json({ error: "ue_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const { data, error } = await access.supabase.from("ues")
    .select("id,curriculum_version_id,semester_id,academic_period_id,level_id,unit_type,code,name,credits,is_mandatory,department_id,coordinator_teacher_id,description,volume_horaire_cm,volume_horaire_td,volume_horaire_tp,created_at")
    .eq("id", ueId).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "ue_introuvable" }, { status: 404 });

  const response = NextResponse.json({ ue: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, ueId } = await context.params;
  if (!UUID.test(ueId)) return NextResponse.json({ error: "ue_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:ues:patch" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: curErr } = await access.supabase.from("ues")
    .select("id,code,name,credits,is_mandatory,description,volume_horaire_cm,volume_horaire_td,volume_horaire_tp,coordinator_teacher_id").eq("id", ueId).maybeSingle();
  if (curErr) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "ue_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};
  if (body.code !== undefined) {
    if (typeof body.code !== "string" || !UE_CODE.test(body.code.trim().toUpperCase())) return NextResponse.json({ error: "code_invalide" }, { status: 400 });
    changes.code = body.code.trim().toUpperCase();
  }
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 160) return NextResponse.json({ error: "nom_invalide" }, { status: 400 });
    changes.name = body.name.trim();
  }
  if (body.credits !== undefined) {
    if (body.credits === null || body.credits === "") changes.credits = null;
    else {
      const n = Number(body.credits);
      if (!Number.isInteger(n) || n < 1 || n > 60) return NextResponse.json({ error: "credits_invalide" }, { status: 400 });
      changes.credits = n;
    }
  }
  if (body.is_mandatory !== undefined) {
    if (typeof body.is_mandatory !== "boolean") return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    changes.is_mandatory = body.is_mandatory;
  }
  if (body.description !== undefined) {
    if (body.description === null || body.description === "") changes.description = null;
    else if (typeof body.description === "string" && body.description.trim().length <= 500) changes.description = body.description.trim();
    else return NextResponse.json({ error: "description_invalide" }, { status: 400 });
  }
  for (const f of ["volume_horaire_cm", "volume_horaire_td", "volume_horaire_tp"] as const) {
    if (body[f] !== undefined) {
      const n = Number(body[f]);
      if (!Number.isInteger(n) || n < 0 || n > 2000) return NextResponse.json({ error: "volume_invalide" }, { status: 400 });
      changes[f] = n;
    }
  }
  if (body.coordinator_teacher_id !== undefined) {
    if (body.coordinator_teacher_id === null || body.coordinator_teacher_id === "") changes.coordinator_teacher_id = null;
    else if (typeof body.coordinator_teacher_id === "string" && UUID.test(body.coordinator_teacher_id)) changes.coordinator_teacher_id = body.coordinator_teacher_id;
    else return NextResponse.json({ error: "enseignant_invalide" }, { status: 400 });
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("ues").update(changes).eq("id", ueId)
    .select("id,curriculum_version_id,semester_id,academic_period_id,level_id,unit_type,code,name,credits,is_mandatory,department_id,coordinator_teacher_id,description,volume_horaire_cm,volume_horaire_td,volume_horaire_tp,created_at").single();
  if (error) return NextResponse.json({ error: "modification_impossible" }, { status: 500 });

  const response = NextResponse.json({ ue: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, ueId } = await context.params;
  if (!UUID.test(ueId)) return NextResponse.json({ error: "ue_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:ues:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { count } = await access.supabase.from("ecs")
    .select("id", { count: "exact", head: true }).eq("ue_id", ueId);
  if ((count ?? 0) > 0) return NextResponse.json({ error: "ue_avec_ecs" }, { status: 409 });

  const { error } = await access.supabase.from("ues").delete().eq("id", ueId);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
