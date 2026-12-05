import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { validateBenefitCreate } from "@/lib/student-financial-benefits";

/**
 * GET /api/finance/benefits — list financial benefits for students.
 * Query params: student_id?, status?, benefit_type?, enrollment_id?, obligation_id?
 * Access: director, admin, accountant (finance_read)
 */
export async function GET(request: NextRequest) {
  const auth = await resolveLegacySchoolCapability(request, "finance_read");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { schoolId, supabase, session } = auth.access;

  const params = request.nextUrl.searchParams;
  const studentId = params.get("student_id") ?? undefined;
  const status = params.get("status") ?? undefined;
  const benefitType = params.get("benefit_type") ?? undefined;
  const enrollmentId = params.get("enrollment_id") ?? undefined;
  const obligationId = params.get("obligation_id") ?? undefined;

  let query = supabase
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
    .eq("school_id", schoolId)
    .order("created_at", { ascending: false });

  if (studentId) query = query.eq("student_id", studentId);
  if (status) query = query.eq("status", status);
  if (benefitType) query = query.eq("benefit_type", benefitType);
  if (enrollmentId) query = query.eq("administrative_enrollment_id", enrollmentId);
  if (obligationId) query = query.eq("obligation_id", obligationId);

  const { data, error } = await query.limit(200);

  if (error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const response = NextResponse.json({ benefits: data ?? [] });
  if (session) setSessionCookies(response, session);
  return response;
}

/**
 * POST /api/finance/benefits — create a new financial benefit (director/admin only).
 * Body: student_id, administrative_enrollment_id?, fee_grid_id?, obligation_id?,
 *       benefit_type, fixed_amount_gnf?, percentage?, funder?, valid_from?, valid_to?, justification
 * Access: director, admin (finance_write via role check in RLS)
 */
export async function POST(request: NextRequest) {
  const auth = await resolveLegacySchoolCapability(request, "finance_write");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { schoolId, supabase, session } = auth.access;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const validatedBody = body as {
    student_id: string;
    administrative_enrollment_id?: string | null;
    fee_grid_id?: string | null;
    obligation_id?: string | null;
    benefit_type: string;
    fixed_amount_gnf?: number | null;
    percentage?: number | null;
    funder?: string | null;
    valid_from?: string | null;
    valid_to?: string | null;
    justification: string;
  };

  const validation = validateBenefitCreate(validatedBody);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const {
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
    justification,
  } = validatedBody;

  // Verify student belongs to this school
  const { data: student, error: studentError } = await supabase
    .from("students")
    .select("id")
    .eq("id", student_id)
    .eq("school_id", schoolId)
    .single();

  if (studentError || !student) {
    return NextResponse.json({ error: "etudiant_introuvable" }, { status: 404 });
  }

  // Verify enrollment if provided
  if (administrative_enrollment_id) {
    const { data: enrollment, error: enrollmentError } = await supabase
      .from("administrative_enrollments")
      .select("id, student_id")
      .eq("id", administrative_enrollment_id)
      .eq("school_id", schoolId)
      .single();

    if (enrollmentError || !enrollment || enrollment.student_id !== student_id) {
      return NextResponse.json({ error: "inscription_invalide" }, { status: 400 });
    }
  }

  // Verify obligation if provided
  if (obligation_id) {
    const { data: obligation, error: obligationError } = await supabase
      .from("student_financial_obligations")
      .select("id, student_id, fee_grid_id")
      .eq("id", obligation_id)
      .eq("school_id", schoolId)
      .single();

    if (obligationError || !obligation || obligation.student_id !== student_id) {
      return NextResponse.json({ error: "obligation_invalide" }, { status: 400 });
    }

    // If both obligation and fee_grid provided, verify consistency
    if (fee_grid_id && obligation.fee_grid_id !== fee_grid_id) {
      return NextResponse.json({ error: "grille_obligation_incoherente" }, { status: 400 });
    }
  }

  // Verify fee_grid if provided
  if (fee_grid_id) {
    const { data: grid, error: gridError } = await supabase
      .from("fee_grids")
      .select("id, status")
      .eq("id", fee_grid_id)
      .eq("school_id", schoolId)
      .single();

    if (gridError || !grid) {
      return NextResponse.json({ error: "grille_tarifaire_introuvable" }, { status: 404 });
    }
  }

  // Create the benefit
  const { data: benefit, error: createError } = await supabase
    .from("student_financial_benefits")
    .insert({
      school_id: schoolId,
      student_id,
      administrative_enrollment_id,
      fee_grid_id,
      obligation_id,
      benefit_type,
      fixed_amount_gnf: fixed_amount_gnf ?? null,
      percentage: percentage ?? null,
      funder: funder ?? null,
      valid_from: valid_from ?? new Date().toISOString().split("T")[0],
      valid_to: valid_to ?? null,
      justification,
      created_by: (await supabase.auth.getUser()).data.user?.id,
    })
    .select()
    .single();

  if (createError) {
    console.error("Benefit creation error:", createError);
    return NextResponse.json({ error: "erreur_creation" }, { status: 500 });
  }

  const response = NextResponse.json({ benefit }, { status: 201 });
  if (session) setSessionCookies(response, session);
  return response;
}