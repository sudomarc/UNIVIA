import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import TeamManager from "@/components/schools/TeamManager";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Équipe et accès — UNIVIA" };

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
  if (!["dev", "director", "admin"].includes(access.role)) {
    redirect(`/${slug}/dashboard`);
  }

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
            <p className={styles.eyebrow}>ADMINISTRATION DES ACCÈS</p>
            <h1 className={styles.title}>Équipe et accès</h1>
            <p className={styles.lead}>Invitations, rôles, associations de fiches enseignant et statut des comptes de {access.school.name}.</p>
          </div>
          <span className={styles.pill}>Périmètre établissement</span>
        </header>
        <TeamManager slug={slug} actorRole={access.role as "dev" | "director" | "admin"} />
      </div>
    </SchoolShell>
  );
}
