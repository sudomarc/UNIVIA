import { NextResponse, type NextRequest } from "next/server";
import { requestAccessToken, setSessionCookies } from "@/lib/auth";
import { resolveSchoolAccessWithEntitlements } from "@/lib/school-entitlements-guard";
import { roleCanAccess } from "@/lib/school-permissions";
import { EntitlementError, requireModuleAccess } from "@/lib/entitlements";
import { getSchoolFinanceSummary } from "@/lib/school-finance-summary";

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const accessToken = requestAccessToken(request);
  const auth = await resolveSchoolAccessWithEntitlements(request, slug, "core");
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { access } = auth;
  const { supabase, school, role, teacherId } = access;
  const token = access.session?.access_token ?? accessToken ?? "";
  const isTeacher = role === "teacher";
  let canAcademic = roleCanAccess(role, "academic_write");
  let canFinance = roleCanAccess(role, "finance_read");

  if (canAcademic || isTeacher) {
    try {
      await requireModuleAccess(token, {
        requiredModule: "academic",
        requiredCapability: isTeacher ? "teacher_workspace" : "academic_write",
        expectedSchoolId: school.id,
        allowGracePeriod: true,
      });
    } catch (error) {
      if (error instanceof EntitlementError && error.message === "module_non_inclus") {
        canAcademic = false;
      } else if (error instanceof EntitlementError) {
        return NextResponse.json({ error: error.message, details: error.details }, { status: error.status });
      } else {
        return NextResponse.json({ error: "verification_entitlements_echouee" }, { status: 503 });
      }
    }
  }

  if (canFinance) {
    try {
      await requireModuleAccess(token, {
        requiredModule: "finance",
        requiredCapability: "finance_read",
        expectedSchoolId: school.id,
        allowGracePeriod: true,
      });
    } catch (error) {
      if (error instanceof EntitlementError && error.message === "module_non_inclus") {
        canFinance = false;
      } else if (error instanceof EntitlementError) {
        return NextResponse.json({ error: error.message, details: error.details }, { status: error.status });
      } else {
        return NextResponse.json({ error: "verification_entitlements_echouee" }, { status: 503 });
      }
    }
  }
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
    try {
      // finance_read permits aggregate indicators only; individual ledgers remain
      // behind student_finance_read and accountant-only RLS policies.
      const summary = await getSchoolFinanceSummary(access);
      finance = {
        collected: summary.collected,
        expenses: summary.expenses,
        paymentsCount: summary.paymentsCount,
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
