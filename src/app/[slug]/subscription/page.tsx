import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import SubscriptionWorkspace from "@/components/schools/SubscriptionWorkspace";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Abonnement — UNIVIA" };

export default async function SchoolSubscriptionPage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (!["director", "admin", "accountant"].includes(access.role)) redirect(`/${slug}/dashboard`);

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
            <p className={styles.eyebrow}>FACTURATION DE L&apos;ÉTABLISSEMENT</p>
            <h1 className={styles.title}>Abonnement</h1>
            <p className={styles.lead}>Consultez le forfait actif, les droits associés, les quotas et les factures récentes.</p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        <SubscriptionWorkspace slug={slug} />
      </div>
    </SchoolShell>
  );
}
