import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:academic-paths" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const studentId = params.get("student_id");
  const programId = params.get("program_id");
  if ((studentId && !UUID_PATTERN.test(studentId)) || (programId && !UUID_PATTERN.test(programId))) {
    return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });
  }

  let query = access.supabase.from("student_academic_paths")
    .select("id,student_id,program_id,entry_academic_year_id,entry_level_id,status,created_at")
    .eq("school_id", access.school.id);
  if (studentId) query = query.eq("student_id", studentId);
  if (programId) query = query.eq("program_id", programId);
  query = query.order("created_at", { ascending: false });

  const { data, error } = await query;
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });

  let progressions: unknown[] = [];
  if (data?.length) {
    const { data: progressionRows, error: progressionError } = await access.supabase
      .from("student_progressions")
      .select("id,path_id,academic_year_id,level_id,outcome,decision_at,decided_by,result_id,notes,created_at")
      .eq("school_id", access.school.id)
      .in("path_id", data.map((row) => row.id))
      .order("decision_at", { ascending: false });
    if (progressionError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    progressions = progressionRows ?? [];
  }

  return tenantJson(access, { student_academic_paths: data ?? [], student_progressions: progressions });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:academic-paths:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const studentId = typeof body.student_id === "string" ? body.student_id : "";
  const programId = typeof body.program_id === "string" ? body.program_id : "";
  const entryYearId = typeof body.entry_academic_year_id === "string" ? body.entry_academic_year_id : "";
  const entryLevelId = body.entry_level_id === undefined || body.entry_level_id === "" ? null : body.entry_level_id;

  if (!UUID_PATTERN.test(studentId) || !UUID_PATTERN.test(programId) || !UUID_PATTERN.test(entryYearId) ||
      (entryLevelId !== null && (typeof entryLevelId !== "string" || !UUID_PATTERN.test(entryLevelId)))) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const [{ data: student, error: studentError }, { data: program, error: programError }, { data: year, error: yearError }] = await Promise.all([
    access.supabase.from("students").select("id").eq("id", studentId).eq("school_id", access.school.id).maybeSingle(),
    access.supabase.from("programs").select("id").eq("id", programId).eq("school_id", access.school.id).maybeSingle(),
    access.supabase.from("academic_years").select("id").eq("id", entryYearId).eq("school_id", access.school.id).maybeSingle(),
  ]);
  if (studentError || programError || yearError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!student || !program || !year) return tenantJson(access, { error: "ressource_introuvable" }, { status: 404 });

  if (entryLevelId) {
    const { data: level, error } = await access.supabase.from("academic_levels")
      .select("id,program_id").eq("id", entryLevelId).eq("school_id", access.school.id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!level || (level.program_id && level.program_id !== programId)) {
      return tenantJson(access, { error: "niveau_invalide" }, { status: 404 });
    }
  }

  const { data, error } = await access.supabase.from("student_academic_paths").insert({
    school_id: access.school.id,
    student_id: studentId,
    program_id: programId,
    entry_academic_year_id: entryYearId,
    entry_level_id: entryLevelId,
    status: "active",
  }).select("id,student_id,program_id,entry_academic_year_id,entry_level_id,status,created_at").single();

  if (error) {
    return tenantJson(access, {
      error: error.code === "23505" ? "parcours_deja_existant" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }
  return tenantJson(access, { student_academic_path: data }, { status: 201 });
}
