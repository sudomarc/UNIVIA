import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import ReportsWorkspace from "@/components/schools/ReportsWorkspace";
import RoleKpiSection from "@/components/schools/RoleKpiSection";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { schoolInstant } from "@/lib/time";

export const metadata = { title: "Rapports — UNIVIA" };

export default async function SchoolReportsPage({ params }: { params: Promise<{ slug: string }> }) {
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
  // KPI ici (#588), capacités revérifiées par
  // RoleKpiSection/ReportsWorkspace/API. Agent : scan uniquement.
  if (access.role === "attendance_agent") redirect(`/${slug}/dashboard`);

  const canAcademic = roleCanAccess(access.role, "academic_write");
  const canFinance = roleCanAccess(access.role, "finance_read");

  return (
    <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>ANALYSES ET EXPLOITATION DES DONNÉES</p>
            <h1 className={styles.title}>Rapports</h1>
            <p className={styles.lead}>Consultez les indicateurs autorisés et exportez les données réellement disponibles pour votre établissement.</p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        {access.school.is_demo ? (
          <div className={styles.demoNotice}>Environnement de démonstration : les indicateurs affichés appartiennent à cet établissement de test.</div>
        ) : null}
        <RoleKpiSection slug={slug} access={access} />
        <ReportsWorkspace slug={slug} canAcademic={canAcademic} canFinance={canFinance} initialDate={schoolInstant().jour} />
      </div>
    </SchoolShell>
  );
}
