import { type NextRequest } from "next/server";
import {
  authorizeAcademicRequestAny,
  readObjectBody,
  tenantJson,
} from "@/lib/academic-route-auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  definitionsForRole,
  exportScopeFingerprint,
  validateExportRequest,
} from "@/lib/reporting";

type Context = { params: Promise<{ slug: string }> };

/**
 * GET /api/schools/[slug]/reports — dictionnaire des KPI autorisés pour
 * le rôle (#434). La Direction ne voit aucun KPI nominatif.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_read",
    "finance_read",
    "admissions_read",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;
  return tenantJson(access, {
    kpis: definitionsForRole(access.role),
    role: access.role,
  });
}

/**
 * POST — journalise un export avant génération : périmètre validé pour
 * le rôle, empreinte reproductible, journal append-only. Repli 503 tant
 * que la migration 20261227000024 n'est pas appliquée en Production.
 */
export async function POST(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, [
    "academic_read",
    "finance_read",
    "admissions_read",
  ]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, {
    max: 20,
    windowMs: 60_000,
    keyPrefix: "tenant:reports:export",
  });
  if (!rl.allowed) {
    return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  }

  const body = await readObjectBody(request);
  if (!body) return tenantJson(access, { error: "corps_invalide" }, { status: 400 });

  const kpiCodes = Array.isArray(body.kpi_codes)
    ? body.kpi_codes.filter((c): c is string => typeof c === "string")
    : [];
  const periodStart = typeof body.period_start === "string" ? body.period_start : "";
  const periodEnd = typeof body.period_end === "string" ? body.period_end : "";
  const format = body.format === "pdf" ? "pdf" : "csv";
  const filters: Record<string, string> = {};
  if (body.filters && typeof body.filters === "object" && !Array.isArray(body.filters)) {
    for (const [key, value] of Object.entries(body.filters)) {
      if (typeof value === "string" && key.length <= 60 && value.length <= 120) {
        filters[key] = value;
      }
    }
  }

  const validated = validateExportRequest(access.role, {
    kpi_codes: kpiCodes,
    period_start: periodStart,
    period_end: periodEnd,
    format,
    rules_validated: body.rules_validated === true,
  });
  if (!validated.ok) {
    return tenantJson(access, { error: validated.error }, { status: 403 });
  }

  const fingerprint = exportScopeFingerprint({
    schoolId: access.school.id,
    kpiCodes,
    periodStart,
    periodEnd,
    filters,
  });

  try {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin
      .from("report_export_journal")
      .insert({
        school_id: access.school.id,
        actor_user_id: access.userId,
        actor_role: access.role,
        kpi_codes: kpiCodes,
        period_start: periodStart,
        period_end: periodEnd,
        format,
        filters,
        scope_fingerprint: fingerprint,
      })
      .select("id,scope_fingerprint,created_at")
      .single();
    if (error) {
      const missing = error.code === "42P01" || error.code === "PGRST205";
      return tenantJson(
        access,
        { error: missing ? "fonctionnalite_non_deployee" : "journal_indisponible" },
        { status: missing ? 503 : 500 }
      );
    }
    return tenantJson(access, { export_journal: data }, { status: 201 });
  } catch {
    return tenantJson(access, { error: "journal_indisponible" }, { status: 500 });
  }
}
