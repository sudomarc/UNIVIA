import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
  textValue,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string; componentId: string }> };
const TYPES = new Set(["examen_terminal", "controle_continu", "rattrapage", "projet", "memoire", "stage", "oral"]);

export async function GET(request: NextRequest, context: Context) {
  const { slug, componentId } = await context.params;
  if (!UUID_PATTERN.test(componentId)) return new Response(JSON.stringify({ error: "composant_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:assessment-components:get" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { data, error } = await access.supabase.from("assessment_components")
    .select("id,curriculum_version_id,ue_id,ec_id,academic_period_id,semester_id,code,label,assessment_type,coefficient,max_score,weight,is_active,created_at")
    .eq("id", componentId).eq("school_id", access.school.id).maybeSingle();
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!data) return tenantJson(access, { error: "composant_introuvable" }, { status: 404 });

  return tenantJson(access, { assessment_component: data });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, componentId } = await context.params;
  if (!UUID_PATTERN.test(componentId)) return new Response(JSON.stringify({ error: "composant_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:assessment-components:patch" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const { data: current, error: curErr } = await access.supabase.from("assessment_components")
    .select("id,code,label,assessment_type,coefficient,max_score,weight,is_active").eq("id", componentId).eq("school_id", access.school.id).maybeSingle();
  if (curErr) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!current) return tenantJson(access, { error: "composant_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};

  if (body.code !== undefined) {
    const code = textValue(body.code, 32)?.toUpperCase() ?? "";
    if (!code) return tenantJson(access, { error: "code_invalide" }, { status: 400 });
    changes.code = code;
  }
  if (body.label !== undefined) {
    const label = textValue(body.label, 160) ?? "";
    if (!label) return tenantJson(access, { error: "label_invalide" }, { status: 400 });
    changes.label = label;
  }
  if (body.assessment_type !== undefined) {
    if (typeof body.assessment_type !== "string" || !TYPES.has(body.assessment_type)) return tenantJson(access, { error: "type_invalide" }, { status: 400 });
    changes.assessment_type = body.assessment_type;
  }
  if (body.coefficient !== undefined) {
    const n = Number(body.coefficient);
    if (!Number.isFinite(n) || n <= 0 || n > 100) return tenantJson(access, { error: "coefficient_invalide" }, { status: 400 });
    changes.coefficient = n;
  }
  if (body.max_score !== undefined) {
    const n = Number(body.max_score);
    if (!Number.isFinite(n) || n <= 0 || n > 1000) return tenantJson(access, { error: "score_invalide" }, { status: 400 });
    changes.max_score = n;
  }
  if (body.weight !== undefined) {
    if (body.weight === null || body.weight === "") changes.weight = null;
    else {
      const n = Number(body.weight);
      if (!Number.isFinite(n) || n <= 0 || n > 100) return tenantJson(access, { error: "poids_invalide" }, { status: 400 });
      changes.weight = n;
    }
  }
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") return tenantJson(access, { error: "statut_invalide" }, { status: 400 });
    changes.is_active = body.is_active;
  }
  if (Object.keys(changes).length === 0) return tenantJson(access, { error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("assessment_components").update(changes)
    .eq("id", componentId).eq("school_id", access.school.id)
    .select("id,curriculum_version_id,ue_id,ec_id,academic_period_id,semester_id,code,label,assessment_type,coefficient,max_score,weight,is_active,created_at").single();
  if (error) return tenantJson(access, { error: "modification_impossible" }, { status: 500 });

  return tenantJson(access, { assessment_component: data });
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, componentId } = await context.params;
  if (!UUID_PATTERN.test(componentId)) return new Response(JSON.stringify({ error: "composant_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:assessment-components:delete" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { error } = await access.supabase.from("assessment_components").delete().eq("id", componentId).eq("school_id", access.school.id);
  if (error) return tenantJson(access, { error: "suppression_impossible" }, { status: 500 });

  return tenantJson(access, { ok: true });
}
