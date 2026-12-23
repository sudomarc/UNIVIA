import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { applyRateLimit } from "@/lib/rate-limit";
import { validateProgramStructure } from "@/lib/academic-structure";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROGRAM_CODE = /^[A-Z]{2,10}$/;

type Context = { params: Promise<{ slug: string; programId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, programId } = await context.params;
  if (!UUID.test(programId)) return NextResponse.json({ error: "programme_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_read")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const { data, error } = await access.supabase.from("programs")
    .select("id,department_id,lmd_level_id,name,code,degree_type,degree_label,accreditor,structure_model,structure_config,standard_duration_semesters,duration_periods,total_credits,credits_required,is_active,created_at")
    .eq("id", programId).eq("school_id", access.school.id).maybeSingle();
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "programme_introuvable" }, { status: 404 });

  const response = NextResponse.json({ program: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, programId } = await context.params;
  if (!UUID.test(programId)) return NextResponse.json({ error: "programme_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:programs:patch" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "corps_invalide" }, { status: 400 }); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  const body = payload as Record<string, unknown>;

  const { data: current, error: curErr } = await access.supabase.from("programs")
    .select("id,name,code,degree_type,degree_label,accreditor,structure_model,structure_config,standard_duration_semesters,duration_periods,total_credits,credits_required,is_active,lmd_level_id")
    .eq("id", programId).eq("school_id", access.school.id).maybeSingle();
  if (curErr) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!current) return NextResponse.json({ error: "programme_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 160) return NextResponse.json({ error: "nom_invalide" }, { status: 400 });
    changes.name = body.name.trim();
  }
  if (body.code !== undefined) {
    if (typeof body.code !== "string" || !PROGRAM_CODE.test(body.code.trim().toUpperCase())) return NextResponse.json({ error: "code_invalide" }, { status: 400 });
    changes.code = body.code.trim().toUpperCase();
  }
  if (body.degree_label !== undefined) {
    if (body.degree_label !== null && (typeof body.degree_label !== "string" || body.degree_label.trim().length > 120)) return NextResponse.json({ error: "diplome_invalide" }, { status: 400 });
    changes.degree_label = typeof body.degree_label === "string" ? body.degree_label.trim() || null : null;
  }
  if (body.accreditor !== undefined) {
    if (body.accreditor !== null && (typeof body.accreditor !== "string" || body.accreditor.trim().length > 160)) return NextResponse.json({ error: "agrement_invalide" }, { status: 400 });
    changes.accreditor = typeof body.accreditor === "string" ? body.accreditor.trim() || null : null;
  }
  if (body.standard_duration_semesters !== undefined) {
    if (body.standard_duration_semesters === null || body.standard_duration_semesters === "") changes.standard_duration_semesters = null;
    else {
      const n = Number(body.standard_duration_semesters);
      if (!Number.isInteger(n) || n < 1 || n > 60) return NextResponse.json({ error: "duree_invalide" }, { status: 400 });
      changes.standard_duration_semesters = n;
    }
  }
  if (body.total_credits !== undefined) {
    if (body.total_credits === null || body.total_credits === "") changes.total_credits = null;
    else {
      const n = Number(body.total_credits);
      if (!Number.isInteger(n) || n < 0 || n > 2000) return NextResponse.json({ error: "credits_invalide" }, { status: 400 });
      changes.total_credits = n;
    }
  }
  if (body.credits_required !== undefined) {
    if (body.credits_required === null || body.credits_required === "") changes.credits_required = null;
    else {
      const n = Number(body.credits_required);
      if (!Number.isInteger(n) || n < 0 || n > 2000) return NextResponse.json({ error: "credits_invalide" }, { status: 400 });
      changes.credits_required = n;
    }
  }
  if (body.duration_periods !== undefined) {
    if (body.duration_periods === null || body.duration_periods === "") changes.duration_periods = null;
    else {
      const n = Number(body.duration_periods);
      if (!Number.isInteger(n) || n < 1 || n > 200) return NextResponse.json({ error: "periodes_invalide" }, { status: 400 });
      changes.duration_periods = n;
    }
  }
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") return NextResponse.json({ error: "statut_invalide" }, { status: 400 });
    changes.is_active = body.is_active;
  }

  // Re-validation structurelle si un champ structurel change.
  const structuralChanged = body.total_credits !== undefined || body.duration_periods !== undefined;
  if (structuralChanged) {
    const structure = validateProgramStructure({
      structure_model: current.structure_model,
      degree_type: current.degree_type,
      lmd_level_id: current.lmd_level_id,
      total_credits: (changes.total_credits !== undefined ? changes.total_credits : current.total_credits) ?? undefined,
      duration_periods: (changes.duration_periods !== undefined ? changes.duration_periods : current.duration_periods) ?? undefined,
      structure_config: current.structure_config,
    });
    if (!structure.ok) return NextResponse.json({ error: structure.error }, { status: 400 });
  }

  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("programs").update(changes)
    .eq("id", programId).eq("school_id", access.school.id)
    .select("id,department_id,lmd_level_id,name,code,degree_type,degree_label,accreditor,structure_model,structure_config,standard_duration_semesters,duration_periods,total_credits,credits_required,is_active,created_at").single();
  if (error) return NextResponse.json({ error: "modification_impossible" }, { status: 500 });

  const response = NextResponse.json({ program: data });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, programId } = await context.params;
  if (!UUID.test(programId)) return NextResponse.json({ error: "programme_invalide" }, { status: 400 });
  const auth = await resolveSchoolAccess(requestAccessToken(request), slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { access } = auth;
  if (!roleCanAccess(access.role, "academic_write")) return NextResponse.json({ error: "permission_academique_requise" }, { status: 403 });

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:programs:delete" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const { count: cvCount } = await access.supabase.from("curriculum_versions")
    .select("id", { count: "exact", head: true }).eq("program_id", programId).eq("school_id", access.school.id);
  if ((cvCount ?? 0) > 0) return NextResponse.json({ error: "programme_avec_maquettes" }, { status: 409 });

  const { count: sgCount } = await access.supabase.from("student_groups")
    .select("id", { count: "exact", head: true }).eq("program_id", programId).eq("school_id", access.school.id);
  if ((sgCount ?? 0) > 0) return NextResponse.json({ error: "programme_avec_groupes" }, { status: 409 });

  const { error } = await access.supabase.from("programs").delete().eq("id", programId).eq("school_id", access.school.id);
  if (error) return NextResponse.json({ error: "suppression_impossible" }, { status: 500 });

  const response = NextResponse.json({ ok: true });
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
