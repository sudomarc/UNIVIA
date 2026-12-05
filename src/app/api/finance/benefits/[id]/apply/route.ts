import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { validateBenefitApplication } from "@/lib/student-financial-benefits";

/**
 * POST /api/finance/benefits/[id]/apply — apply a benefit to an obligation (accountant only).
 * Body: obligation_id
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
  const { id: benefitId } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const validatedBody = body as { obligation_id: string };
  const validation = validateBenefitApplication(validatedBody);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const { obligation_id } = validatedBody;

  // Call the application function
  const { data: application, error: applyError } = await supabase.rpc(
    "apply_student_benefit_to_obligation",
    { p_benefit_id: benefitId, p_obligation_id: obligation_id }
  );

  if (applyError) {
    // Check for specific error codes
    const message = applyError.message || "";
    if (message.includes("déjà été appliqué")) {
      return NextResponse.json({ error: "deja_applique" }, { status: 409 });
    }
    if (message.includes("expiré")) {
      return NextResponse.json({ error: "avantage_expire" }, { status: 400 });
    }
    if (message.includes("pas encore valide")) {
      return NextResponse.json({ error: "avantage_pas_valide" }, { status: 400 });
    }
    if (message.includes("non actif")) {
      return NextResponse.json({ error: "avantage_inactif" }, { status: 400 });
    }
    if (message.includes("déjà réglée")) {
      return NextResponse.json({ error: "obligation_reglee" }, { status: 409 });
    }
    if (message.includes("ne correspond pas")) {
      return NextResponse.json({ error: "etudiant_incoherent" }, { status: 400 });
    }
    if (message.includes("Seul le comptable")) {
      return NextResponse.json({ error: "seul_comptable" }, { status: 403 });
    }
    if (message.includes("dépasse le montant")) {
      return NextResponse.json({ error: "chevauchement_excessif" }, { status: 409 });
    }
    console.error("Benefit application error:", applyError);
    return NextResponse.json({ error: "erreur_application" }, { status: 500 });
  }

  const response = NextResponse.json({ application }, { status: 201 });
  if (session) setSessionCookies(response, session);
  return response;
}