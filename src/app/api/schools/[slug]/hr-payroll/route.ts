import { type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import { validatePayRule, type PayRule } from "@/lib/hr-payroll";

type Context = { params: Promise<{ slug: string }> };

function isMissingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * GET /api/schools/[slug]/hr-payroll — contrats, règles de rémunération
 * et périodes de paie du tenant (#436). Direction/Admin/Comptabilité ;
 * jamais les enseignants entre eux. Repli 503 avant migration
 * 20261227000026.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_write",
    "finance_read",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin", "accountant"].includes(access.role)) {
    return tenantJson(access, { error: "role_non_habilite" }, { status: 403 });
  }

  try {
    const admin = createSupabaseAdmin();
    const [contracts, rules, periods] = await Promise.all([
      admin
        .from("staff_contracts")
        .select("id,teacher_id,staff_kind,function_title,starts_on,ends_on,status")
        .eq("school_id", access.school.id)
        .order("starts_on", { ascending: false }),
      admin
        .from("pay_rules")
        .select(
          "id,version,reference_hours,rate_gnf,status,approved_at,decision_reference"
        )
        .eq("school_id", access.school.id)
        .order("version", { ascending: false }),
      admin
        .from("payroll_periods")
        .select("id,period_month,status,validated_at,closed_at")
        .eq("school_id", access.school.id)
        .order("period_month", { ascending: false }),
    ]);
    const error = contracts.error ?? rules.error ?? periods.error;
    if (error) {
      const missing = isMissingTable(error.code);
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "rh_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }
    return tenantJson(access, {
      staff_contracts: contracts.data ?? [],
      pay_rules: rules.data ?? [],
      payroll_periods: periods.data ?? [],
    });
  } catch {
    return tenantJson(access, { error: "rh_indisponible" }, { status: 500 });
  }
}

/**
 * POST — crée une règle de rémunération en brouillon (Direction/Admin).
 * L'approbation exige une décision tracée, surtout hors référence
 * une heure (#350 non approuvée).
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_write",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  if (!["director", "admin"].includes(access.role)) {
    return tenantJson(access, { error: "direction_uniquement" }, { status: 403 });
  }

  const rl = applyRateLimit(request, {
    max: 10,
    windowMs: 60_000,
    keyPrefix: "tenant:hr-payroll",
  });
  if (!rl.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const rule: PayRule = {
    version: typeof body.version === "number" ? body.version : 0,
    reference_hours:
      typeof body.reference_hours === "number" ? body.reference_hours : 0,
    rate_gnf: typeof body.rate_gnf === "number" ? body.rate_gnf : -1,
    status: "draft",
    approved_by: null,
    approved_at: null,
    decision_reference:
      typeof body.decision_reference === "string"
        ? body.decision_reference
        : null,
  };
  const validated = validatePayRule(rule);
  if (!validated.ok) {
    return tenantJson(access, { error: validated.error }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin
      .from("pay_rules")
      .insert({
        school_id: access.school.id,
        version: rule.version,
        reference_hours: rule.reference_hours,
        rate_gnf: rule.rate_gnf,
        status: "draft",
        decision_reference: rule.decision_reference,
        created_by: access.userId,
      })
      .select("id,version,reference_hours,rate_gnf,status")
      .single();
    if (error) {
      const missing = isMissingTable(error.code);
      const conflict = error.code === "23505";
      return tenantJson(
        access,
        {
          error: missing
            ? "fonctionnalite_non_deployee"
            : conflict
              ? "version_deja_utilisee"
              : "creation_impossible",
        },
        { status: missing ? 503 : conflict ? 409 : 500 }
      );
    }
    return tenantJson(access, { pay_rule: data }, { status: 201 });
  } catch {
    return tenantJson(access, { error: "creation_impossible" }, { status: 500 });
  }
}
