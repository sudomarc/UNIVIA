import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import StudentManager from "@/components/schools/StudentManager";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Élèves — UNIVIA" };

export default async function SchoolStudentsPage({ params }: { params: Promise<{ slug: string }> }) {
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

  const { data: classes, error } = await access.supabase.from("classes")
    .select("id,nom")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("nom");
  if (error) throw new Error("Impossible de charger les classes de cet établissement.");

  return (
    <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>DOSSIERS SCOLAIRES</p>
            <h1 className={styles.title}>Élèves</h1>
            <p className={styles.lead}>Consultez, créez et gérez les dossiers des élèves de {access.school.name}.</p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        {access.school.is_demo ? (
          <div className={styles.demoNotice}>Environnement de démonstration : les dossiers affichés sont des données de test.</div>
        ) : null}
        <StudentManager
          slug={slug}
          classes={(classes ?? []).map((item) => ({ id: item.id, nom: item.nom }))}
        />
      </div>
    </SchoolShell>
  );
}
