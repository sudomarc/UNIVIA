import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { buildComptabilite } from "@/lib/comptabilite";
import { isIsoDate } from "@/lib/dashboard";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

function missingColumn(error: { code?: string } | null | undefined): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}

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

  const cancellationColumn = await supabase.from("expenses")
    .select("cancelled_at")
    .eq("school_id", schoolId)
    .limit(1);
  if (cancellationColumn.error && !missingColumn(cancellationColumn.error)) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const recettesRes = await supabase.from("payments")
    .select("id, montant_gnf, recu_le, validation_status")
    .eq("school_id", schoolId);
  const depensesRes = cancellationColumn.error
    ? await supabase.from("expenses")
        .select("id, libelle, categorie, montant_gnf, date_depense, note")
        .eq("school_id", schoolId)
    : await supabase.from("expenses")
        .select("id, libelle, categorie, montant_gnf, date_depense, note, cancelled_at")
        .eq("school_id", schoolId)
        .is("cancelled_at", null);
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

  const response = NextResponse.json(result);
  if (session) setSessionCookies(response, session);
  return response;
}
