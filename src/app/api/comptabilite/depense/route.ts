import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { validateDepense } from "@/lib/comptabilite";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

/**
 * POST /api/comptabilite/depense — enregistre une dépense.
 * Corps : { libelle, categorie, montant_gnf, date_depense, note? }.
 * Aucune donnée sensible : libellé + montant GNF + date (+ note libre).
 * Dépend de la table `expenses`
 * (supabase/migrations/2026-11-16_depenses.sql).
 */

type Body = {
  libelle?: string;
  categorie?: string;
  montant_gnf?: number;
  date_depense?: string;
  note?: string;
};

export async function POST(request: NextRequest) {
  const auth = await resolveLegacySchoolCapability(request, "finance_write");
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

  const body = (await request.json().catch(() => null)) as Body | null;
  if (!body) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const valid = validateDepense(body);
  if (!valid.ok) {
    return NextResponse.json({ error: valid.error }, { status: 400 });
  }

  const { error } = await supabase.from("expenses").insert({
    school_id: schoolId,
    libelle: body.libelle,
    categorie: body.categorie,
    montant_gnf: body.montant_gnf,
    date_depense: body.date_depense,
    note: body.note ?? null,
  });
  if (error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const response = NextResponse.json({ ok: true }, { status: 201 });
  if (session) setSessionCookies(response, session);
  return response;
}
