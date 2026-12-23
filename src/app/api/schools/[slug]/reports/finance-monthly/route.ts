import type { NextRequest } from "next/server";
import { authorizeAcademicRequestAny, tenantJson } from "@/lib/academic-route-auth";
import { applyRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string }> };

function missingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequestAny(request, slug, ["finance_read"]);
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:finance-monthly-reports" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const month = request.nextUrl.searchParams.get("month");
  let query = access.supabase
    .from("finance_monthly_reports")
    .select("id,month,collected_count,collected_amount_gnf,pending_count,pending_amount_gnf,rejected_count,rejected_amount_gnf,digital_collected_count,digital_collected_amount_gnf,digital_reference_count,overdue_count,overdue_amount_gnf,transaction_count,generated_at")
    .eq("school_id", access.school.id)
    .order("month", { ascending: false })
    .limit(24);
  if (month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) query = query.eq("month", month);

  const { data, error } = await query;
  if (error) {
    return tenantJson(access, { error: missingTable(error.code) ? "fonctionnalite_non_deployee" : "rapport_financier_indisponible" }, { status: missingTable(error.code) ? 503 : 500 });
  }

  return tenantJson(access, { reports: data ?? [] });
}
