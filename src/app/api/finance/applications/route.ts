import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";

/**
 * GET /api/finance/applications — list benefit applications.
 * Query params: benefit_id?, obligation_id?, student_id?, status? (active/cancelled)
 * Access: director, admin, accountant (finance_read)
 */
export async function GET(request: NextRequest) {
  const auth = await resolveLegacySchoolCapability(request, "finance_read");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { schoolId, supabase, session } = auth.access;

  const params = request.nextUrl.searchParams;
  const benefitId = params.get("benefit_id") ?? undefined;
  const obligationId = params.get("obligation_id") ?? undefined;
  const studentId = params.get("student_id") ?? undefined;
  const status = params.get("status") ?? undefined; // active | cancelled

  let query = supabase
    .from("student_financial_benefit_applications")
    .select(`
      id,
      benefit_id,
      obligation_id,
      applied_amount_gnf,
      obligation_amount_before_gnf,
      obligation_balance_before_gnf,
      obligation_balance_after_gnf,
      applied_by,
      applied_at,
      cancelled_at,
      cancelled_by,
      cancellation_reason
    `)
    .eq("school_id", schoolId)
    .order("applied_at", { ascending: false });

  if (benefitId) query = query.eq("benefit_id", benefitId);
  if (obligationId) query = query.eq("obligation_id", obligationId);

  // For student_id filter, we need to join
  if (studentId) {
    const { data: benefits, error: benefitsError } = await supabase
      .from("student_financial_benefits")
      .select("id")
      .eq("student_id", studentId)
      .eq("school_id", schoolId);

    if (benefitsError) {
      return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    }

    const benefitIds = (benefits ?? []).map(b => b.id);
    if (benefitIds.length === 0) {
      return NextResponse.json({ applications: [] });
    }
    query = query.in("benefit_id", benefitIds);
  }

  if (status === 'active') {
    query = query.is("cancelled_at", null);
  } else if (status === 'cancelled') {
    query = query.not("cancelled_at", "is", null);
  }

  const { data, error } = await query.limit(200);

  if (error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const response = NextResponse.json({ applications: data ?? [] });
  if (session) setSessionCookies(response, session);
  return response;
}