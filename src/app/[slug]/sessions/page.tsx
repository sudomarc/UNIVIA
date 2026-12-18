import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { canManageSessions, canReadSessions } from "@/lib/teaching-assignment";
import SchoolShell from "@/components/schools/SchoolShell";
import TeachingSessions, {
  type AssignmentOption,
  type SessionRow,
} from "@/components/schools/TeachingSessions";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Séances — UNIVIA" };

/**
 * Séances datées (#182) : liste tenant-scopée, création depuis une
 * affectation active et annulation motivée. Un enseignant ne voit que
 * ses séances. Hors navigation en mode pilote (module post-pilote).
 */
export default async function SchoolSessionsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const jar = await cookies();
  const result = await resolveSchoolAccess(
    jar.get(SESSION_COOKIE)?.value,
    slug,
    jar.get(REFRESH_COOKIE)?.value
  );
  if (!result.ok) {
    if (result.status === 401) redirect("/login");
    if (result.status === 404) notFound();
    redirect(`/${slug}/dashboard`);
  }

  const { access } = result;
  if (!canReadSessions(access.role)) redirect(`/${slug}/dashboard`);
  const schoolId = access.school.id;
  const canManage = canManageSessions(access.role);

  const shell = (children: React.ReactNode) => (
    <SchoolShell
      schoolName={access.school.name}
      slug={slug}
      role={access.role}
      email={access.email}
    >
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>GESTION ACADÉMIQUE</p>
            <h1 className={styles.title}>Séances</h1>
            <p className={styles.lead}>
              Séances datées rattachées aux affectations. Les conflits
              enseignant, groupe et salle sont détectés côté serveur ;
              deux séances adjacentes ne sont pas en conflit.
            </p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        {children}
      </div>
    </SchoolShell>
  );

  if (access.role === "teacher" && !access.teacherId) {
    return shell(
      <div className={styles.notice}>
        Votre compte n’est pas encore associé à une fiche enseignant. Aucune
        séance n’est affichée tant que cette association n’est pas faite par
        la direction.
      </div>
    );
  }

  let sessionsQuery = access.supabase
    .from("teaching_sessions")
    .select(
      "id,teaching_assignment_id,teacher_id,student_group_id,room,room_capacity,starts_at,ends_at,status,cancel_reason"
    )
    .eq("school_id", schoolId)
    .order("starts_at", { ascending: true })
    .limit(500);
  if (access.role === "teacher") {
    sessionsQuery = sessionsQuery.eq("teacher_id", access.teacherId);
  }
  const sessionsResult = await sessionsQuery;
  if (sessionsResult.error) {
    const missing =
      sessionsResult.error.code === "42P01" ||
      sessionsResult.error.code === "PGRST205";
    return shell(
      <TeachingSessions
        slug={slug}
        canManage={canManage}
        assignments={[]}
        initialSessions={[]}
        unavailable={missing}
      />
    );
  }

  let assignments: AssignmentOption[] = [];
  if (canManage) {
    const assignmentsResult = await access.supabase
      .from("teaching_assignments")
      .select("id,teacher_id,student_group_id")
      .eq("school_id", schoolId)
      .eq("is_active", true)
      .is("closed_at", null)
      .limit(200);
    const rows = (assignmentsResult.data ?? []) as {
      id: string;
      teacher_id: string;
      student_group_id: string | null;
    }[];
    const teacherIds = [...new Set(rows.map((row) => row.teacher_id))];
    const groupIds = [
      ...new Set(rows.map((row) => row.student_group_id).filter(Boolean)),
    ] as string[];
    const [teachersResult, groupsResult] = await Promise.all([
      teacherIds.length
        ? access.supabase
            .from("teachers")
            .select("id,nom,prenom")
            .eq("school_id", schoolId)
            .in("id", teacherIds)
        : Promise.resolve({ data: [], error: null }),
      groupIds.length
        ? access.supabase
            .from("student_groups")
            .select("id,code,name")
            .eq("school_id", schoolId)
            .in("id", groupIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    const teacherName = new Map(
      ((teachersResult.data ?? []) as { id: string; nom: string; prenom: string | null }[]).map(
        (teacher) => [
          teacher.id,
          [teacher.prenom, teacher.nom].filter(Boolean).join(" "),
        ]
      )
    );
    const groupName = new Map(
      ((groupsResult.data ?? []) as { id: string; code: string; name: string }[]).map(
        (group) => [group.id, `${group.code} ${group.name}`]
      )
    );
    assignments = rows.map((row) => ({
      id: row.id,
      label: [
        teacherName.get(row.teacher_id) ?? "Enseignant",
        row.student_group_id ? groupName.get(row.student_group_id) : null,
      ]
        .filter(Boolean)
        .join(" · "),
    }));
  }

  return shell(
    <TeachingSessions
      slug={slug}
      canManage={canManage}
      assignments={assignments}
      initialSessions={(sessionsResult.data ?? []) as SessionRow[]}
      unavailable={false}
    />
  );
}
