import { NextResponse, type NextRequest } from "next/server";
import { EntitlementError } from "@/lib/entitlements";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { buildComptabilite } from "@/lib/comptabilite";
import { isIsoDate } from "@/lib/dashboard";

/**
 * GET /api/comptabilite — service comptabilité (recettes + dépenses + solde).
 * Params : from?, to? (dates ISO, période inclusive).
 * Réponse : grand livre, dépenses par catégorie, totaux (recettes/dépenses/solde).
 * Accès réservé à la Comptabilité par `student_finance_read` ; RLS filtre côté base.
 *
 * Recettes = règlements de frais (`payments`, voir scolarité).
 * Dépenses = table `expenses` (supabase/migrations/2026-11-16_depenses.sql).
 * Tant que les migrations ne sont pas appliquées, l'endpoint répond `erreur_base`.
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

  const supabase = supabase;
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

  return NextResponse.json(result);
}