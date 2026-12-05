import { NextResponse, type NextRequest } from "next/server";
import { requestAccessToken } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { checkEntitlements, type EntitlementError } from "@/lib/entitlements";
import { buildScolarite, type StatutFrais } from "@/lib/scolarite";
import { isMissingStudentPhotoUrlColumn } from "@/lib/student-photo-compat";
import { SchoolCapability } from "@/lib/school-permissions";

/**
 * GET /api/scolarite — service scolarité (frais).
 * Params : classe?, statut? (regle | partiel | impaye | sans-frais).
 * Réponse : lignes par élève (attendu / réglé / solde / statut), résumé par
 * classe et totaux. Accès réservé à la Comptabilité par `student_finance_read`. Les données minimales d'identification sont recherchées côté serveur avec le tenant déjà vérifié ; les règlements restent filtrés par RLS.
 *
 * Note : dépend des tables `fees` et `payments`
 * (supabase/migrations/2026-11-16_frais_scolarite.sql). Tant que la migration
 * n'est pas appliquée, l'endpoint répond `erreur_base` (500).
 */

const STATUTS: StatutFrais[] = ["regle", "partiel", "impaye", "sans-frais"];

function handleEntitlementError(error: EntitlementError): NextResponse {
  return NextResponse.json(
    { error: error.message, details: error.details },
    { status: error.status }
  );
}

async function getEntitlementsForStudentFinanceRead(request: NextRequest) {
  const accessToken = requestAccessToken(request);
  if (!accessToken) {
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("session_requise", 401, {} as any);
  }
  try {
    return await checkEntitlements(accessToken, {
      requiredModule: "finance",
      requiredCapability: "student_finance_read",
    });
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) throw e;
    const { EntitlementError } = await import("@/lib/entitlements");
    throw new EntitlementError("verification_entitlements_echouee", 500, {} as any);
  }
}

export async function GET(request: NextRequest) {
  let entitlementsResult;
  try {
    entitlementsResult = await getEntitlementsForStudentFinanceRead(request);
  } catch (e) {
    if (e instanceof (await import("@/lib/entitlements")).EntitlementError) return handleEntitlementError(e);
    throw e;
  }

  const { schoolId } = entitlementsResult;

  const params = request.nextUrl.searchParams;
  const classe = params.get("classe") ?? undefined;
  const statutParam = params.get("statut");
  const statut = STATUTS.includes(statutParam as StatutFrais)
    ? (statutParam as StatutFrais)
    : undefined;
  const anneeParam = params.get("annee_scolaire");
  const anneeScolaire = anneeParam && /^\d{4}-\d{4}$/.test(anneeParam) ? anneeParam : undefined;
  if (anneeParam && !anneeScolaire) {
    return NextResponse.json({ error: "annee_scolaire_invalide" }, { status: 400 });
  }

  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }

  const [classesRes, elevesWithPhotoRes, fraisRes, reglementsRes] = await Promise.all([
    admin.from("classes").select("id, nom").eq("school_id", schoolId).order("nom"),
    admin.from("students").select("id, nom, classe_id, photo_url").eq("school_id", schoolId).is("archived_at", null).order("nom"),
    admin.from("fees").select("id, classe_id, libelle, annee_scolaire, montant_gnf, echeance").eq("school_id", schoolId),
    admin.from("payments").select("id, student_id, fee_id, montant_gnf, recu_le, note").eq("school_id", schoolId),
  ]);

  // Keep the legacy Scolarité endpoint working until photo_url is migrated.
  const elevesRes =
    elevesWithPhotoRes.error && isMissingStudentPhotoUrlColumn(elevesWithPhotoRes.error)
      ? await admin.from("students").select("id, nom, classe_id").eq("school_id", schoolId).is("archived_at", null).order("nom")
      : elevesWithPhotoRes;

  if (classesRes.error || elevesRes.error || fraisRes.error || reglementsRes.error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const result = buildScolarite(
    {
      classes: (classesRes.data ?? []) as never,
      eleves: (elevesRes.data ?? []) as never,
      frais: (fraisRes.data ?? []) as never,
      reglements: (reglementsRes.data ?? []) as never,
    },
    { classe, statut, annee_scolaire: anneeScolaire }
  );

  return NextResponse.json(result);
}