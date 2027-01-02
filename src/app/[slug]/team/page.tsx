import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import SchoolShell from "@/components/schools/SchoolShell";
import TeamManager from "@/components/schools/TeamManager";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Équipe — UNIVIA" };

/**
 * Équipe (décision Patrick 2027-01-02) : espace de travail de la
 * barre latérale, domicile unique de la gestion des comptes et
 * rôles. Pas de section Équipe dans Paramètres, aucun raccourci.
 * Direction et administration seulement, comme l'entrée du menu.
 */
export default async function SchoolTeamPage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (access.role !== "director" && access.role !== "admin") {
    redirect(access.role === "admissions" ? `/${slug}/admissions` : `/${slug}/dashboard`);
  }

  return (
    <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>ESPACE ADMINISTRATION</p>
            <h1 className={styles.title}>Équipe</h1>
            <p className={styles.lead}>
              Comptes, rôles et invitations de {access.school.name}.
            </p>
          </div>
        </header>
        <TeamManager slug={slug} actorRole={access.role} embedded />
      </div>
    </SchoolShell>
  );
}
