import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { buildComptabilite, buildComptabiliteCsv } from "@/lib/comptabilite";
import { isIsoDate } from "@/lib/dashboard";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

/**
 * GET /api/comptabilite/export — export CSV du grand livre (recettes + dépenses).
 * Params : from?, to?.
 */

export async function GET(request: NextRequest) {
  const auth = await resolveLegacySchoolCapability(request, "student_finance_read");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { schoolId, supabase, session, role } = auth.access;

  // Vérifier l'entitlement pour le module finance
  const entitlementCheck = await requireModuleAccessFromSchoolAccess(
    { supabase, userId: "", email: null, school: { id: schoolId, name: "", slug: "", status: "active", is_demo: false }, role, teacherId: null, session },
    "finance"
  );
  if (!entitlementCheck.ok) {
    return NextResponse.json({ error: entitlementCheck.error }, { status: entitlementCheck.status });
  }

  const params = request.nextUrl.searchParams;
  const from = params.get("from") ?? undefined;
  const to = params.get("to") ?? undefined;
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to)) || (from && to && from > to)) {
    return NextResponse.json({ error: "periode_invalide" }, { status: 400 });
  }

  const [recettesRes, depensesRes] = await Promise.all([
    supabase.from("payments").select("id, montant_gnf, recu_le, validation_status").eq("school_id", schoolId),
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
  if (session) setSessionCookies(response, session);
  return response;
}
