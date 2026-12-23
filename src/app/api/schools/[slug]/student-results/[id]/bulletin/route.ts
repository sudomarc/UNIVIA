import { Buffer } from "node:buffer";
import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { authorizeAcademicRequest, tenantJson, UUID_PATTERN } from "@/lib/academic-route-auth";
import { formatBulletinLines, rankResults } from "@/lib/result-ranking";
import { buildTextPdf } from "@/lib/payment-receipt";

type Context = { params: Promise<{ slug: string; id: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug, id } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:student-results:bulletin" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });
  if (!UUID_PATTERN.test(id)) return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });

  const { data: result, error } = await access.supabase
    .from("student_results")
    .select("id,student_id,academic_year_id,academic_period_id,semester_id,status,average,credits_earned,decision")
    .eq("school_id", access.school.id)
    .eq("id", id)
    .maybeSingle();
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });
  if (!result) return tenantJson(access, { error: "resultat_introuvable" }, { status: 404 });

  const { data: student } = await access.supabase
    .from("students")
    .select("nom,prenom,matricule")
    .eq("school_id", access.school.id)
    .eq("id", result.student_id)
    .maybeSingle();
  const studentName = [student?.prenom, student?.nom].filter(Boolean).join(" ") || "Etudiant";

  let rank: number | null = null;
  let totalRanked: number | null = null;
  let periodLabel = "Periode";
  if (result.academic_year_id) {
    let cohortQuery = access.supabase
      .from("student_results")
      .select("student_id,average,status")
      .eq("school_id", access.school.id)
      .eq("academic_year_id", result.academic_year_id)
      .in("status", ["calculated", "validated", "published"]);
    cohortQuery = result.academic_period_id ? cohortQuery.eq("academic_period_id", result.academic_period_id) : cohortQuery.is("academic_period_id", null);
    cohortQuery = result.semester_id ? cohortQuery.eq("semester_id", result.semester_id) : cohortQuery.is("semester_id", null);
    const { data: cohort } = await cohortQuery.limit(2000);
    const ranked = rankResults((cohort ?? []) as Array<{ student_id: string; average: number | null; status: string }>);
    const mine = ranked.find((row) => row.student_id === result.student_id);
    rank = mine?.rank ?? null;
    totalRanked = ranked.filter((row) => row.rank !== null).length;
  }
  if (result.academic_period_id) periodLabel = `Periode ${result.academic_period_id.slice(0, 8)}`;
  if (result.semester_id) periodLabel = `Semestre ${result.semester_id.slice(0, 8)}`;

  const pdf = buildTextPdf(formatBulletinLines({
    schoolName: access.school.name,
    studentName,
    periodLabel,
    average: result.average === null ? null : Number(result.average),
    creditsEarned: result.credits_earned === null ? null : Number(result.credits_earned),
    decision: result.decision,
    rank,
    totalRanked,
    status: result.status,
  }));

  return new Response(Buffer.from(pdf), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="bulletin-${id}.pdf"`,
    },
  });
}


