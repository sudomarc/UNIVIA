import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
  textValue,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };
const TYPES = new Set(["examen_terminal", "controle_continu", "rattrapage", "projet", "memoire", "stage", "oral"]);

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:assessment-components" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const versionId = request.nextUrl.searchParams.get("curriculum_version_id");
  if (!UUID_PATTERN.test(versionId ?? "")) {
    return tenantJson(access, { error: "version_maquette_requise" }, { status: 400 });
  }

  const { data, error } = await access.supabase.from("assessment_components")
    .select("id,curriculum_version_id,ue_id,ec_id,academic_period_id,semester_id,code,label,assessment_type,coefficient,max_score,weight,is_active,created_at")
    .eq("school_id", access.school.id)
    .eq("curriculum_version_id", versionId)
    .order("code");
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { assessment_components: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:assessment-components:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const versionId = typeof body.curriculum_version_id === "string" ? body.curriculum_version_id : "";
  const ueId = body.ue_id === undefined || body.ue_id === "" ? null : body.ue_id;
  const ecId = body.ec_id === undefined || body.ec_id === "" ? null : body.ec_id;
  const periodId = body.academic_period_id === undefined || body.academic_period_id === "" ? null : body.academic_period_id;
  const semesterId = body.semester_id === undefined || body.semester_id === "" ? null : body.semester_id;
  const code = textValue(body.code, 32)?.toUpperCase() ?? "";
  const label = textValue(body.label, 160) ?? "";
  const assessmentType = typeof body.assessment_type === "string" ? body.assessment_type : "examen_terminal";
  const coefficient = Number(body.coefficient);
  const maxScore = body.max_score === undefined ? 20 : Number(body.max_score);
  const weight = body.weight === undefined || body.weight === null || body.weight === "" ? null : Number(body.weight);

  if (!UUID_PATTERN.test(versionId) || (ueId === null && ecId === null) ||
      (ueId !== null && (typeof ueId !== "string" || !UUID_PATTERN.test(ueId))) ||
      (ecId !== null && (typeof ecId !== "string" || !UUID_PATTERN.test(ecId))) ||
      (periodId !== null && (typeof periodId !== "string" || !UUID_PATTERN.test(periodId))) ||
      (semesterId !== null && (typeof semesterId !== "string" || !UUID_PATTERN.test(semesterId))) ||
      periodId !== null && semesterId !== null ||
      !code || !label || !TYPES.has(assessmentType) ||
      !Number.isFinite(coefficient) || coefficient <= 0 || coefficient > 100 ||
      !Number.isFinite(maxScore) || maxScore <= 0 || maxScore > 1000 ||
      (weight !== null && (!Number.isFinite(weight) || weight <= 0 || weight > 100))) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const { data: version, error: versionError } = await access.supabase.from("curriculum_versions")
    .select("id,program_id,academic_year_id").eq("id", versionId).maybeSingle();
  if (versionError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!version) return tenantJson(access, { error: "maquette_introuvable" }, { status: 404 });

  const { data: program, error: programError } = await access.supabase.from("programs")
    .select("id").eq("id", version.program_id).eq("school_id", access.school.id).maybeSingle();
  if (programError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!program) return tenantJson(access, { error: "maquette_introuvable" }, { status: 404 });

  if (ueId) {
    const { data: ue, error } = await access.supabase.from("ues")
      .select("id,curriculum_version_id").eq("id", ueId).eq("curriculum_version_id", versionId).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!ue) return tenantJson(access, { error: "ue_introuvable" }, { status: 404 });
  }
  if (ecId) {
    const { data: ec, error } = await access.supabase.from("ecs").select("id,ue_id").eq("id", ecId).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!ec) return tenantJson(access, { error: "ec_introuvable" }, { status: 404 });
    if (ueId && ec.ue_id !== ueId) return tenantJson(access, { error: "ec_hors_ue" }, { status: 422 });
    if (!ueId) {
      const { data: parentUe, error: parentError } = await access.supabase.from("ues")
        .select("id,curriculum_version_id").eq("id", ec.ue_id).eq("curriculum_version_id", versionId).maybeSingle();
      if (parentError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
      if (!parentUe) return tenantJson(access, { error: "ec_introuvable" }, { status: 404 });
    }
  }

  if (periodId) {
    const { data: period, error } = await access.supabase.from("academic_periods")
      .select("id,academic_year_id").eq("id", periodId).eq("school_id", access.school.id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!period || period.academic_year_id !== version.academic_year_id) {
      return tenantJson(access, { error: "periode_invalide" }, { status: 404 });
    }
  }
  if (semesterId) {
    const { data: semester, error } = await access.supabase.from("semesters")
      .select("id,academic_year_id").eq("id", semesterId).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!semester || semester.academic_year_id !== version.academic_year_id) {
      return tenantJson(access, { error: "semestre_invalide" }, { status: 404 });
    }
  }

  const { data, error } = await access.supabase.from("assessment_components").insert({
    school_id: access.school.id,
    curriculum_version_id: versionId,
    ue_id: ueId,
    ec_id: ecId,
    academic_period_id: periodId,
    semester_id: semesterId,
    code,
    label,
    assessment_type: assessmentType,
    coefficient,
    max_score: maxScore,
    weight,
  }).select("id,curriculum_version_id,ue_id,ec_id,academic_period_id,semester_id,code,label,assessment_type,coefficient,max_score,weight,is_active,created_at").single();

  if (error) {
    return tenantJson(access, {
      error: error.code === "23505" ? "evaluation_deja_existante" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }
  return tenantJson(access, { assessment_component: data }, { status: 201 });
}
