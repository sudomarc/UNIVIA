import type { NextRequest } from "next/server";
import { applyRateLimit } from "@/lib/rate-limit";
import { authorizeAcademicRequest, tenantJson, UUID_PATTERN } from "@/lib/academic-route-auth";
import { rankResults } from "@/lib/result-ranking";

type Context = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { slug } = await context.params;
  const auth = await authorizeAcademicRequest(request, slug, "academic_read");
  if (!auth.ok) return auth.response;
  const { access } = auth;

  const rl = applyRateLimit(request, { max: 60, windowMs: 60_000, keyPrefix: "tenant:student-results:ranking" });
  if (!rl.allowed) return tenantJson(access, { error: "trop_de_requetes" }, { status: 429 });

  const params = request.nextUrl.searchParams;
  const yearId = params.get("academic_year_id");
  const periodId = params.get("academic_period_id");
  const semesterId = params.get("semester_id");
  if (!yearId || !UUID_PATTERN.test(yearId)) return tenantJson(access, { error: "annee_requise" }, { status: 400 });
  if ((periodId && !UUID_PATTERN.test(periodId)) || (semesterId && !UUID_PATTERN.test(semesterId))) {
    return tenantJson(access, { error: "parametre_invalide" }, { status: 400 });
  }

  let query = access.supabase
    .from("student_results")
    .select("id,student_id,administrative_enrollment_id,academic_year_id,academic_period_id,semester_id,status,average,credits_earned,decision")
    .eq("school_id", access.school.id)
    .eq("academic_year_id", yearId)
    .in("status", ["calculated", "validated", "published"]);
  if (periodId) query = query.eq("academic_period_id", periodId);
  if (semesterId) query = query.eq("semester_id", semesterId);
  const { data, error } = await query.limit(2000);
  if (error) return tenantJson(access, { error: "erreur_base" }, { status: 500 });

  const rows = (data ?? []) as Array<{ student_id: string; average: number | null; status: string; id: string; administrative_enrollment_id: string; credits_earned: number | null; decision: string | null }>;
  const ranked = rankResults(rows.map((row) => ({ student_id: row.student_id, average: row.average, status: row.status })));
  const rankByStudent = new Map(ranked.map((row) => [row.student_id, row]));
  const { data: students } = await access.supabase
    .from("students")
    .select("id,nom,prenom,matricule")
    .eq("school_id", access.school.id)
    .in("id", [...new Set(rows.map((row) => row.student_id))]);
  const byId = new Map((students ?? []).map((student) => [student.id, student]));
  const result = rows.map((row) => {
      const student = byId.get(row.student_id);
      return {
        ...row,
        student_name: student ? [student.prenom, student.nom].filter(Boolean).join(" ") : "Étudiant",
        student_matricule: student?.matricule ?? null,
        ...(rankByStudent.get(row.student_id) ?? { rank: null, tie: false }),
      };
    })
    .sort((a, b) => (a.rank ?? 999999) - (b.rank ?? 999999) || (b.average ?? -1) - (a.average ?? -1));

  return tenantJson(access, { ranking: result, total_ranked: ranked.filter((row) => row.rank !== null).length });
}
