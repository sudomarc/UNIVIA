import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import FeeManager from "@/components/schools/FeeManager";
import StudentManager from "@/components/schools/StudentManager";
import AttendanceWorkspace from "@/components/schools/AttendanceWorkspace";
import AcademicStructureManager from "@/components/schools/AcademicStructureManager";
import { schoolInstant } from "@/lib/time";

export const metadata = { title: "Vie scolaire — UNIVIA" };

export default async function SchoolLifePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const jar = await cookies();
  const result = await resolveSchoolAccess(jar.get(SESSION_COOKIE)?.value, slug, jar.get(REFRESH_COOKIE)?.value);
  if (!result.ok) {
    if (result.status === 401) redirect("/login");
    if (result.status === 404) notFound();
    redirect(`/${slug}/dashboard`);
  }

  const { access } = result;
  if (access.role === "accountant") redirect(`/${slug}/dashboard`);
  if (access.role === "teacher" && !access.teacherId) {
    return <main style={{ maxWidth: 1100, margin: "0 auto", padding: 36, color: "#172b45" }}><h1>Mon espace pédagogique</h1><p>Ce compte n’est pas encore associé à une fiche enseignant.</p></main>;
  }

  let coursesQuery = access.supabase.from("courses")
    .select("id,nom,classe_id,jour_semaine,heure_debut,heure_fin,teacher_id")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("jour_semaine")
    .order("heure_debut");
  if (access.role === "teacher") coursesQuery = coursesQuery.eq("teacher_id", access.teacherId);

  const [classes, students, courses] = await Promise.all([
    access.supabase.from("classes").select("id,nom,niveau")
      .eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).is("archived_at", null).order("nom"),
    access.supabase.from("students").select("id,nom,prenom,code_qr,classe_id")
      .eq("school_id", access.school.id).eq("is_demo", access.school.is_demo).is("archived_at", null).order("nom").limit(100),
    coursesQuery,
  ]);
  if (classes.error || students.error || courses.error) throw new Error("Impossible de charger les données de vie scolaire.");

  const classNames = new Map((classes.data ?? []).map((item) => [item.id, item.nom]));
  const metric = (label: string, value: number) => <article key={label} style={{ padding: 20, border: "1px solid #dce4ed", background: "#fff", borderRadius: 14 }}><p style={{ margin: 0, color: "#687b90", fontSize: 13 }}>{label}</p><strong style={{ display: "block", marginTop: 8, fontSize: 28 }}>{value}</strong></article>;

  return (
    <main style={{ maxWidth: 1180, margin: "0 auto", padding: "36px 24px", color: "#172b45" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 20, flexWrap: "wrap" }}>
        <div><p style={{ color: "#526780", fontSize: 12, fontWeight: 700, letterSpacing: ".12em" }}>UNIVIA · VIE SCOLAIRE</p><h1 style={{ fontSize: 32, margin: "8px 0" }}>{access.role === "teacher" ? "Mon espace pédagogique" : "Vie scolaire"}</h1><p style={{ color: "#66788d" }}>{access.school.name}</p></div>
        <a href={`/${slug}/dashboard`} style={{ padding: "10px 14px", border: "1px solid #dce4ed", borderRadius: 8, textDecoration: "none", color: "#173f70" }}>Retour au dashboard</a>
      </header>
      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 14, marginTop: 28 }}>
        {metric("Classes visibles", classes.data?.length ?? 0)}
        {metric("Élèves visibles", students.data?.length ?? 0)}
        {metric("Cours visibles", courses.data?.length ?? 0)}
      </section>
      <section style={{ marginTop: 28, padding: 22, border: "1px solid #dce4ed", background: "#fff", borderRadius: 14 }}>
        <h2 style={{ marginTop: 0, fontSize: 19 }}>Emploi du temps</h2>
        {courses.data?.length ? <div style={{ display: "grid", gap: 10 }}>{courses.data.map((course) => <article key={course.id} style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "12px 0", borderBottom: "1px solid #edf1f5" }}><div><strong>{course.nom}</strong><p style={{ margin: "4px 0 0", color: "#718197", fontSize: 13 }}>{classNames.get(course.classe_id) ?? "Classe"} · {course.jour_semaine}</p></div><span style={{ whiteSpace: "nowrap", color: "#526780", fontSize: 13 }}>{course.heure_debut}–{course.heure_fin}</span></article>)}</div> : <p style={{ color: "#718197" }}>Aucun cours disponible.</p>}
      </section>
      {access.role !== "teacher" ? <AcademicStructureManager slug={slug} role={access.role as "dev" | "director" | "admin" | "registrar"} /> : null}
      {access.role !== "teacher" ? <FeeManager slug={slug} classes={(classes.data ?? []).map((item) => ({ id: item.id, nom: item.nom }))} /> : null}
      <AttendanceWorkspace
        slug={slug}
        today={schoolInstant().jour}
        students={(students.data ?? []).map((student) => ({
          id: student.id,
          nom: student.nom,
          prenom: student.prenom,
          classe_id: student.classe_id,
          code_qr: student.code_qr,
        }))}
        courses={(courses.data ?? []).map((course) => ({
          id: course.id,
          nom: course.nom,
          classe_id: course.classe_id,
          jour_semaine: course.jour_semaine,
          heure_debut: course.heure_debut,
          heure_fin: course.heure_fin,
        }))}
      />
      {access.role !== "teacher" ? <StudentManager slug={slug} classes={(classes.data ?? []).map((item) => ({ id: item.id, nom: item.nom }))} /> : <section style={{ marginTop: 28, padding: 22, border: "1px solid #dce4ed", background: "#fff", borderRadius: 14 }}>
        <h2 style={{ marginTop: 0, fontSize: 19 }}>Mes élèves</h2>
        <p style={{ color: "#718197", fontSize: 13 }}>Élèves des classes associées à vos cours, selon vos affectations.</p>
        <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr>{["Élève","Classe","Matricule"].map((label) => <th key={label} style={{ textAlign: "left", padding: 10, borderBottom: "1px solid #dce4ed", color: "#526780" }}>{label}</th>)}</tr></thead>
          <tbody>{students.data?.map((student) => <tr key={student.id}><td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{student.prenom ? `${student.prenom} ${student.nom}` : student.nom}</td><td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{classNames.get(student.classe_id) ?? "—"}</td><td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{student.code_qr}</td></tr>)}</tbody>
        </table></div>
      </section>}
    </main>
  );
}
