import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { buildScolarite, type StatutFrais } from "@/lib/scolarite";
import { isMissingStudentPhotoUrlColumn } from "@/lib/student-photo-compat";
import { resolveStudentPhotoUrlServer } from "@/lib/student-photo-url";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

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
    supabase.from("payments").select("id, student_id, fee_id, montant_gnf, recu_le, note, validation_status").eq("school_id", schoolId),
  ]);

  // Keep the legacy Scolarité endpoint working until photo_url is migrated.
  const elevesRes =
    elevesWithPhotoRes.error && isMissingStudentPhotoUrlColumn(elevesWithPhotoRes.error)
      ? await admin.from("students").select("id, nom, classe_id").eq("school_id", schoolId).is("archived_at", null).order("nom")
      : elevesWithPhotoRes;

  if (classesRes.error || elevesRes.error || fraisRes.error || reglementsRes.error) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  // Résoudre les URLs de photos côté serveur
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const elevesWithResolvedPhotos = await Promise.all(
    ((elevesRes.data ?? []) as Array<{ photo_url?: string | null }>).map(async (eleve) => ({
      ...eleve,
      photo_url: await resolveStudentPhotoUrlServer(
        eleve.photo_url ?? null,
        admin,
        schoolId,
        supabaseUrl
      ),
    }))
  );

  const result = buildScolarite(
    {
      classes: (classesRes.data ?? []) as never,
      eleves: elevesWithResolvedPhotos as never,
      frais: (fraisRes.data ?? []) as never,
      reglements: (reglementsRes.data ?? []) as never,
    },
    { classe, statut, annee_scolaire: anneeScolaire }
  );

  const response = NextResponse.json(result);
  if (session) setSessionCookies(response, session);
  return response;
}
