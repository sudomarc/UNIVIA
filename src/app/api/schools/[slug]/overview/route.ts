import { NextResponse, type NextRequest } from "next/server";
import { REFRESH_COOKIE, requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { sumPagedAmounts } from "@/lib/paged-financial-totals";

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const accessToken = requestAccessToken(request);
  const auth = await resolveSchoolAccess(accessToken, slug, request.cookies.get(REFRESH_COOKIE)?.value);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { access } = auth;
  const { supabase, school, role, teacherId } = access;
  const canAcademic = roleCanAccess(role, "academic_write");
  const canFinance = roleCanAccess(role, "finance_read");
  const isTeacher = role === "teacher";
  let academicMetrics: { students: number; classes: number; teachers: number } | null = null;
  if (canAcademic) {
    const counts = await Promise.all([
      supabase.from("students").select("id", { count: "exact", head: true }).eq("school_id", school.id).is("archived_at", null).eq("is_demo", school.is_demo),
      supabase.from("classes").select("id", { count: "exact", head: true }).eq("school_id", school.id).is("archived_at", null).eq("is_demo", school.is_demo),
      supabase.from("teachers").select("id", { count: "exact", head: true }).eq("school_id", school.id).is("archived_at", null).eq("is_demo", school.is_demo),
    ]);
    if (counts.some((item) => item.error)) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    academicMetrics = { students: counts[0].count ?? 0, classes: counts[1].count ?? 0, teachers: counts[2].count ?? 0 };
  }

  let courses: unknown[] = [];
  if (isTeacher) {
    if (!teacherId) return NextResponse.json({ error: "profil_enseignant_non_associe" }, { status: 409 });
    const result = await supabase.from("courses").select("id,nom,classe_id,jour_semaine,heure_debut,heure_fin")
      .eq("school_id", school.id).eq("teacher_id", teacherId).eq("is_demo", school.is_demo)
      .is("archived_at", null).order("jour_semaine").order("heure_debut");
    if (result.error) return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    courses = result.data ?? [];
  }

  let finance: { collected: number; expenses: number; paymentsCount: number } | null = null;
  if (canFinance) {
    const sumSchoolTable = (table: "payments" | "expenses") =>
      sumPagedAmounts(async (afterId, pageSize) => {
        let query = supabase.from(table)
          .select("id,montant_gnf")
          .eq("school_id", school.id)
          .order("id", { ascending: true })
          .limit(pageSize);
        if (afterId) query = query.gt("id", afterId);
        return query;
      });

    try {
      const [payments, expenses] = await Promise.all([
        sumSchoolTable("payments"),
        sumSchoolTable("expenses"),
      ]);
      finance = {
        collected: payments.amount,
        expenses: expenses.amount,
        paymentsCount: payments.count,
      };
    } catch {
      return NextResponse.json({ error: "erreur_base" }, { status: 500 });
    }
  }

  const payload = {
    school: { name: school.name, slug: school.slug, isDemo: school.is_demo },
    role,
    capabilities: { academicWrite: canAcademic, financeRead: canFinance, teacherWorkspace: isTeacher },
    metrics: academicMetrics,
    finance,
    courses,
  };
  const response = NextResponse.json(payload);
  if (access.session) setSessionCookies(response, access.session);
  return response;
}
