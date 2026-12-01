import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import AcademicStructureManager from "@/components/schools/AcademicStructureManager";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Classes et cours — UNIVIA" };

export default async function SchoolClassesPage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (!roleCanAccess(access.role, "academic_write")) redirect(`/${slug}/dashboard`);

  return (
    <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>STRUCTURE ACADÉMIQUE</p>
            <h1 className={styles.title}>Classes & cours</h1>
            <p className={styles.lead}>Gérez les classes, les enseignants et les emplois du temps de {access.school.name}.</p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        {access.school.is_demo ? (
          <div className={styles.demoNotice}>Environnement de démonstration : les ressources affichées sont des données de test.</div>
        ) : null}
        <AcademicStructureManager
          slug={slug}
          role={access.role as "dev" | "director" | "admin" | "registrar"}
        />
      </div>
    </SchoolShell>
  );
}
