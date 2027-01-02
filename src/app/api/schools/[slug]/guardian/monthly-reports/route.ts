import { NextResponse, type NextRequest } from "next/server";
import { UUID_PATTERN } from "@/lib/academic-route-auth";
import { createServerSupabase, requestAccessToken } from "@/lib/auth";
import {
  guardianVisiblePresenceStudents,
  isClosedMonth,
  previousClosedMonth,
} from "@/lib/guardian-monthly-report";
import { guardianPortalEnabled, type GuardianLink } from "@/lib/guardian-portal";
import { applyRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ slug: string }> };

const LINK_COLUMNS =
  "school_id,student_id,guardian_user_id,status,consent_status,allowed_scopes,validated_by";
const REPORT_COLUMNS =
  "id,student_id,month,present_count,absent_count,late_count,total_count,generated_at";

function missingTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * GET /api/schools/[slug]/guardian/monthly-reports — snapshots mensuels (#578).
 *
 * Portail parent dormant : refus 403 avant toute lecture tant que
 * `UNIVIA_GUARDIAN_PORTAL_ENABLED` n'est pas "true". Ensuite, le parent
 * n'obtient que les rapports de ses étudiants du même établissement,
 * avec lien actif validé, consentement accordé et périmètre `presence`.
 * Aucun identifiant d'étudiant envoyé par le client n'élargit ce périmètre.
 */
export async function GET(request: NextRequest, context: Context) {
  if (!guardianPortalEnabled()) {
    return NextResponse.json({ error: "module_dormant_desactive" }, { status: 403 });
  }

  const { slug } = await context.params;
  const rl = applyRateLimit(request, {
    max: 30,
    windowMs: 60_000,
    keyPrefix: "tenant:guardian-monthly-report",
  });
  if (!rl.allowed) return NextResponse.json({ error: "trop_de_requetes" }, { status: 429 });

  const token = requestAccessToken(request);
  if (!token) return NextResponse.json({ error: "session_requise" }, { status: 401 });
  const supabase = createServerSupabase(token);
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) return NextResponse.json({ error: "session_invalide" }, { status: 401 });

  const params = request.nextUrl.searchParams;
  const month = params.get("month") ?? previousClosedMonth();
  if (!isClosedMonth(month)) {
    return NextResponse.json({ error: "mois_invalide" }, { status: 400 });
  }

  const admin = createSupabaseAdmin();
  const { data: school, error: schoolError } = await admin
    .from("schools")
    .select("id,name,slug")
    .eq("slug", slug)
    .maybeSingle();
  if (schoolError || !school) {
    return NextResponse.json({ error: "etablissement_introuvable" }, { status: 404 });
  }

  const { data: links, error: linkError } = await supabase
    .from("guardian_links")
    .select(LINK_COLUMNS)
    .eq("guardian_user_id", user.id);
  if (linkError) {
    return NextResponse.json(
      { error: missingTable(linkError.code) ? "fonctionnalite_non_deployee" : "lien_indisponible" },
      { status: missingTable(linkError.code) ? 503 : 500 }
    );
  }

  let visibleStudents = guardianVisiblePresenceStudents(
    (links ?? []) as GuardianLink[],
    school.id,
    true
  );
  if (visibleStudents.length === 0) {
    return NextResponse.json({ error: "lien_parent_non_valide" }, { status: 403 });
  }

  const requestedStudentId = params.get("student_id");
  if (requestedStudentId !== null) {
    if (!UUID_PATTERN.test(requestedStudentId)) {
      return NextResponse.json({ error: "eleve_invalide" }, { status: 400 });
    }
    if (!visibleStudents.includes(requestedStudentId)) {
      return NextResponse.json({ error: "lien_parent_non_valide" }, { status: 403 });
    }
    visibleStudents = [requestedStudentId];
  }

  const { data: reports, error: reportError } = await supabase
    .from("guardian_monthly_attendance_reports")
    .select(REPORT_COLUMNS)
    .eq("school_id", school.id)
    .eq("guardian_user_id", user.id)
    .eq("month", month)
    .in("student_id", visibleStudents)
    .order("generated_at", { ascending: false });
  if (reportError) {
    return NextResponse.json(
      {
        error: missingTable(reportError.code)
          ? "fonctionnalite_non_deployee"
          : "rapport_indisponible",
      },
      { status: missingTable(reportError.code) ? 503 : 500 }
    );
  }

  // Nom + matricule pour l'affichage : jamais l'UUID en face du parent.
  // Lecture bornée aux élèves déjà autorisés ci-dessus, même école.
  const { data: students } = await admin
    .from("students")
    .select("id,nom,prenom,matricule")
    .eq("school_id", school.id)
    .in("id", visibleStudents);
  const studentById = new Map(
    ((students ?? []) as { id: string; nom: string; prenom: string | null; matricule: string | null }[]).map(
      (student) => [student.id, student]
    )
  );

  return NextResponse.json({
    school: { id: school.id, name: school.name, slug: school.slug },
    month,
    reports: (reports ?? []).map((report) => {
      const student = studentById.get(report.student_id);
      return {
        ...report,
        student_name: student
          ? [student.prenom, student.nom].filter(Boolean).join(" ")
          : null,
        student_matricule: student?.matricule ?? null,
      };
    }),
  });
}
