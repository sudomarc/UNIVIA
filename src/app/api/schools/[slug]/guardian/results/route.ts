import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import { applyRateLimit } from "@/lib/rate-limit";
import { canGuardianSee, guardianPortalEnabled, type GuardianLink } from "@/lib/guardian-portal";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ slug: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COLUMNS = "id,student_id,academic_year_id,academic_period_id,semester_id,status,average,credits_earned,decision,published_at";

function missingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

export async function GET(request: NextRequest, context: Context) {
  if (!guardianPortalEnabled()) {
    return NextResponse.json({ error: "module_dormant_desactive" }, { status: 403 });
  }
  const { slug } = await context.params;
  const rl = applyRateLimit(request, { max: 30, windowMs: 60_000, keyPrefix: "tenant:guardian-results" });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const token = requestAccessToken(request);
  if (!token) return NextResponse.json({ error: "session_requise" }, { status: 401 });
  const supabase = createServerSupabase(token);
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const admin = createSupabaseAdmin();
  const { data: school, error: schoolError } = await admin.from("schools").select("id,name,slug").eq("slug", slug).maybeSingle();
  if (schoolError || !school) return NextResponse.json({ error: "etablissement_introuvable" }, { status: 404 });

  const { data: links, error: linkError } = await supabase
    .from("guardian_links")
    .select("school_id,student_id,guardian_user_id,status,consent_status,allowed_scopes,validated_by")
    .eq("guardian_user_id", user.id)
    .eq("school_id", school.id);
  if (linkError) {
    return NextResponse.json({ error: missingTable(linkError.code) ? "fonctionnalite_non_deployee" : "lien_indisponible" }, { status: missingTable(linkError.code) ? 503 : 500 });
  }

  const visible = ((links ?? []) as GuardianLink[]).filter((link) => canGuardianSee(link, { schoolId: school.id, studentId: link.student_id, scope: "results_published" }, true));
  if (visible.length === 0) return NextResponse.json({ error: "acces_refuse" }, { status: 403 });

  const requestedStudentId = request.nextUrl.searchParams.get("student_id");
  let studentIds = visible.map((link) => link.student_id);
  if (requestedStudentId !== null) {
    if (!UUID.test(requestedStudentId) || !studentIds.includes(requestedStudentId)) {
      return NextResponse.json({ error: "acces_refuse" }, { status: 403 });
    }
    studentIds = [requestedStudentId];
  }

  const { data, error } = await supabase
    .from("student_results")
    .select(COLUMNS)
    .eq("school_id", school.id)
    .in("student_id", studentIds)
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .limit(100);
  if (error) {
    return NextResponse.json({ error: missingTable(error.code) ? "fonctionnalite_non_deployee" : "resultats_indisponibles" }, { status: missingTable(error.code) ? 503 : 500 });
  }

  const { data: students } = await admin
    .from("students")
    .select("id,nom,prenom,matricule")
    .eq("school_id", school.id)
    .in("id", studentIds);
  const byId = new Map((students ?? []).map((student) => [student.id, student]));
  const results = (data ?? []).map((row) => {
    const student = byId.get(row.student_id);
    return {
      ...row,
      student_name: student ? [student.prenom, student.nom].filter(Boolean).join(" ") : "Étudiant",
      student_matricule: student?.matricule ?? null,
    };
  });

  return NextResponse.json({ school: { id: school.id, name: school.name, slug: school.slug }, results });
}
