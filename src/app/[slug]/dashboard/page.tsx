import { cookies } from "next/headers";
import ScannerSetupReminder from "@/components/schools/ScannerSetupReminder";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { schoolInstant } from "@/lib/time";
import { buildNowFocus, type NowCourse } from "@/lib/work-queue";
import SchoolShell from "@/components/schools/SchoolShell";
import ActionInbox from "@/components/schools/ActionInbox";
import NowFocus from "@/components/schools/NowFocus";
import home from "@/components/schools/DashboardHome.module.css";
import { CountUp } from "@/components/ui/motion";

export const metadata = { title: "Aujourd'hui — UNIVIA" };

const ROLE_LABEL: Record<string, string> = {
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
  admissions: "Admissions",
  attendance_agent: "Agent de pointage",
};

/**
 * Accueil = file de travail uniquement (#588) + écran « maintenant »
 * (#590). Aucun KPI ici : ils vivent dans Rapports (RoleKpiSection),
 * sans perte de consultation. Une décision complète se prend depuis
 * cette page, sans changer d'écran.
 */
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
  if (role === "admissions") redirect(`/${slug}/admissions`);

  const today = schoolInstant();

  // Cours du jour pour « maintenant » (enseignant : les siens).
  let coursesToday: NowCourse[] = [];
  if (role !== "accountant") {
    let query = supabase
      .from("courses")
      .select("nom,classe_id,salle,heure_debut,heure_fin")
      .eq("school_id", school.id)
      .eq("is_demo", school.is_demo)
      .eq("jour_semaine", today.jourSemaine)
      .is("archived_at", null)
      .order("heure_debut")
      .limit(50);
    if (role === "teacher" && teacherId) query = query.eq("teacher_id", teacherId);
    const { data: courses } = await query;
    const classIds = [...new Set((courses ?? []).map((course) => course.classe_id))];
    const { data: classes } = classIds.length
      ? await supabase.from("classes").select("id,nom").eq("school_id", school.id).in("id", classIds)
      : { data: [] as { id: string; nom: string }[] };
    const classById = new Map((classes ?? []).map((classe) => [classe.id, classe.nom]));
    coursesToday = (courses ?? []).map((course) => ({
      nom: course.nom,
      classe: classById.get(course.classe_id) ?? null,
      salle: course.salle,
      heure_debut: String(course.heure_debut).slice(0, 5),
      heure_fin: String(course.heure_fin).slice(0, 5),
    }));
    if (role === "teacher" && !teacherId) coursesToday = [];
  }

  // Taille de la file du rôle traitant ; null si non déployée.
  let queueCount: number | null = null;
  {
    let query = supabase
      .from("action_requests")
      .select("id", { count: "exact", head: true })
      .eq("school_id", school.id)
      .in("status", ["pending", "in_review"]);
    if (role !== "admin") query = query.eq("handler_role", role);
    const { count, error } = await query;
    queueCount = error ? null : count ?? 0;
  }

  let paymentsPending: number | null = null;
  if (role === "accountant") {
    const { count, error } = await supabase
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("school_id", school.id)
      .eq("validation_status", "pending");
    paymentsPending = error ? null : count ?? 0;
  }

  const focus = buildNowFocus({
    role,
    slug,
    heure: today.heure,
    coursesToday,
    queueCount,
    paymentsPending,
  });

  const dateLabel = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Africa/Conakry",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  return (
    <SchoolShell schoolName={school.name} slug={slug} role={role} email={access.email}>
      <div className={home.home}>
        <header className={home.rise}>
          <p className={home.dateLine}>{dateLabel} · {ROLE_LABEL[role]}</p>
          <h1 className={home.title}>Aujourd&apos;hui</h1>
          <p className={home.lead}>Ce qui attend votre action, rien d&apos;autre. Les indicateurs sont dans Rapports.</p>
          <div className={home.contextRow}>
            <span className={home.chip}><span className={home.chipDot} />{school.name}</span>
            {queueCount !== null ? (
              <span className={home.chip}><CountUp value={queueCount} /> <span className={home.chipMuted}>à traiter</span></span>
            ) : null}
            {role !== "accountant" ? (
              <span className={home.chip}><CountUp value={coursesToday.length} /> <span className={home.chipMuted}>cours aujourd&apos;hui</span></span>
            ) : null}
            {paymentsPending !== null ? (
              <span className={home.chip}><CountUp value={paymentsPending} /> <span className={home.chipMuted}>paiements en attente</span></span>
            ) : null}
            {school.is_demo ? <span className={home.chip}>Démonstration</span> : null}
          </div>
        </header>

        {school.is_demo ? (
          <div className={home.demoNotice}>Environnement de démonstration : les données de cet établissement sont identifiées comme données de test.</div>
        ) : null}

        <ScannerSetupReminder schoolId={access.school.id} />
        <NowFocus focus={focus} hero />
        <ActionInbox slug={slug} actorRole={role} />
      </div>
    </SchoolShell>
  );
}
