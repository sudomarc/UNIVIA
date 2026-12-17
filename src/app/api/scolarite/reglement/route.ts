import { NextResponse, type NextRequest } from "next/server";
import { setSessionCookies } from "@/lib/auth";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { resolveLegacySchoolCapability } from "@/lib/legacy-school-access";
import { isReglementDuplicate, validateReglement } from "@/lib/scolarite";
import { requireModuleAccessFromSchoolAccess } from "@/lib/entitlements";

/**
 * POST /api/scolarite/reglement — enregistre un règlement (frais de scolarité).
 * Corps : { student_id, fee_id, montant_gnf, recu_le, note?, confirm_duplicate? }.
 *
 * Un doublon métier (même élève + frais + montant + date) n'est JAMAIS persisté
 * silencieusement : la route renvoie 409 `doublon_confirme` et attend une
 * confirmation explicite (`confirm_duplicate: true`). Deux règlements
 * réellement distincts ne sont ni signalés ni bloqués.
 * Aucune donnée de paiement sensible n'est acceptée (montant + date seulement).
 *
 * Note : dépend de la table `payments`
 * (supabase/migrations/2026-11-16_frais_scolarite.sql).
 */

type Body = {
  student_id?: string;
  fee_id?: string;
  montant_gnf?: number;
  recu_le?: string;
  note?: string;
  confirm_duplicate?: boolean;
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

  const valid = validateReglement(body);
  if (!valid.ok) {
    return NextResponse.json({ error: valid.error }, { status: 400 });
  }
  if (body.confirm_duplicate !== undefined && typeof body.confirm_duplicate !== "boolean") {
    return NextResponse.json({ error: "champs_invalides" }, { status: 400 });
  }


  // A payment must refer to a fee configured for the selected student's class.
  // The privileged lookup is limited to the already-authorized tenant and returns only IDs/class linkage.
  let admin;
  try {
    admin = createSupabaseAdmin();
  } catch {
    return NextResponse.json({ error: "configuration_admin_indisponible" }, { status: 503 });
  }
  const [{ data: student, error: studentError }, { data: fee, error: feeError }] = await Promise.all([
    admin.from("students").select("id,classe_id").eq("id", body.student_id!).eq("school_id", schoolId).is("archived_at", null).maybeSingle(),
    admin.from("fees").select("id,classe_id").eq("id", body.fee_id!).eq("school_id", schoolId).maybeSingle(),
  ]);
  if (studentError || feeError) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }
  if (!student || !fee || student.classe_id !== fee.classe_id) {
    return NextResponse.json({ error: "association_eleve_frais_invalide" }, { status: 400 });
  }

  const { data: existing, error: readError } = await supabase
    .from("payments")
    .select("id, student_id, fee_id, montant_gnf, recu_le, note")
    .eq("school_id", schoolId)
    .eq("student_id", body.student_id!)
    .eq("fee_id", body.fee_id!);
  if (readError) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const doublon = isReglementDuplicate((existing ?? []) as never, {
    student_id: body.student_id!,
    fee_id: body.fee_id!,
    montant_gnf: body.montant_gnf!,
    recu_le: body.recu_le!,
  });

  // Confirmation pré-persistance : un doublon métier n'est jamais inséré sans
  // décision explicite de l'agent comptable.
  if (doublon && body.confirm_duplicate !== true) {
    return NextResponse.json({ error: "doublon_confirme", doublon: true }, { status: 409 });
  }

  // #302 : même workflow que la route tenant — en attente de validation
  // comptable explicite, aucun contournement par l'ancienne route.
  const { error: insertError } = await supabase.from("payments").insert({
    school_id: schoolId,
    student_id: body.student_id,
    fee_id: body.fee_id,
    montant_gnf: body.montant_gnf,
    recu_le: body.recu_le,
    note: body.note ?? null,
    validation_status: "pending",
  });
  if (insertError) {
    return NextResponse.json({ error: "erreur_base" }, { status: 500 });
  }

  const response = NextResponse.json({ ok: true, doublon, validation_status: "pending" }, { status: 201 });
  if (session) setSessionCookies(response, session);
  return response;
}
