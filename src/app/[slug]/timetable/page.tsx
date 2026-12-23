import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import SchoolShell from "@/components/schools/SchoolShell";
import TimetableManager from "@/components/schools/TimetableManager";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Emploi du temps — UNIVIA" };

export default async function SchoolTimetablePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const jar = await cookies();
  const result = await resolveSchoolAccess(jar.get(SESSION_COOKIE)?.value, slug, jar.get(REFRESH_COOKIE)?.value);
  if (!result.ok) {
    if (result.status === 401) redirect("/login");
    if (result.status === 403) redirect("/dashboard");
    return notFound();
  }
  const { access } = result;
  if (!roleCanAccess(access.role, "academic_read")) redirect(`/${access.school.slug}/dashboard`);

  const sb = access.supabase;
  const schoolId = access.school.id;
  const demo = access.school.is_demo;

  const [classesRes, teachersRes, coursesRes, roomsRes] = await Promise.all([
    sb.from("classes").select("id,nom,niveau").eq("school_id", schoolId).eq("is_demo", demo).is("archived_at", null).order("nom").limit(500),
    sb.from("teachers").select("id,nom,prenom").eq("school_id", schoolId).eq("is_demo", demo).is("archived_at", null).order("nom").limit(500),
    sb.from("courses").select("id,nom,classe_id,salle,jour_semaine,heure_debut,heure_fin,enseignant,teacher_id").eq("school_id", schoolId).eq("is_demo", demo).is("archived_at", null).order("jour_semaine").order("heure_debut").limit(1000),
    sb.from("rooms").select("id,name,capacity,location").eq("school_id", schoolId).eq("is_demo", demo).is("archived_at", null).order("name").limit(500),
  ]);

  const rooms = roomsRes.error ? [] : (roomsRes.data ?? []);

  return (
    <SchoolShell schoolName={access.school.name} slug={access.school.slug} role={access.role} email={access.email}>
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <p className={styles.eyebrow}>Planning</p>
          <h1 className={styles.title}>Emploi du temps</h1>
          <p className={styles.lead}>Classes, enseignants et salles — avec détection des conflits et notifications en cas de changement.</p>
        </header>
        <TimetableManager
          slug={access.school.slug}
          canManage={roleCanAccess(access.role, "academic_write")}
          classes={(classesRes.data ?? []).map((c) => ({ id: c.id, label: [c.nom, c.niveau].filter(Boolean).join(" — ") || c.nom }))}
          teachers={(teachersRes.data ?? []).map((t) => ({ id: t.id, label: [t.prenom, t.nom].filter(Boolean).join(" ") || t.nom }))}
          rooms={rooms.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity ?? null, location: r.location ?? null }))}
          initialCourses={(coursesRes.data ?? []).map((c) => ({
            id: c.id, nom: c.nom, classe_id: c.classe_id, salle: c.salle ?? null,
            jour_semaine: Number(c.jour_semaine), heure_debut: String(c.heure_debut).slice(0, 5),
            heure_fin: String(c.heure_fin).slice(0, 5), enseignant: c.enseignant ?? null, teacher_id: c.teacher_id ?? null,
          }))}
        />
      </div>
    </SchoolShell>
  );
}
