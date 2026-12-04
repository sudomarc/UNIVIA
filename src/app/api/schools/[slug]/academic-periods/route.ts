import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { validatePeriodInput, periodTypeAllowed, isStructureModel } from "@/lib/academic-structure";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
  textValue,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:academic-periods" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const yearId = params.get("academic_year_id");
  const programId = params.get("program_id");
  if ((yearId && !UUID_PATTERN.test(yearId)) || (programId && !UUID_PATTERN.test(programId))) {
    return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });
  }

  let query = access.supabase.from("academic_periods")
    .select("id,academic_year_id,program_id,level_id,parent_period_id,code,label,period_type,sequence,start_date,end_date,is_active,created_at")
    .eq("school_id", access.school.id);
  if (yearId) query = query.eq("academic_year_id", yearId);
  if (programId) query = query.eq("program_id", programId);
  query = query.order("sequence").order("start_date");

  const { data, error } = await query;
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { academic_periods: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:academic-periods:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const academicYearId = typeof body.academic_year_id === "string" ? body.academic_year_id : "";
  const programId = body.program_id === undefined || body.program_id === "" ? null : body.program_id;
  const levelId = body.level_id === undefined || body.level_id === "" ? null : body.level_id;
  const parentPeriodId = body.parent_period_id === undefined || body.parent_period_id === "" ? null : body.parent_period_id;
  const code = textValue(body.code, 24)?.toUpperCase() ?? "";
  const label = textValue(body.label, 160) ?? "";
  const sequence = body.sequence === undefined ? 1 : Number(body.sequence);

  const validation = validatePeriodInput({
    period_type: body.period_type,
    start_date: body.start_date,
    end_date: body.end_date,
    label,
  });
  if (!UUID_PATTERN.test(academicYearId) || !/^[A-Z0-9_-]{1,24}$/.test(code) || !validation.ok ||
      (programId !== null && (typeof programId !== "string" || !UUID_PATTERN.test(programId))) ||
      (levelId !== null && (typeof levelId !== "string" || !UUID_PATTERN.test(levelId))) ||
      (parentPeriodId !== null && (typeof parentPeriodId !== "string" || !UUID_PATTERN.test(parentPeriodId))) ||
      !Number.isInteger(sequence) || sequence < 1 || sequence > 60) {
    return tenantJson(access, { error: validation.ok ? "champs_invalides" : validation.error }, { status: 400 });
  }

  const { data: year, error: yearError } = await access.supabase.from("academic_years")
    .select("id").eq("id", academicYearId).eq("school_id", access.school.id).maybeSingle();
  if (yearError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!year) return tenantJson(access, { error: "annee_academique_introuvable" }, { status: 404 });

  let model: unknown = "custom";
  if (programId) {
    const { data: program, error: programError } = await access.supabase.from("programs")
      .select("id,structure_model").eq("id", programId).eq("school_id", access.school.id).maybeSingle();
    if (programError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!program) return tenantJson(access, { error: "programme_introuvable" }, { status: 404 });
    model = program.structure_model;
  }
  if (isStructureModel(model) && !periodTypeAllowed(model, body.period_type)) {
    return tenantJson(access, { error: "type_periode_incompatible" }, { status: 422 });
  }

  if (levelId) {
    const { data: level, error: levelError } = await access.supabase.from("academic_levels")
      .select("id,program_id").eq("id", levelId).eq("school_id", access.school.id).maybeSingle();
    if (levelError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!level) return tenantJson(access, { error: "niveau_introuvable" }, { status: 404 });
    if (level.program_id && level.program_id !== programId) {
      return tenantJson(access, { error: "niveau_hors_programme" }, { status: 422 });
    }
  }

  if (parentPeriodId) {
    const { data: parent, error: parentError } = await access.supabase.from("academic_periods")
      .select("id,academic_year_id,program_id").eq("id", parentPeriodId).eq("school_id", access.school.id).maybeSingle();
    if (parentError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!parent || parent.academic_year_id !== academicYearId || parent.program_id !== programId) {
      return tenantJson(access, { error: "periode_parente_invalide" }, { status: 422 });
    }
  }

  const { data, error } = await access.supabase.from("academic_periods").insert({
    school_id: access.school.id,
    academic_year_id: academicYearId,
    program_id: programId,
    level_id: levelId,
    parent_period_id: parentPeriodId,
    code,
    label,
    period_type: body.period_type,
    sequence,
    start_date: body.start_date,
    end_date: body.end_date,
  }).select("id,academic_year_id,program_id,level_id,parent_period_id,code,label,period_type,sequence,start_date,end_date,is_active,created_at").single();

  if (error) {
    return tenantJson(access, {
      error: error.code === "23505" ? "periode_deja_existante" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }
  return tenantJson(access, { academic_period: data }, { status: 201 });
}
