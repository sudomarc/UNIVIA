import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import AdmissionsWorkspace from "@/components/schools/AdmissionsWorkspace";
import SchoolShell from "@/components/schools/SchoolShell";
import ActionInbox from "@/components/schools/ActionInbox";
import NowFocus from "@/components/schools/NowFocus";
import { buildNowFocus } from "@/lib/work-queue";
import { schoolInstant } from "@/lib/time";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Admissions — UNIVIA" };

export default async function SchoolAdmissionsPage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (!roleCanAccess(access.role, "admissions_read")) redirect(`/${slug}/dashboard`);

  // Écran « maintenant » Admissions (#590) : dossiers à instruire.
  const { count: toReview } = await access.supabase
    .from("applications")
    .select("id", { count: "exact", head: true })
    .eq("school_id", access.school.id)
    .in("status", ["submitted", "under_review"]);
  const focus = buildNowFocus({
    role: "admissions",
    slug,
    heure: schoolInstant().heure,
    coursesToday: [],
    queueCount: toReview ?? 0,
  });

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
            <p className={styles.eyebrow}>ADMISSIONS ET CANDIDATURES</p>
            <h1 className={styles.title}>Admissions</h1>
            <p className={styles.lead}>Examinez les dossiers, vérifiez les pièces et consignez les décisions d&apos;admission.</p>
          </div>
          <span className={styles.context}>{access.school.name}</span>
        </header>
        {access.school.is_demo ? (
          <div className={styles.demoNotice}>Environnement de démonstration : les candidatures affichées sont des données de test.</div>
        ) : null}
        {/* Boîte d'actions (#532/#533) : demandes candidats routées
            vers les Admissions, avant la liste des dossiers. */}
        <NowFocus focus={focus} />
        <ActionInbox slug={slug} actorRole={access.role} />
        <AdmissionsWorkspace slug={slug} role={access.role} isDemo={access.school.is_demo} />
      </div>
    </SchoolShell>
  );
}
