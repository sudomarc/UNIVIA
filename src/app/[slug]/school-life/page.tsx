import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import FeeManager from "@/components/schools/FeeManager";
import StudentManager from "@/components/schools/StudentManager";
import AttendanceWorkspace from "@/components/schools/AttendanceWorkspace";
import AcademicStructureManager from "@/components/schools/AcademicStructureManager";
import SchoolShell from "@/components/schools/SchoolShell";
import workspace from "@/components/schools/SchoolWorkspace.module.css";
import { schoolInstant } from "@/lib/time";

export const metadata = { title: "Vie scolaire — UNIVIA" };

export default async function SchoolLifePage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (access.role === "admissions") redirect(`/${slug}/admissions`);
  if (access.role === "accountant") redirect(`/${slug}/dashboard`);

  // For school leadership and the registrar, Scolarité is its own screen:
  // it manages fee schedules only. Students, classes and attendance live on
  // their own routes instead of being stacked into one long page.
  if (access.role !== "teacher") {
    const classesResult = await access.supabase.from("classes")
      .select("id,nom")
      .eq("school_id", access.school.id)
      .eq("is_demo", access.school.is_demo)
      .is("archived_at", null)
      .order("nom");
    if (classesResult.error) throw new Error("Impossible de charger les classes de cet établissement.");

    return (
      <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
        <div className={workspace.page}>
          <header className={workspace.pageHeader}>
            <div className={workspace.pageIntro}>
              <p className={workspace.eyebrow}>GESTION ADMINISTRATIVE</p>
              <h1 className={workspace.title}>Scolarité</h1>
              <p className={workspace.lead}>Grilles de frais scolaires de {access.school.name}.</p>
            </div>
            <span className={workspace.context}>{access.school.name}</span>
          </header>
          {access.school.is_demo ? (
            <div className={workspace.demoNotice}>Environnement de démonstration : les frais affichés appartiennent à cet établissement de test.</div>
          ) : null}
          <FeeManager
            slug={slug}
            classes={(classesResult.data ?? []).map((item) => ({ id: item.id, nom: item.nom }))}
          />
        </div>
      </SchoolShell>
    );
  }

  if (access.role === "teacher" && !access.teacherId) {
    return (
      <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
        <div className={workspace.page}>
          <header className={workspace.pageHeader}>
            <div className={workspace.pageIntro}>
              <p className={workspace.eyebrow}>UNIVIA · ESPACE ENSEIGNANT</p>
              <h1 className={workspace.title}>Mon espace pédagogique</h1>
              <p className={workspace.lead}>{access.school.name}</p>
            </div>
          </header>
          <div className={workspace.notice}>
            Votre compte n’est pas encore associé à une fiche enseignant. Contactez la direction pour associer votre compte à votre profil pédagogique. Aucun cours ni dossier d’élève n’est affiché tant que cette association n’est pas faite.
          </div>
        </div>
      </SchoolShell>
    );
  }

  let coursesQuery = access.supabase.from("courses")
    .select("id,nom,classe_id,jour_semaine,heure_debut,heure_fin,teacher_id")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("jour_semaine")
    .order("heure_debut");
  if (access.role === "teacher") coursesQuery = coursesQuery.eq("teacher_id", access.teacherId!);

  const [classes, students, courses] = await Promise.all([
    access.supabase.from("classes").select("id,nom,niveau")
      .eq("school_id", access.school.id).eq("is_demo", access.school.is_demo)
      .is("archived_at", null).order("nom"),
    access.supabase.from("students").select("id,nom,prenom,code_qr,classe_id")
      .eq("school_id", access.school.id).eq("is_demo", access.school.is_demo)
      .is("archived_at", null).order("nom").limit(100),
    coursesQuery,
  ]);
  if (classes.error || students.error || courses.error) {
    throw new Error("Impossible de charger les données de vie scolaire.");
  }

  const classNames = new Map((classes.data ?? []).map((item) => [item.id, item.nom]));
  const teacherMode = access.role === "teacher";
  const pageTitle = teacherMode ? "Mon espace pédagogique" : "Vie scolaire";
  const pageLead = teacherMode
    ? "Vos cours, vos classes et les présences associées à vos affectations."
    : "Organisation académique, dossiers élèves, emplois du temps et suivi des présences.";
  const metric = (label: string, value: number, hint: string) => (
    <article className={workspace.metric} key={label}>
      <div className={workspace.metricLabel}>{label}</div>
      <div className={workspace.metricValue}>{value}</div>
      <div className={workspace.metricHint}>{hint}</div>
    </article>
  );

  return (
    <SchoolShell
      schoolName={access.school.name}
      slug={slug}
      role={access.role}
      email={access.email}
    >
      <div className={workspace.page}>
        <header className={workspace.pageHeader}>
          <div className={workspace.pageIntro}>
            <p className={workspace.eyebrow}>{teacherMode ? "ESPACE PERSONNEL" : "ADMINISTRATION ACADÉMIQUE"}</p>
            <h1 className={workspace.title}>{pageTitle}</h1>
            <p className={workspace.lead}>{pageLead}</p>
          </div>
          <span className={workspace.context}>{access.school.name}</span>
        </header>

        {access.school.is_demo ? (
          <div className={workspace.demoNotice}>Environnement de démonstration : les dossiers et opérations affichés sont des données de test.</div>
        ) : null}

        <section className={workspace.metrics} aria-label="Indicateurs de vie scolaire">
          {metric(teacherMode ? "Mes classes" : "Classes", teacherMode ? new Set(courses.data?.map((course) => course.classe_id) ?? []).size : classes.data?.length ?? 0, teacherMode ? "Classes de vos cours" : "Classes actives")}
          {metric(teacherMode ? "Mes élèves visibles" : "Élèves", students.data?.length ?? 0, teacherMode ? "Élèves de vos classes affectées" : "Dossiers actifs")}
          {metric(teacherMode ? "Mes cours" : "Cours", courses.data?.length ?? 0, teacherMode ? "Cours qui vous sont attribués" : "Cours non archivés")}
        </section>

        <section className={workspace.panel}>
          <div className={workspace.panelHeader}>
            <div><h2 className={workspace.panelTitle}>{teacherMode ? "Mon emploi du temps" : "Emploi du temps de l’établissement"}</h2><p className={workspace.panelHint}>{teacherMode ? "Uniquement les cours associés à votre fiche enseignant." : "Cours planifiés pour les classes de cet établissement."}</p></div>
          </div>
          {!courses.data?.length ? (
            <div className={workspace.empty}>Aucun cours disponible pour ce périmètre.</div>
          ) : (
            <div className={workspace.panelList}>
              {courses.data.map((course) => (
                <div className={workspace.listRow} key={course.id}>
                  <div className={workspace.listMain}>
                    <span className={workspace.listTitle}>{course.nom}</span>
                    <span className={workspace.listMeta}>{classNames.get(course.classe_id) ?? "Classe"} · {course.jour_semaine}</span>
                  </div>
                  <span className={workspace.scheduleTime}>{course.heure_debut}–{course.heure_fin}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {!teacherMode ? (
          <section id="structure" className={workspace.sectionStack + " " + workspace.anchorSection}>
            <div>
              <p className={workspace.eyebrow}>STRUCTURE ACADÉMIQUE</p>
              <h2 className={workspace.panelTitle}>Organisation des études</h2>
              <p className={workspace.lead}>Classes, fiches enseignants, cours et niveaux de l’établissement.</p>
            </div>
            <AcademicStructureManager
              slug={slug}
              role={access.role as "dev" | "director" | "admin" | "registrar"}
            />
          </section>
        ) : null}

        {!teacherMode ? (
          <section id="fees" className={workspace.sectionStack + " " + workspace.anchorSection}>
            <div>
              <p className={workspace.eyebrow}>FRAIS SCOLAIRES</p>
              <h2 className={workspace.panelTitle}>Grilles de frais</h2>
              <p className={workspace.lead}>Montants programmés par classe et année scolaire. Les règlements restent gérés dans l’espace Comptabilité.</p>
            </div>
            <FeeManager slug={slug} classes={(classes.data ?? []).map((item) => ({ id: item.id, nom: item.nom }))} />
          </section>
        ) : null}

        <section id="attendance" className={workspace.sectionStack + " " + workspace.anchorSection}>
          <div>
            <p className={workspace.eyebrow}>SUIVI QUOTIDIEN</p>
            <h2 className={workspace.panelTitle}>{teacherMode ? "Présences de mes cours" : "Suivi des présences"}</h2>
            <p className={workspace.lead}>{teacherMode ? "Saisie limitée aux élèves et cours qui vous sont attribués." : "Consultation et saisie des présences dans le périmètre de l’établissement."}</p>
          </div>
          <AttendanceWorkspace
            slug={slug}
            today={schoolInstant().jour}
            students={(students.data ?? []).map((student) => ({
              id: student.id,
              nom: student.nom,
              prenom: student.prenom,
              classe_id: student.classe_id,
              code_qr: student.code_qr,
            }))}
            courses={(courses.data ?? []).map((course) => ({
              id: course.id,
              nom: course.nom,
              classe_id: course.classe_id,
              jour_semaine: course.jour_semaine,
              heure_debut: course.heure_debut,
              heure_fin: course.heure_fin,
            }))}
          />
        </section>

        {!teacherMode ? (
          <section id="students" className={workspace.sectionStack + " " + workspace.anchorSection}>
            <div>
              <p className={workspace.eyebrow}>DOSSIERS SCOLAIRES</p>
              <h2 className={workspace.panelTitle}>Élèves</h2>
              <p className={workspace.lead}>Gestion des dossiers et rattachement aux classes.</p>
            </div>
            <StudentManager slug={slug} classes={(classes.data ?? []).map((item) => ({ id: item.id, nom: item.nom }))} />
          </section>
        ) : (
          <section className={workspace.panel}>
            <div className={workspace.panelHeader}>
              <div><h2 className={workspace.panelTitle}>Mes élèves</h2><p className={workspace.panelHint}>Liste limitée aux classes associées à vos cours.</p></div>
            </div>
            {!students.data?.length ? (
              <div className={workspace.empty}>Aucun élève visible dans vos classes affectées.</div>
            ) : (
              <div className={workspace.tableWrap}>
                <table className={workspace.table}>
                  <thead><tr><th>Élève</th><th>Classe</th><th>Identifiant scolaire</th></tr></thead>
                  <tbody>
                    {students.data.map((student) => (
                      <tr key={student.id}>
                        <td>{student.prenom ? `${student.prenom} ${student.nom}` : student.nom}</td>
                        <td>{classNames.get(student.classe_id) ?? "—"}</td>
                        <td>{student.code_qr || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </SchoolShell>
  );
}
