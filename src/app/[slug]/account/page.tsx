import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { DEFAULT_LOCALIZATION } from "@/lib/localization";
import SchoolShell from "@/components/schools/SchoolShell";
import AccountWorkspace from "@/components/schools/AccountWorkspace";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Mon compte — UNIVIA" };

/**
 * Mon compte (2026-12-30) : profil personnel de tous les rôles staff,
 * séparé des Paramètres de l'établissement. Étudiant/parent restent
 * en lecture seule dans leurs portails.
 */
export default async function SchoolAccountPage({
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

  const { data } = await access.supabase
    .from("school_settings")
    .select("locale")
    .eq("school_id", access.school.id)
    .maybeSingle();

  return (
    <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>ESPACE PERSONNEL</p>
            <h1 className={styles.title}>Mon compte</h1>
            <p className={styles.lead}>Votre profil, votre mot de passe et vos notifications.</p>
          </div>
        </header>
        <AccountWorkspace
          slug={slug}
          role={access.role}
          email={access.email}
          schoolName={access.school.name}
          locale={data?.locale ?? DEFAULT_LOCALIZATION.locale}
        />
      </div>
    </SchoolShell>
  );
}
