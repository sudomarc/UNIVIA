import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { sumPagedAmounts } from "@/lib/paged-financial-totals";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Tableau de bord — UNIVIA" };

const ROLE_LABEL: Record<string, string> = {
  dev: "Super administrateur",
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
};

type CourseRow = {
  id: string;
  nom: string;
  classe_id: string;
  jour_semaine: string | number;
  heure_debut: string;
  heure_fin: string;
};

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

function Metric({ label, value, hint }: { label: string; value: string | number; hint: string }) {
  return (
    <article className={styles.metric}>
      <div className={styles.metricLabel}>{label}</div>
      <div className={styles.metricValue}>{value}</div>
      <div className={styles.metricHint}>{hint}</div>
    </article>
  );
}

export default async function SchoolDashboardPage({ params }: { params: Promise<{ slug: string }> }) {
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
    redirect("/dashboard");
  }

  const { access } = result;
  const { school, role, supabase, teacherId } = access;
  const canFinance = roleCanAccess(role, "finance_read");
  const canAcademic = roleCanAccess(role, "academic_write");

  let studentsCount = 0;
  let classesCount = 0;
  let teachersCount = 0;
  let coursesCount = 0;

  if (canAcademic) {
    const [students, classes, teachers, courses] = await Promise.all([
      supabase.from("students").select("id", { count: "exact", head: true })
        .eq("school_id", school.id).eq("is_demo", school.is_demo).is("archived_at", null),
      supabase.from("classes").select("id", { count: "exact", head: true })
        .eq("school_id", school.id).eq("is_demo", school.is_demo).is("archived_at", null),
      supabase.from("teachers").select("id", { count: "exact", head: true })
        .eq("school_id", school.id).eq("is_demo", school.is_demo).is("archived_at", null),
      supabase.from("courses").select("id", { count: "exact", head: true })
        .eq("school_id", school.id).eq("is_demo", school.is_demo).is("archived_at", null),
    ]);
    if (students.error || classes.error || teachers.error || courses.error) {
      throw new Error("Impossible de charger les indicateurs scolaires de cet établissement.");
    }
    studentsCount = students.count ?? 0;
    classesCount = classes.count ?? 0;
    teachersCount = teachers.count ?? 0;
    coursesCount = courses.count ?? 0;
  }

  let collected = 0;
  let expensesTotal = 0;
  let scheduledFees = 0;
  if (canFinance) {
    const sumSchoolTable = (table: "payments" | "expenses" | "fees") =>
      sumPagedAmounts(async (afterId, pageSize) => {
        let query = supabase.from(table)
          .select("id,montant_gnf")
          .eq("school_id", school.id)
          .order("id", { ascending: true })
          .limit(pageSize);
        if (afterId) query = query.gt("id", afterId);
        return query;
      });

    try {
      const [payments, expenses, fees] = await Promise.all([
        sumSchoolTable("payments"),
        sumSchoolTable("expenses"),
        sumSchoolTable("fees"),
      ]);
      collected = payments.amount;
      expensesTotal = expenses.amount;
      scheduledFees = fees.amount;
    } catch {
      throw new Error("Impossible de charger les indicateurs financiers de cet établissement.");
    }
  }

  let courseRows: CourseRow[] = [];
  let classNames = new Map<string, string>();
  if (role === "teacher" && teacherId) {
    const [courses, classes] = await Promise.all([
      supabase.from("courses")
        .select("id,nom,classe_id,jour_semaine,heure_debut,heure_fin")
        .eq("school_id", school.id)
        .eq("teacher_id", teacherId)
        .eq("is_demo", school.is_demo)
        .is("archived_at", null)
        .order("jour_semaine")
        .order("heure_debut"),
      supabase.from("classes").select("id,nom")
        .eq("school_id", school.id)
        .eq("is_demo", school.is_demo)
        .is("archived_at", null),
    ]);
    if (courses.error || classes.error) throw new Error("Impossible de charger votre emploi du temps.");
    courseRows = (courses.data ?? []) as CourseRow[];
    classNames = new Map((classes.data ?? []).map((item) => [item.id, item.nom]));
  }

  const title = role === "teacher"
    ? "Mon espace pédagogique"
    : role === "accountant"
      ? "Situation financière"
      : role === "registrar"
        ? "Pilotage de la scolarité"
        : role === "admin"
          ? "Administration opérationnelle"
          : role === "dev"
            ? "Vue de contrôle de l’établissement"
            : "Pilotage de l’établissement";

  const lead = role === "teacher"
    ? "Votre planning et vos classes, limités aux affectations de votre compte."
    : role === "accountant"
      ? "Suivi des encaissements, des dépenses et des frais de cet établissement."
      : role === "registrar"
        ? "Vue de travail des effectifs et de l’organisation pédagogique."
        : role === "admin"
          ? "État des ressources scolaires et des accès de l’équipe."
          : role === "dev"
            ? "Contexte de consultation de l’établissement depuis la console centrale."
            : "Indicateurs académiques, financiers et administratifs de votre établissement.";

  return (
    <SchoolShell schoolName={school.name} slug={slug} role={role} email={access.email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>{ROLE_LABEL[role]} · TABLEAU DE BORD</p>
            <h1 className={styles.title}>{title}</h1>
            <p className={styles.lead}>{lead}</p>
          </div>
          <div className={styles.context}>
            <span>{school.name}</span>
            {school.is_demo ? <span className={styles.pill}>Démonstration</span> : null}
          </div>
        </header>

        {school.is_demo ? (
          <div className={styles.demoNotice}>Environnement de démonstration : les données de cet établissement sont identifiées comme données de test.</div>
        ) : null}

        {role === "teacher" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs pédagogiques">
              <Metric label="Cours affectés" value={teacherId ? courseRows.length : "—"} hint="Cours rattachés à votre fiche enseignant" />
              <Metric label="Classes concernées" value={teacherId ? new Set(courseRows.map((course) => course.classe_id)).size : "—"} hint="Classes de vos cours" />
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div><h2 className={styles.panelTitle}>Mon emploi du temps</h2><p className={styles.panelHint}>Cours qui vous sont personnellement affectés.</p></div>
              </div>
              {!teacherId ? (
                <div className={styles.empty}>Votre compte n’est pas encore associé à une fiche enseignant. La direction doit effectuer cette association.</div>
              ) : courseRows.length === 0 ? (
                <div className={styles.empty}>Aucun cours ne vous est affecté pour le moment.</div>
              ) : (
                <div className={styles.panelList}>
                  {courseRows.map((course) => (
                    <div className={styles.listRow} key={course.id}>
                      <div className={styles.listMain}>
                        <span className={styles.listTitle}>{course.nom}</span>
                        <span className={styles.listMeta}>{classNames.get(course.classe_id) ?? "Classe"} · {course.jour_semaine}</span>
                      </div>
                      <span className={styles.scheduleTime}>{course.heure_debut}–{course.heure_fin}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : null}

        {role === "accountant" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs financiers">
              <Metric label="Encaissements chargés" value={money(collected)} hint="Somme des lignes renvoyées par la base" />
              <Metric label="Dépenses chargées" value={money(expensesTotal)} hint="Somme des lignes renvoyées par la base" />
              <Metric label="Solde des opérations chargées" value={money(collected - expensesTotal)} hint="Encaissements chargés moins dépenses chargées" />
              <Metric label="Frais programmés chargés" value={money(scheduledFees)} hint="Somme des grilles renvoyées, pas un impayé" />
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div><h2 className={styles.panelTitle}>Périmètre comptable</h2><p className={styles.panelHint}>Les données affichées sont limitées à {school.name}.</p></div>
              </div>
              <div className={styles.panelBody}>
                <p className={styles.lead}>Les encaissements, les dépenses, les règlements et les frais sont consultables dans l’espace Comptabilité. Aucun indicateur scolaire individuel n’est exposé dans votre espace.</p>
              </div>
            </section>
          </>
        ) : null}

        {role === "registrar" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs de scolarité">
              <Metric label="Élèves" value={studentsCount} hint="Dossiers actifs de l’établissement" />
              <Metric label="Classes" value={classesCount} hint="Classes non archivées" />
              <Metric label="Enseignants" value={teachersCount} hint="Fiches actives" />
              <Metric label="Cours" value={coursesCount} hint="Cours non archivés" />
            </section>
            <section className={styles.layoutTwo}>
              <article className={styles.panel}>
                <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Organisation pédagogique</h2><p className={styles.panelHint}>Ressources de l’établissement.</p></div></div>
                <div className={styles.panelList}>
                  <div className={styles.listRow}><span className={styles.listTitle}>Dossiers élèves</span><span className={styles.pill}>{studentsCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Classes</span><span className={styles.pill}>{classesCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Enseignants</span><span className={styles.pill}>{teachersCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Cours</span><span className={styles.pill}>{coursesCount}</span></div>
                </div>
              </article>
              <article className={styles.panel}>
                <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Travail de scolarité</h2><p className={styles.panelHint}>Accès aux opérations autorisées.</p></div></div>
                <div className={styles.panelBody}>
                  <p className={styles.lead}>Gérez les dossiers élèves, la structure académique, les cours, les présences et les grilles de frais.</p>
                  <p className={styles.panelHint}>Les opérations de scolarité sont accessibles dans la rubrique Vie scolaire de la navigation.</p>
                </div>
              </article>
            </section>
          </>
        ) : null}

        {role === "director" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs de direction">
              <Metric label="Élèves" value={studentsCount} hint="Effectif actif" />
              <Metric label="Classes" value={classesCount} hint="Classes non archivées" />
              <Metric label="Enseignants" value={teachersCount} hint="Fiches actives" />
              <Metric label="Encaissements chargés" value={money(collected)} hint="Somme des lignes renvoyées par la base" />
              <Metric label="Dépenses chargées" value={money(expensesTotal)} hint="Somme des lignes renvoyées par la base" />
            </section>
            <section className={styles.layoutTwo}>
              <article className={styles.panel}>
                <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>État de l’établissement</h2><p className={styles.panelHint}>Indicateurs consolidés du périmètre scolaire.</p></div></div>
                <div className={styles.panelList}>
                  <div className={styles.listRow}><span className={styles.listTitle}>Cours organisés</span><span className={styles.pill}>{coursesCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Frais programmés chargés</span><span className={styles.pill}>{money(scheduledFees)}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Solde net</span><span className={styles.pill}>{money(collected - expensesTotal)}</span></div>
                </div>
              </article>
              <article className={styles.panel}>
                <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Synthèse financière</h2><p className={styles.panelHint}>Lecture globale des opérations enregistrées.</p></div></div>
                <div className={styles.panelBody}>
                  <div className={styles.listMain}><span className={styles.listMeta}>Solde net calculé</span><strong className={styles.metricValue}>{money(collected - expensesTotal)}</strong></div>
                  <p className={styles.panelHint}>Les frais programmés ne sont pas assimilés à des créances impayées.</p>
                </div>
              </article>
            </section>
          </>
        ) : null}

        {role === "admin" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs d'administration">
              <Metric label="Élèves" value={studentsCount} hint="Dossiers actifs de l’établissement" />
              <Metric label="Enseignants" value={teachersCount} hint="Fiches actives" />
              <Metric label="Classes" value={classesCount} hint="Classes non archivées" />
              <Metric label="Cours" value={coursesCount} hint="Cours non archivés" />
            </section>
            <section className={styles.layoutTwo}>
              <article className={styles.panel}>
                <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Ressources opérationnelles</h2><p className={styles.panelHint}>Principaux volumes scolaires de cet établissement.</p></div></div>
                <div className={styles.panelList}>
                  <div className={styles.listRow}><span className={styles.listTitle}>Dossiers élèves suivis</span><span className={styles.pill}>{studentsCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Enseignants actifs</span><span className={styles.pill}>{teachersCount}</span></div>
                  <div className={styles.listRow}><span className={styles.listTitle}>Cours organisés</span><span className={styles.pill}>{coursesCount}</span></div>
                </div>
              </article>
              <article className={styles.panel}>
                <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Contrôle opérationnel</h2><p className={styles.panelHint}>Ressources à suivre au quotidien.</p></div></div>
                <div className={styles.panelBody}>
                  <p className={styles.lead}>Suivez l’organisation pédagogique, la disponibilité des comptes et les opérations financières autorisées à votre rôle.</p>
                  <p className={styles.panelHint}>Les vues de vie scolaire, d’équipe et de comptabilité sont disponibles dans la navigation. Chaque rubrique conserve ses propres contrôles et autorisations.</p>
                </div>
              </article>
            </section>
          </>
        ) : null}

        {role === "dev" ? (
          <>
            <section className={styles.metrics} aria-label="Indicateurs de l’établissement en consultation">
              <Metric label="Élèves" value={studentsCount} hint="Contexte scolaire consulté" />
              <Metric label="Classes" value={classesCount} hint="Classes non archivées" />
              <Metric label="Enseignants" value={teachersCount} hint="Fiches actives" />
              <Metric label="Contexte" value="Plateforme" hint="Consultation de l’établissement" />
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Contexte d’assistance</h2><p className={styles.panelHint}>Vous consultez un établissement depuis le rôle de plateforme DEV.</p></div></div>
              <div className={styles.panelBody}>
                <p className={styles.lead}>Les données restent isolées par établissement. Les permissions de plateforme ne modifient pas les rôles des utilisateurs scolaires.</p>
                <Link className={styles.inlineLink} href="/platform/schools">Retour à la console Super Admin</Link>
              </div>
            </section>
          </>
        ) : null}
      </div>
    </SchoolShell>
  );
}
