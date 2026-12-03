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

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:student-groups" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const yearId = params.get("academic_year_id");
  const programId = params.get("program_id");
  if ((yearId && !UUID_PATTERN.test(yearId)) || (programId && !UUID_PATTERN.test(programId))) {
    return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });
  }

  let query = access.supabase.from("student_groups")
    .select("id,academic_year_id,program_id,level_id,curriculum_version_id,code,name,capacity,is_active,created_at")
    .eq("school_id", access.school.id);
  if (yearId) query = query.eq("academic_year_id", yearId);
  if (programId) query = query.eq("program_id", programId);
  query = query.order("name");

  const { data, error } = await query;
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { student_groups: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:student-groups:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const academicYearId = typeof body.academic_year_id === "string" ? body.academic_year_id : "";
  const programId = typeof body.program_id === "string" ? body.program_id : "";
  const levelId = body.level_id === undefined || body.level_id === "" ? null : body.level_id;
  const versionId = body.curriculum_version_id === undefined || body.curriculum_version_id === "" ? null : body.curriculum_version_id;
  const code = textValue(body.code, 24)?.toUpperCase() ?? "";
  const name = textValue(body.name, 160) ?? "";
  const capacity = body.capacity === undefined || body.capacity === null || body.capacity === "" ? null : Number(body.capacity);

  if (!UUID_PATTERN.test(academicYearId) || !UUID_PATTERN.test(programId) ||
      !/^[A-Z0-9_-]{1,24}$/.test(code) || !name ||
      (levelId !== null && (typeof levelId !== "string" || !UUID_PATTERN.test(levelId))) ||
      (versionId !== null && (typeof versionId !== "string" || !UUID_PATTERN.test(versionId))) ||
      (capacity !== null && (!Number.isInteger(capacity) || capacity <= 0 || capacity > 10000))) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  const [{ data: year, error: yearError }, { data: program, error: programError }] = await Promise.all([
    access.supabase.from("academic_years").select("id").eq("id", academicYearId).eq("school_id", access.school.id).maybeSingle(),
    access.supabase.from("programs").select("id").eq("id", programId).eq("school_id", access.school.id).maybeSingle(),
  ]);
  if (yearError || programError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!year || !program) return tenantJson(access, { error: "ressource_introuvable" }, { status: 404 });

  if (levelId) {
    const { data: level, error } = await access.supabase.from("academic_levels")
      .select("id,program_id").eq("id", levelId).eq("school_id", access.school.id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!level || (level.program_id && level.program_id !== programId)) {
      return tenantJson(access, { error: "niveau_invalide" }, { status: 404 });
    }
  }

  if (versionId) {
    const { data: version, error } = await access.supabase.from("curriculum_versions")
      .select("id,program_id,academic_year_id").eq("id", versionId)
      .eq("program_id", programId).eq("academic_year_id", academicYearId).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!version) return tenantJson(access, { error: "maquette_invalide" }, { status: 404 });
  }

  const { data, error } = await access.supabase.from("student_groups").insert({
    school_id: access.school.id,
    academic_year_id: academicYearId,
    program_id: programId,
    level_id: levelId,
    curriculum_version_id: versionId,
    code,
    name,
    capacity,
  }).select("id,academic_year_id,program_id,level_id,curriculum_version_id,code,name,capacity,is_active,created_at").single();

  if (error) {
    return tenantJson(access, {
      error: error.code === "23505" ? "groupe_deja_existant" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }
  return tenantJson(access, { student_group: data }, { status: 201 });
}
