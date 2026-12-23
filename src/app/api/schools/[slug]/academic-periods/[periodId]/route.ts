import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { validatePeriodInput } from "@/lib/academic-structure";
import {
  authorizeAcademicRequest,
  readObjectBody,
  tenantJson,
  UUID_PATTERN,
  textValue,
} from "@/lib/academic-route-auth";

type Context = { params: Promise<{ slug: string; periodId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, periodId } = await context.params;
  if (!UUID_PATTERN.test(periodId)) return new Response(JSON.stringify({ error: "periode_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:academic-periods:get" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { data, error } = await access.supabase.from("academic_periods")
    .select("id,academic_year_id,program_id,level_id,parent_period_id,code,label,period_type,sequence,start_date,end_date,is_active,created_at")
    .eq("id", periodId).eq("school_id", access.school.id).maybeSingle();
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!data) return tenantJson(access, { error: "periode_introuvable" }, { status: 404 });

  return tenantJson(access, { academic_period: data });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { slug, periodId } = await context.params;
  if (!UUID_PATTERN.test(periodId)) return new Response(JSON.stringify({ error: "periode_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 20, windowMs: 60_000, keyPrefix: "tenant:academic-periods:patch" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const { data: current, error: curErr } = await access.supabase.from("academic_periods")
    .select("id,code,label,period_type,start_date,end_date,sequence,is_active").eq("id", periodId).eq("school_id", access.school.id).maybeSingle();
  if (curErr) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!current) return tenantJson(access, { error: "periode_introuvable" }, { status: 404 });

  const changes: Record<string, unknown> = {};

  if (body.code !== undefined) {
    const code = textValue(body.code, 24)?.toUpperCase() ?? "";
    if (!/^[A-Z0-9_-]{1,24}$/.test(code)) return tenantJson(access, { error: "code_invalide" }, { status: 400 });
    changes.code = code;
  }
  if (body.label !== undefined) {
    const label = textValue(body.label, 160) ?? "";
    if (!label) return tenantJson(access, { error: "label_invalide" }, { status: 400 });
    changes.label = label;
  }
  if (body.sequence !== undefined) {
    const seq = Number(body.sequence);
    if (!Number.isInteger(seq) || seq < 1 || seq > 60) return tenantJson(access, { error: "sequence_invalide" }, { status: 400 });
    changes.sequence = seq;
  }
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") return tenantJson(access, { error: "statut_invalide" }, { status: 400 });
    changes.is_active = body.is_active;
  }

  // Validation des dates si l'une est fournie.
  const periodType = body.period_type === undefined ? current.period_type : body.period_type;
  const startDate = body.start_date === undefined ? current.start_date : body.start_date;
  const endDate = body.end_date === undefined ? current.end_date : body.end_date;
  const labelForValidation = (changes.label as string | undefined) ?? current.label;
  if (body.start_date !== undefined || body.end_date !== undefined || body.period_type !== undefined) {
    const v = validatePeriodInput({
      period_type: periodType,
      start_date: startDate,
      end_date: endDate,
      label: labelForValidation,
    });
    if (!v.ok) return tenantJson(access, { error: v.error }, { status: 400 });
    if (body.start_date !== undefined) changes.start_date = startDate;
    if (body.end_date !== undefined) changes.end_date = endDate;
  }

  if (Object.keys(changes).length === 0) return tenantJson(access, { error: "aucune_modification" }, { status: 400 });

  const { data, error } = await access.supabase.from("academic_periods").update(changes)
    .eq("id", periodId).eq("school_id", access.school.id)
    .select("id,academic_year_id,program_id,level_id,parent_period_id,code,label,period_type,sequence,start_date,end_date,is_active,created_at").single();
  if (error) return tenantJson(access, { error: "modification_impossible" }, { status: 500 });

  return tenantJson(access, { academic_period: data });
}

export async function DELETE(request: NextRequest, context: Context) {
  const { slug, periodId } = await context.params;
  if (!UUID_PATTERN.test(periodId)) return new Response(JSON.stringify({ error: "periode_invalide" }), { status: 400, headers: { "content-type": "application/json" } });

  const auth = await authorizeAcademicRequest(request, slug, "academic_write");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 10, windowMs: 60_000, keyPrefix: "tenant:academic-periods:delete" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const { count } = await access.supabase.from("academic_periods")
    .select("id", { count: "exact", head: true }).eq("parent_period_id", periodId).eq("school_id", access.school.id);
  if ((count ?? 0) > 0) return tenantJson(access, { error: "periode_avec_sous_periodes" }, { status: 409 });

  const { error } = await access.supabase.from("academic_periods").delete().eq("id", periodId).eq("school_id", access.school.id);
  if (error) return tenantJson(access, { error: "suppression_impossible" }, { status: 500 });

  return tenantJson(access, { ok: true });
}
