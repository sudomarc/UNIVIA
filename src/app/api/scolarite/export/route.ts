import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { buildScolarite, buildScolariteCsv, type StatutFrais } from "@/lib/scolarite";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

/**
 * GET /api/scolarite/export — export CSV des frais (une ligne par élève).
 * Params : classe?, statut?.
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

  const [classesRes, elevesRes, fraisRes, reglementsRes] = await Promise.all([
    admin.from("classes").select("id, nom").eq("school_id", schoolId).order("nom"),
    admin.from("students").select("id, nom, classe_id").eq("school_id", schoolId).is("archived_at", null).order("nom"),
    admin.from("fees").select("id, classe_id, libelle, annee_scolaire, montant_gnf, echeance").eq("school_id", schoolId),
    supabase.from("payments").select("id, student_id, fee_id, montant_gnf, recu_le, note, validation_status").eq("school_id", schoolId),
  ]);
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

  const response = new NextResponse(buildScolariteCsv(result.lignes), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="scolarite${classe ? `-${classe}` : ""}${anneeScolaire ? `-${anneeScolaire}` : ""}.csv"`,
    },
  });
  if (session) setSessionCookies(response, session);
  return response;
}
