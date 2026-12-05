import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { validateBenefitApplicationCancellation } from "@/lib/student-financial-benefits";

/**
 * POST /api/finance/applications/[id]/cancel — cancel a benefit application (accountant only).
 * Body: reason (required)
 * Access: accountant (finance_write)
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await resolveLegacySchoolCapability(request, "finance_write");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  // Verify caller is accountant
  const { supabase: authSupabase } = auth.access;
  const { data: { user } } = await authSupabase.auth.getUser();
  const { data: roleData } = await authSupabase
    .from("app_user_roles")
    .select("role")
    .eq("user_id", user?.id)
    .eq("school_id", auth.access.schoolId)
    .single();

  if (!roleData || roleData.role !== 'accountant') {
    return NextResponse.json({ error: "seul_comptable" }, { status: 403 });
  }

  const { supabase, session } = auth.access;
  const { id: applicationId } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const validatedBody = body as { reason: string };
  const validation = validateBenefitApplicationCancellation(validatedBody);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const { reason } = validatedBody;

  // Call the cancellation function
  const { data: cancelledApplication, error: cancelError } = await supabase.rpc(
    "cancel_student_benefit_application",
    { p_application_id: applicationId, p_reason: reason }
  );

  if (cancelError) {
    const message = cancelError.message || "";
    if (message.includes("déjà annulée")) {
      return NextResponse.json({ error: "deja_annulee" }, { status: 409 });
    }
    if (message.includes("Seul le comptable")) {
      return NextResponse.json({ error: "seul_comptable" }, { status: 403 });
    }
    console.error("Application cancellation error:", cancelError);
    return NextResponse.json({ error: "erreur_annulation" }, { status: 500 });
  }

  const response = NextResponse.json({ application: cancelledApplication });
  if (session) setSessionCookies(response, session);
  return response;
}