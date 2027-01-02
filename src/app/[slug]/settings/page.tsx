import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import SchoolShell from "@/components/schools/SchoolShell";
import SettingsHub from "@/components/schools/SettingsHub";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Paramètres — UNIVIA" };

/**
 * Hub Paramètres : réglages de l'établissement seulement
 * (établissement, année, licence, données, sécurité, localisation).
 * Director/admin tout ; accountant licence + données ; registrar
 * année scolaire. Équipe vit en barre latérale, le personnel dans
 * Mon compte : aucun doublon (2027-01-02).
 */
export default async function SchoolSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ section?: string }>;
}) {
  const { slug } = await params;
  const { section } = await searchParams;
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
  // Le hub n'affiche que les sections établissement du rôle ;
  // les rôles sans section n'ont pas d'entrée Paramètres du tout
  // et sont renvoyés vers Mon compte, domicile du personnel.
  if (
    access.role !== "director" &&
    access.role !== "admin" &&
    access.role !== "accountant" &&
    access.role !== "registrar"
  ) {
    redirect(`/${slug}/account`);
  }

  return (
    <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>ESPACE ÉTABLISSEMENT</p>
            <h1 className={styles.title}>Paramètres</h1>
            <p className={styles.lead}>
              {access.school.name} : touchez une ligne pour la modifier.
            </p>
          </div>
        </header>
        <SettingsHub
          slug={slug}
          role={access.role}
          email={access.email}
          initialData={null}
          initialSection={section ?? null}
        />
      </div>
    </SchoolShell>
  );
}
