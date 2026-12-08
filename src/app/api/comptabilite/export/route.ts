import { NextResponse, type NextRequest } from "next/server";
import { EntitlementError } from "@/lib/entitlements";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { buildComptabilite, buildComptabiliteCsv } from "@/lib/comptabilite";
import { isIsoDate } from "@/lib/dashboard";

/**
 * GET /api/comptabilite/export — export CSV du grand livre (recettes + dépenses).
 * Params : from?, to?.
 */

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
  const from = params.get("from") ?? undefined;
  const to = params.get("to") ?? undefined;
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to)) || (from && to && from > to)) {
    return NextResponse.json({ error: "periode_invalide" }, { status: 400 });
  }

    const [recettesRes, depensesRes] = await Promise.all([
    supabase.from("payments").select("id, montant_gnf, recu_le").eq("school_id", schoolId),
    supabase.from("expenses").select("id, libelle, categorie, montant_gnf, date_depense, note").eq("school_id", schoolId),
  ]);
  if (recettesRes.error || depensesRes.error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const result = buildComptabilite(
    {
      recettes: (recettesRes.data ?? []) as never,
      depenses: (depensesRes.data ?? []) as never,
    },
    { from, to }
  );

  const suffix = from || to ? `-${from ?? "debut"}_${to ?? "fin"}` : "";
  const response = new NextResponse(buildComptabiliteCsv(result.ecritures), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="comptabilite${suffix}.csv"`,
    },
  });
  return response;
}