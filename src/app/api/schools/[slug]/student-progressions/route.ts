import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
} from "@/lib/academic-route-auth";
import {
  checkProgressionDecision,
  proposeProgression,
  type ProgressionOutcome,
  type ProgressionRule,
} from "@/lib/progression";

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

  // Proposition dérivée du résultat validé et de sa règle (#189) :
  // sans règle validée, aucune proposition automatique ; tout écart
  // est une décision manuelle motivée.
  let sourceResult: {
    status: string;
    decision: string | null;
    credits_earned: number | null;
  } | null = null;
  let rule: ProgressionRule | null = null;
  let academicRuleId: string | null = null;

  if (resultId) {
    let { data: result, error } = await access.supabase.from("student_results")
      .select("id,student_id,status,decision,credits_earned,academic_rule_id")
      .eq("id", resultId).eq("school_id", access.school.id).maybeSingle();
    if (error && (error.code === "42703" || error.code === "PGRST204")) {
      const legacy = await access.supabase.from("student_results")
        .select("id,student_id,status,decision,credits_earned")
        .eq("id", resultId).eq("school_id", access.school.id).maybeSingle();
      result = legacy.data ? { ...legacy.data, academic_rule_id: null } : null;
      error = legacy.error;
    }
    if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
    if (!result || result.student_id !== path.student_id) {
      return tenantJson(access, { error: "resultat_invalide" }, { status: 422 });
    }
    if (result.status !== "validated" && result.status !== "published") {
      return tenantJson(access, { error: "resultat_non_valide" }, { status: 422 });
    }
    sourceResult = result;
    academicRuleId = result.academic_rule_id ?? null;
    if (academicRuleId) {
      const { data: ruleRow, error: ruleError } = await access.supabase
        .from("academic_rules")
        .select("is_active,min_credits_to_progress,allow_repeat_year,max_repeat_count,allow_makeup_exams")
        .eq("id", academicRuleId)
        .eq("school_id", access.school.id)
        .maybeSingle();
      if (ruleError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
      rule = ruleRow;
    }
  }

  const { count: repeatCount, error: repeatError } = await access.supabase
    .from("student_progressions")
    .select("id", { count: "exact", head: true })
    .eq("school_id", access.school.id)
    .eq("path_id", pathId)
    .eq("outcome", "repeating");
  if (repeatError) return tenantJson(access, { error: "erreur_base" }, { status: 500 });

  const proposal = proposeProgression({
    result: sourceResult,
    rule,
    repeatCount: repeatCount ?? 0,
  });
  const decisionReason =
    typeof body.decision_reason === "string" ? body.decision_reason.trim() : notes;
  const decisionCheck = checkProgressionDecision({
    outcome: outcome as ProgressionOutcome,
    proposal,
    reason: decisionReason,
  });
  if (!decisionCheck.allowed) {
    return tenantJson(
      access,
      { error: decisionCheck.error, proposition: proposal },
      { status: 422 }
    );
  }

  const basePayload = {
    school_id: access.school.id,
    path_id: pathId,
    academic_year_id: yearId,
    level_id: levelId,
    outcome,
    decided_by: access.userId,
    result_id: resultId,
    notes,
  };
  let { data, error } = await access.supabase.from("student_progressions").insert({
    ...basePayload,
    academic_rule_id: academicRuleId,
    proposal_outcome: proposal.state === "proposition" ? proposal.outcome : null,
    is_manual: decisionCheck.isManual,
    decision_reason: decisionCheck.isManual ? decisionReason : null,
    repeat_count: repeatCount ?? 0,
  }).select("id,path_id,academic_year_id,level_id,outcome,decision_at,decided_by,result_id,notes,created_at").single();
  if (error && (error.code === "42703" || error.code === "PGRST204")) {
    // Migration 20261227000014 non appliquée : décision historique,
    // la garde motif/proposition ci-dessus reste appliquée côté serveur.
    ({ data, error } = await access.supabase.from("student_progressions")
      .insert(basePayload)
      .select("id,path_id,academic_year_id,level_id,outcome,decision_at,decided_by,result_id,notes,created_at")
      .single());
  }

  if (error) {
    return tenantJson(access, {
      error: error.code === "23505" ? "decision_deja_enregistree" : "creation_impossible",
    }, { status: error.code === "23505" ? 409 : 500 });
  }
  return tenantJson(access, { student_progression: data }, { status: 201 });
}
