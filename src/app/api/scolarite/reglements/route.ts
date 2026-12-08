import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { EntitlementError } from "@/lib/entitlements";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function handleEntitlementError(error: EntitlementError): NextResponse {
  return NextResponse.json(
    { error: error.message, details: error.details },
    { status: error.status }
  );
}

async function getEntitlementsForStudentFinanceRead(request: NextRequest) {
  const result = await resolveLegacySchoolCapability(request, "student_finance_read");
  if (!result.ok) throw new EntitlementError(result.error, result.status);
  return result.access;
}
export async function GET(request: NextRequest) {
  let entitlementsResult;
  try {
    entitlementsResult = await getEntitlementsForStudentFinanceRead(request);
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) return handleEntitlementError(e);
    throw e;
  }

  const { schoolId, supabase } = entitlementsResult;

  const params = request.nextUrl.searchParams;
  const studentId = params.get("student_id") ?? "";
  const feeId = params.get("fee_id");
  if (!UUID.test(studentId) || (feeId && !UUID.test(feeId))) {
    return NextResponse.json({ error: "parametres_invalides" }, { status: 400 });
  }

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
  const { data: student, error: studentError } = await admin
    .from("students")
    .select("id,classe_id")
    .eq("id", studentId)
    .eq("school_id", schoolId)
    .is("archived_at", null)
    .maybeSingle();
  if (studentError) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  if (!student) return NextResponse.json({ error: "eleve_introuvable" }, { status: 404 });

    let query = supabase
    .from("payments")
    .select("id,student_id,fee_id,montant_gnf,recu_le,note")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .order("recu_le", { ascending: false })
    .limit(100);
  if (feeId) query = query.eq("fee_id", feeId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });

  return NextResponse.json({ reglements: data ?? [] });
}