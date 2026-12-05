import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { validateBenefitCreate, validateBenefitUpdate, validateBenefitRevocation } from "@/lib/student-financial-benefits";

/**
 * GET /api/finance/benefits/[id] — get a single benefit with its applications and history.
 * Access: director, admin, accountant (finance_read)
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await resolveLegacySchoolCapability(request, "finance_read");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { schoolId, supabase, session } = auth.access;
  const { id } = await params;

  // Get benefit
  const { data: benefit, error: benefitError } = await supabase
    .from("student_financial_benefits")
    .select(`
      id,
      student_id,
      administrative_enrollment_id,
      fee_grid_id,
      obligation_id,
      benefit_type,
      fixed_amount_gnf,
      percentage,
      funder,
      valid_from,
      valid_to,
      status,
      justification,
      created_by,
      created_at,
      updated_at,
      revoked_at,
      revoked_by,
      revocation_reason
    `)
    .eq("id", id)
    .eq("school_id", schoolId)
    .single();

  if (benefitError || !benefit) {
    return NextResponse.json({ error: "avantage_introuvable" }, { status: 404 });
  }

  // Get applications
  const { data: applications, error: appsError } = await supabase
    .from("student_financial_benefit_applications")
    .select(`
      id,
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
    .eq("benefit_id", id)
    .eq("school_id", schoolId)
    .order("applied_at", { ascending: false });

  if (appsError) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  // Get history/changes
  const { data: changes, error: changesError } = await supabase
    .from("student_financial_benefit_changes")
    .select(`
      id,
      change_type,
      previous_values,
      new_values,
      change_reason,
      changed_by,
      changed_at
    `)
    .eq("benefit_id", id)
    .eq("school_id", schoolId)
    .order("changed_at", { ascending: false });

  if (changesError) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const response = NextResponse.json({
    benefit,
    applications: applications ?? [],
    history: changes ?? [],
  });
  if (session) setSessionCookies(response, session);
  return response;
}

/**
 * PUT /api/finance/benefits/[id] — update a benefit (director/admin only).
 * Body: benefit_type?, fixed_amount_gnf?, percentage?, funder?, valid_from?, valid_to?, justification?
 * Access: director, admin (finance_write via role check in RLS)
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await resolveLegacySchoolCapability(request, "finance_write");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { schoolId, supabase, session } = auth.access;
  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const validatedBody = body as {
    benefit_type?: string;
    fixed_amount_gnf?: number | null;
    percentage?: number | null;
    funder?: string | null;
    valid_from?: string | null;
    valid_to?: string | null;
    justification?: string | null;
  };

  const validation = validateBenefitUpdate(validatedBody);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const updateData = validatedBody;

  // Check benefit exists and get current state
  const { data: current, error: currentError } = await supabase
    .from("student_financial_benefits")
    .select("*")
    .eq("id", id)
    .eq("school_id", schoolId)
    .single();

  if (currentError || !current) {
    return NextResponse.json({ error: "avantage_introuvable" }, { status: 404 });
  }

  // Prevent modification of already applied benefits
  const { data: apps, error: appsError } = await supabase
    .from("student_financial_benefit_applications")
    .select("id")
    .eq("benefit_id", id)
    .eq("school_id", schoolId)
    .is("cancelled_at", null)
    .limit(1);

  if (appsError) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  if (apps && apps.length > 0) {
    // Allow only certain field updates if already applied
    const allowedFields = ['funder', 'valid_to', 'justification'];
    const updateKeys = Object.keys(validatedBody);
    const hasDisallowed = updateKeys.some(k => !allowedFields.includes(k));
    if (hasDisallowed) {
      return NextResponse.json(
        { error: "avantage_deja_applique_modification_limitee" },
        { status: 409 }
      );
    }
  }

  // Validate amount specification consistency if changing type/amount
  const newType = updateData.benefit_type ?? current.benefit_type;
  const newFixed = updateData.fixed_amount_gnf !== undefined ? updateData.fixed_amount_gnf : current.fixed_amount_gnf;
  const newPercentage = updateData.percentage !== undefined ? updateData.percentage : current.percentage;

  // Re-validate the full specification
  const fullValidation = validateBenefitCreate({
    student_id: current.student_id,
    benefit_type: newType,
    fixed_amount_gnf: newFixed,
    percentage: newPercentage,
    valid_from: current.valid_from,
    valid_to: newPercentage !== undefined ? current.valid_to : (updateData.valid_to ?? current.valid_to),
    justification: current.justification,
  } as {
    student_id: string;
    benefit_type: string;
    fixed_amount_gnf: number | null;
    percentage: number | null;
    valid_from: string;
    valid_to: string | null;
    justification: string;
  });

  if (!fullValidation.ok) {
    return NextResponse.json({ error: fullValidation.error }, { status: 400 });
  }

  // Build update payload
  const updatePayload: Record<string, unknown> = {};
  if (updateData.benefit_type !== undefined) updatePayload.benefit_type = updateData.benefit_type;
  if (updateData.fixed_amount_gnf !== undefined) updatePayload.fixed_amount_gnf = updateData.fixed_amount_gnf;
  if (updateData.percentage !== undefined) updatePayload.percentage = updateData.percentage;
  if (updateData.funder !== undefined) updatePayload.funder = updateData.funder;
  if (updateData.valid_from !== undefined) updatePayload.valid_from = updateData.valid_from;
  if (updateData.valid_to !== undefined) updatePayload.valid_to = updateData.valid_to;
  if (updateData.justification !== undefined) updatePayload.justification = updateData.justification;

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json({ error: "aucun_changement" }, { status: 400 });
  }

  const { data: benefit, error: updateError } = await supabase
    .from("student_financial_benefits")
    .update(updatePayload)
    .eq("id", id)
    .eq("school_id", schoolId)
    .select()
    .single();

  if (updateError) {
    console.error("Benefit update error:", updateError);
    return NextResponse.json({ error: "erreur_modification" }, { status: 500 });
  }

  const response = NextResponse.json({ benefit });
  if (session) setSessionCookies(response, session);
  return response;
}

/**
 * DELETE /api/finance/benefits/[id] — revoke a benefit (director/admin only).
 * Body: reason (required)
 * This marks the benefit as revoked but preserves history and existing applications.
 * Access: director, admin
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await resolveLegacySchoolCapability(request, "finance_write");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { schoolId, supabase, session } = auth.access;
  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const validatedBody = body as { reason: string };
  const validation = validateBenefitRevocation(validatedBody);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const { reason } = validatedBody;

  // Verify benefit exists
  const { data: benefit, error: benefitError } = await supabase
    .from("student_financial_benefits")
    .select("id, status")
    .eq("id", id)
    .eq("school_id", schoolId)
    .single();

  if (benefitError || !benefit) {
    return NextResponse.json({ error: "avantage_introuvable" }, { status: 404 });
  }

  if (benefit.status === 'revoked') {
    return NextResponse.json({ error: "deja_revoque" }, { status: 409 });
  }

  // Call the revocation function
  const { data: revokedBenefit, error: revokeError } = await supabase.rpc(
    "revoke_student_benefit",
    { p_benefit_id: id, p_reason: reason }
  );

  if (revokeError) {
    console.error("Benefit revocation error:", revokeError);
    return NextResponse.json({ error: "erreur_revocation" }, { status: 500 });
  }

  const response = NextResponse.json({ benefit: revokedBenefit });
  if (session) setSessionCookies(response, session);
  return response;
}