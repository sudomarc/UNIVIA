import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";

export const metadata = { title: "Espace établissement — UNIVIA" };

const ROLE_LABEL: Record<string, string> = {
  dev: "Super administrateur",
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
};

export default async function SchoolDashboardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const jar = await cookies();
  const result = await resolveSchoolAccess(jar.get(SESSION_COOKIE)?.value, slug, jar.get(REFRESH_COOKIE)?.value);
  if (!result.ok) {
    if (result.status === 401) redirect("/login");
    if (result.status === 404) notFound();
    redirect("/dashboard");
  }

  const { access } = result;
  const { school, role, supabase, teacherId } = access;
  const canFinance = roleCanAccess(role, "finance_read");
  const showAcademicMetrics = role === "dev" || role === "director" || role === "admin" || role === "registrar";
  let studentsCount = 0;
  let classesCount = 0;
  let teachersCount = 0;
  if (showAcademicMetrics) {
    const [students, classes, teachers] = await Promise.all([
      supabase.from("students").select("id", { count: "exact", head: true }).eq("school_id", school.id).is("archived_at", null).eq("is_demo", school.is_demo),
      supabase.from("classes").select("id", { count: "exact", head: true }).eq("school_id", school.id).is("archived_at", null).eq("is_demo", school.is_demo),
      supabase.from("teachers").select("id", { count: "exact", head: true }).eq("school_id", school.id).is("archived_at", null).eq("is_demo", school.is_demo),
    ]);
    if (students.error || classes.error || teachers.error) throw new Error("Impossible de charger les indicateurs scolaires.");
    studentsCount = students.count ?? 0;
    classesCount = classes.count ?? 0;
    teachersCount = teachers.count ?? 0;
  }
  let collected = 0;
  let expensesTotal = 0;
  if (canFinance) {
    const [payments, expenses] = await Promise.all([
      supabase.from("payments").select("montant_gnf").eq("school_id", school.id),
      supabase.from("expenses").select("montant_gnf").eq("school_id", school.id),
    ]);
    if (payments.error || expenses.error) throw new Error("Impossible de charger les indicateurs financiers.");
    collected = (payments.data ?? []).reduce((sum, row) => sum + Number(row.montant_gnf || 0), 0);
    expensesTotal = (expenses.data ?? []).reduce((sum, row) => sum + Number(row.montant_gnf || 0), 0);
  }
  let courseRows: { id: string; nom: string; jour_semaine: string; heure_debut: string; heure_fin: string }[] = [];
  if (role === "teacher" && teacherId) {
    const { data } = await supabase.from("courses").select("id,nom,jour_semaine,heure_debut,heure_fin")
      .eq("school_id", school.id).eq("teacher_id", teacherId).eq("is_demo", school.is_demo).is("archived_at", null);
    courseRows = data ?? [];
  }

  const metric = (label: string, value: string | number) => <article key={label} style={{ padding: 20, background: "#fff", border: "1px solid #dce4ed", borderRadius: 14 }}><p style={{ color: "#687b90", margin: 0, fontSize: 13 }}>{label}</p><strong style={{ display: "block", fontSize: 30, marginTop: 8 }}>{value}</strong></article>;
  const money = (value: number) => new Intl.NumberFormat("fr-FR").format(value) + " GNF";

  return (
    <main style={{ maxWidth: 1180, margin: "0 auto", padding: "36px 24px", color: "#172b45" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 20, flexWrap: "wrap" }}>
        <div><p style={{ color: "#526780", fontSize: 12, fontWeight: 700, letterSpacing: ".12em" }}>UNIVIA · {ROLE_LABEL[role].toUpperCase()}</p><h1 style={{ fontSize: 32, margin: "8px 0" }}>{school.name}</h1><p style={{ color: "#66788d" }}>Espace {ROLE_LABEL[role].toLowerCase()} · /{school.slug}</p></div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {role === "dev" ? <Link href="/platform/schools" style={{ padding: "10px 14px", border: "1px solid #dce4ed", borderRadius: 8, textDecoration: "none", color: "#173f70" }}>Tous les établissements</Link> : null}
          {roleCanAccess(role, "academic_write") || role === "teacher" ? <Link href={`/${slug}/school-life`} style={{ padding: "10px 14px", border: "1px solid #dce4ed", borderRadius: 8, textDecoration: "none", color: "#173f70" }}>{role === "teacher" ? "Mon espace pédagogique" : "Vie scolaire"}</Link> : null}
          {canFinance ? <Link href={`/${slug}/accounting`} style={{ padding: "10px 14px", border: "1px solid #dce4ed", borderRadius: 8, textDecoration: "none", color: "#173f70" }}>Comptabilité</Link> : null}
          {role === "dev" || role === "director" || role === "admin" ? <Link href={`/${slug}/team`} style={{ padding: "10px 14px", border: "1px solid #dce4ed", borderRadius: 8, textDecoration: "none", color: "#173f70" }}>Gérer l&apos;équipe</Link> : null}
          {role === "dev" || role === "admin" ? <Link href="/dashboard" style={{ padding: "10px 14px", border: "1px solid #dce4ed", borderRadius: 8, textDecoration: "none", color: "#173f70" }}>Ancien espace</Link> : null}
        </div>
      </header>
      {school.is_demo ? <p style={{ padding: "10px 14px", background: "#fff7e8", border: "1px solid #f1dfb8", borderRadius: 9, color: "#79541d", fontSize: 13 }}>Environnement de démonstration — données entièrement fictives.</p> : null}
      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 14, marginTop: 28 }}>
        {showAcademicMetrics ? metric("Élèves", studentsCount) : null}
        {showAcademicMetrics ? metric("Classes", classesCount) : null}
        {showAcademicMetrics ? metric("Enseignants", teachersCount) : null}
        {canFinance ? metric("Encaissements cumulés", money(collected)) : null}
        {canFinance ? metric("Dépenses cumulées", money(expensesTotal)) : null}
      </section>
      <section style={{ marginTop: 28, padding: 22, background: "#fff", border: "1px solid #dce4ed", borderRadius: 14 }}>
        <h2 style={{ margin: "0 0 8px", fontSize: 19 }}>{role === "teacher" ? "Mon espace pédagogique" : role === "accountant" ? "Pilotage financier" : role === "registrar" ? "Gestion de la scolarité" : role === "director" ? "Pilotage de l’établissement" : "Vue de contrôle de l’établissement"}</h2>
        <p style={{ color: "#687b90", marginTop: 0, lineHeight: 1.6 }}>{role === "teacher" ? "Votre planning est limité aux cours rattachés à votre profil enseignant." : role === "accountant" ? "Les données financières sont limitées à cet établissement." : role === "registrar" ? "Les indicateurs scolaires sont limités à cet établissement." : "Les indicateurs sont calculés dans le périmètre de cet établissement uniquement."}</p>
        {role === "teacher" ? teacherId ? courseRows.length ? <ul>{courseRows.map((course) => <li key={course.id}>{course.nom} · {course.jour_semaine} · {course.heure_debut}–{course.heure_fin}</li>)}</ul> : <p>Aucun cours affecté pour le moment.</p> : <p>Votre compte n’est pas encore associé à une fiche enseignant. Contactez la direction pour l’association.</p> : <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {roleCanAccess(role, "academic_write") ? <span style={{ padding: "8px 12px", background: "#edf3fa", borderRadius: 8, fontSize: 13 }}>Accès aux opérations pédagogiques</span> : null}
          {canFinance ? <span style={{ padding: "8px 12px", background: "#edf3fa", borderRadius: 8, fontSize: 13 }}>Accès aux données financières</span> : null}
          {role === "dev" ? <span style={{ padding: "8px 12px", background: "#edf3fa", borderRadius: 8, fontSize: 13 }}>Contexte plateforme / assistance</span> : null}
        </div>}
      </section>
    </main>
  );
}
