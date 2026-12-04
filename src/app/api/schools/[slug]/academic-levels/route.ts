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

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:academic-levels" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const programId = request.nextUrl.searchParams.get("program_id");
  const cycleId = request.nextUrl.searchParams.get("cycle_id");
  if ((programId && !UUID_PATTERN.test(programId)) || (cycleId && !UUID_PATTERN.test(cycleId))) {
    return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });
  }

  let query = access.supabase.from("academic_levels")
    .select("id,cycle_id,program_id,code,name,sort_order,duration_periods,credits_required,is_active,created_at")
    .eq("school_id", access.school.id);
  if (programId) query = query.eq("program_id", programId);
  if (cycleId) query = query.eq("cycle_id", cycleId);
  query = query.order("sort_order").order("name");

  const { data, error } = await query;
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  return tenantJson(access, { academic_levels: data ?? [] });
}

export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:academic-levels:create" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const code = textValue(body.code, 16)?.toUpperCase() ?? "";
  const name = textValue(body.name, 160) ?? "";
  const programId = body.program_id === undefined || body.program_id === "" ? null : body.program_id;
  const cycleId = body.cycle_id === undefined || body.cycle_id === "" ? null : body.cycle_id;
  const sortOrder = body.sort_order === undefined ? 0 : Number(body.sort_order);
  const durationPeriods = body.duration_periods === undefined || body.duration_periods === null || body.duration_periods === ""
    ? null : Number(body.duration_periods);
  const creditsRequired = body.credits_required === undefined || body.credits_required === null || body.credits_required === ""
    ? null : Number(body.credits_required);

  if (!/^[A-Z0-9_-]{1,16}$/.test(code) || !name ||
      (programId !== null && (typeof programId !== "string" || !UUID_PATTERN.test(programId))) ||
      (cycleId !== null && (typeof cycleId !== "string" || !UUID_PATTERN.test(cycleId))) ||
      !Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 1000 ||
      (durationPeriods !== null && (!Number.isInteger(durationPeriods) || durationPeriods < 1 || durationPeriods > 60)) ||
      (creditsRequired !== null && (!Number.isInteger(creditsRequired) || creditsRequired < 0 || creditsRequired > 2000))) {
    return tenantJson(access, { error: "champs_invalides" }, { status: 400 });
  }

  if (programId) {
    const { data: program, error } = await access.supabase.from("programs")
      .select("id").eq("id", programId).eq("school_id", access.school.id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!program) return tenantJson(access, { error: "programme_introuvable" }, { status: 404 });
  }
  if (cycleId) {
    const { data: cycle, error } = await access.supabase.from("academic_cycles")
      .select("id").eq("id", cycleId).eq("school_id", access.school.id).maybeSingle();
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!cycle) return tenantJson(access, { error: "cycle_introuvable" }, { status: 404 });
  }

  const { data, error } = await access.supabase.from("academic_levels").insert({
    school_id: access.school.id,
    cycle_id: cycleId,
    program_id: programId,
    code,
    name,
    sort_order: sortOrder,
    duration_periods: durationPeriods,
    credits_required: creditsRequired,
  }).select("id,cycle_id,program_id,code,name,sort_order,duration_periods,credits_required,is_active,created_at").single();

  if (error) {
    return tenantJson(access, {
      error: error.code === "23505" ? "niveau_deja_existant" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }
  return tenantJson(access, { academic_level: data }, { status: 201 });
}
