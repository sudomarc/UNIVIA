import { NextResponse, type NextRequest } from "next/server";
import { requestAccessToken, createServerSupabase } from "@/lib/auth";
import { checkEntitlements, type EntitlementError } from "@/lib/entitlements";
import { validateDepense } from "@/lib/comptabilite";
import { SchoolCapability } from "@/lib/school-permissions";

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

function handleEntitlementError(error: EntitlementError): NextResponse {
  return NextResponse.json(
    { error: error.message, details: error.details },
    { status: error.status }
  );
}

async function getEntitlements(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  if (!accessToken) {
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("session_requise", 401, {} as any);
  }
  try {
    return await checkEntitlements(accessToken, {
      requiredModule: "finance",
      requiredCapability: "finance_write",
    });
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) throw e;
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("verification_entitlements_echouee", 500, {} as any);
  }
}

export async function POST(request: NextRequest) {
  let entitlementsResult;
  try {
    entitlementsResult = await getEntitlements(request);
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) return handleEntitlementError(e);
    throw e;
  }

  const { schoolId } = entitlementsResult;

  const body = (await request.json().catch(() => null)) as Body | null;
  if (!body) {
    return NextResponse.json({ error: "corps_invalide" }, { status: 400 });
  }

  const valid = validateDepense(body);
  if (!valid.ok) {
    return NextResponse.json({ error: valid.error }, { status: 400 });
  }

  const supabase = createServerSupabase("");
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

  return NextResponse.json({ ok: true }, { status: 201 });
}