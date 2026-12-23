import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import {
  portalCollectedTotal,
  projectStudentProfile,
  resolvePortalStudent,
  visiblePortalDocuments,
  visiblePortalResults,
} from "@/lib/student-portal";

type Context = { params: Promise<{ slug: string }> };

/**
 * GET /api/schools/[slug]/student-portal — dossier personnel (#203).
 *
 * L'étudiant est résolu depuis le lien compte ↔ étudiant créé par
 * l'établissement, jamais depuis un identifiant client : un
 * `student_id` différent est refusé (403). Résultats publiés et
 * documents valides uniquement. Repli 503 tant que la migration
 * 20261227000015 n'est pas appliquée en Production.
 */
export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const rl = applyRateLimit(request, {
    max: 60,
    windowMs: 60_000,
    keyPrefix: "tenant:student-portal",
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });
  }

  const token = requestAccessToken(request);
  if (!token) return NextResponse.json({ error: "session_requise" }, { status: 401 });
  const supabase = createServerSupabase(token);
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.json({ error: "session_invalide" }, { status: 401 });
  }

  const { data: school, error: schoolError } = await supabase
    .from("schools")
    .select("id,name,slug")
    .eq("slug", slug)
    .maybeSingle();
  if (schoolError) {
    return NextResponse.json({ error: "etablissement_indisponible" }, { status: 500 });
  }
  if (!school) {
    return NextResponse.json({ error: "etablissement_introuvable" }, { status: 404 });
  }

  const { data: link, error: linkError } = await supabase
    .from("student_account_links")
    .select("school_id,student_id,user_id,status")
    .eq("school_id", school.id)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (linkError) {
    const missing =
      linkError.code === "42P01" || linkError.code === "PGRST205";
    return NextResponse.json(
      { error: missing ? "fonctionnalite_non_deployee" : "portail_indisponible" },
      { status: missing ? 503 : 500 }
    );
  }

  const resolved = resolvePortalStudent(
    link,
    request.nextUrl.searchParams.get("student_id")
  );
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }
  const studentId = resolved.studentId;

  const { data: student, error: studentError } = await supabase
    .from("students")
    .select("id,nom,prenom,matricule,classe_id,email")
    .eq("id", studentId)
    .eq("school_id", school.id)
    .maybeSingle();
  if (studentError || !student) {
    return NextResponse.json({ error: "dossier_indisponible" }, { status: 500 });
  }

  const [resultsResult, paymentsResult, documentsResult] = await Promise.all([
    supabase
      .from("student_results")
      .select("id,student_id,status,average,credits_earned,decision,published_at")
      .eq("school_id", school.id)
      .eq("student_id", studentId)
      .eq("status", "published"),
    supabase
      .from("payments")
      .select("id,student_id,montant_gnf,recu_le,validation_status")
      .eq("school_id", school.id)
      .eq("student_id", studentId),
    supabase
      .from("official_documents")
      .select("id,student_id,document_type,reference,status,issued_at")
      .eq("school_id", school.id)
      .eq("student_id", studentId)
      .eq("status", "valid"),
  ]);

  // Repli avant application de la migration #302 : sans colonne de
  // validation, les paiements historiques comptent comme encaissés.
  let paymentRows = paymentsResult.data;
  if (paymentsResult.error) {
    const fallback = await supabase
      .from("payments")
      .select("id,student_id,montant_gnf,recu_le")
      .eq("school_id", school.id)
      .eq("student_id", studentId);
    paymentRows = (fallback.data ?? []).map((payment) => ({
      ...payment,
      validation_status: null,
    }));
  }
  const payments = (paymentRows ?? []).map((payment) => ({
    ...payment,
    montant_gnf: Number(payment.montant_gnf ?? 0),
  }));

  return NextResponse.json(
    {
      school: { name: school.name, slug: school.slug },
      profile: projectStudentProfile(student),
      results: visiblePortalResults(resultsResult.data ?? [], studentId),
      documents: visiblePortalDocuments(documentsResult.data ?? [], studentId),
      finance: {
        collected_gnf: portalCollectedTotal(payments, studentId),
        payments: payments.filter(
          (payment) =>
            payment.validation_status === "validated" ||
            payment.validation_status === "legacy" ||
            payment.validation_status === null
        ),
        // Consultation lecture seule : paiements en attente de
        // validation par la comptabilité, visibles mais non modifiables.
        pending_payments: payments.filter(
          (payment) => payment.validation_status === "pending"
        ),
      },
    },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
}
