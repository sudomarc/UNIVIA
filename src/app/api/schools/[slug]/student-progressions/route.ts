import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };
const OUTCOMES = new Set(["admitted", "repeating", "deferred", "graduated", "withdrawn"]);

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:student-progressions" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const yearId = request.nextUrl.searchParams.get("academic_year_id");
  if (yearId && !UUID_PATTERN.test(yearId)) {
    return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });
  }

  let query = access.supabase.from("student_progressions")
    .select("id,path_id,academic_year_id,level_id,outcome,decision_at,decided_by,result_id,notes,created_at")
    .eq("school_id", access.school.id);
  if (yearId) query = query.eq("academic_year_id", yearId);
  query = query.order("decision_at", { ascending: false });

  const { data, error } = await query;
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { student_progressions: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:student-progressions:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const pathId = typeof body.path_id === "string" ? body.path_id : "";
  const yearId = typeof body.academic_year_id === "string" ? body.academic_year_id : "";
  const levelId = body.level_id === undefined || body.level_id === "" ? null : body.level_id;
  const resultId = body.result_id === undefined || body.result_id === "" ? null : body.result_id;
  const outcome = typeof body.outcome === "string" ? body.outcome : "";
  const notes = body.notes === undefined || body.notes === "" ? null : typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) : null;

  if (!UUID_PATTERN.test(pathId) || !UUID_PATTERN.test(yearId) || !OUTCOMES.has(outcome) ||
      (levelId !== null && (typeof levelId !== "string" || !UUID_PATTERN.test(levelId))) ||
      (resultId !== null && (typeof resultId !== "string" || !UUID_PATTERN.test(resultId)))) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const [{ data: path, error: pathError }, { data: year, error: yearError }] = await Promise.all([
    access.supabase.from("student_academic_paths")
      .select("id,student_id,program_id").eq("id", pathId).eq("school_id", access.school.id).maybeSingle(),
    access.supabase.from("academic_years")
      .select("id").eq("id", yearId).eq("school_id", access.school.id).maybeSingle(),
  ]);
  if (pathError || yearError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!path || !year) return tenantJson(access, { error: "ressource_introuvable" }, { status: 404 });

  if (levelId) {
    const { data: level, error } = await access.supabase.from("academic_levels")
      .select("id,program_id").eq("id", levelId).eq("school_id", access.school.id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!level || (level.program_id && level.program_id !== path.program_id)) {
      return tenantJson(access, { error: "niveau_invalide" }, { status: 404 });
    }
  }

  if (resultId) {
    const { data: result, error } = await access.supabase.from("student_results")
      .select("id,student_id,status").eq("id", resultId).eq("school_id", access.school.id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!result || result.student_id !== path.student_id) {
      return tenantJson(access, { error: "resultat_invalide" }, { status: 422 });
    }
    if (result.status !== "validated" && result.status !== "published") {
      return tenantJson(access, { error: "resultat_non_valide" }, { status: 422 });
    }
  }

  const { data, error } = await access.supabase.from("student_progressions").insert({
    school_id: access.school.id,
    path_id: pathId,
    academic_year_id: yearId,
    level_id: levelId,
    outcome,
    decided_by: access.userId,
    result_id: resultId,
    notes,
  }).select("id,path_id,academic_year_id,level_id,outcome,decision_at,decided_by,result_id,notes,created_at").single();

  if (error) {
    return tenantJson(access, {
      error: error.code === "23505" ? "decision_deja_enregistree" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }
  return tenantJson(access, { student_progression: data }, { status: 201 });
}
