import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import AcademicStructureWorkspace from "@/components/schools/AcademicStructureWorkspace";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Structure LMD — UNIVIA" };

export default async function SchoolAcademicStructurePage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (access.role !== "director" && access.role !== "admin") redirect(`/${slug}/dashboard`);

  return (
    <SchoolShell
      schoolName={access.school.name}
      slug={slug}
      role={access.role}
      email={access.email}
    >
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>ORGANISATION UNIVERSITAIRE</p>
            <h1 className={styles.title}>Structure LMD</h1>
            <p className={styles.lead}>Organisez les facultés, les départements, les formations, les années académiques et les maquettes pédagogiques de votre établissement.</p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        {access.school.is_demo ? (
          <div className={styles.demoNotice}>Environnement de démonstration : les structures académiques affichées appartiennent à cet établissement de test.</div>
        ) : null}
        <AcademicStructureWorkspace slug={slug} />
      </div>
    </SchoolShell>
  );
}
