import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import TeacherPayrollWorkspace from "@/components/schools/TeacherPayrollWorkspace";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { schoolInstant } from "@/lib/time";

export const metadata = { title: "Salaire enseignant — UNIVIA" };

export default async function TeacherPayrollPage({ params }: { params: Promise<{ slug: string }> }) {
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
  // Paie = finances : Direction/Admin/Comptabilité (finance_read).
  // La scolarité (academic_write sans finance) ne voit pas les salaires.
  const canManagePayroll = roleCanAccess(access.role, "finance_read");
  if (!canManagePayroll) redirect(`/${slug}/dashboard`);

  return (
    <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>SALAIRE ENSEIGNANT</p>
            <h1 className={styles.title}>Calcul de salaire</h1>
            <p className={styles.lead}>
              Calculez automatiquement le salaire des enseignants à partir des heures
              validées et du taux horaire, en fonction des présences et absences
              enregistrées par scan de carte.
            </p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        {access.school.is_demo ? (
          <div className={styles.demoNotice}>
            Environnement de démonstration : les opérations affichées sont des données de test.
          </div>
        ) : null}
        <TeacherPayrollWorkspace slug={slug} today={schoolInstant().jour} canScan={access.role === "director" || access.role === "admin"} />
      </div>
    </SchoolShell>
  );
}
