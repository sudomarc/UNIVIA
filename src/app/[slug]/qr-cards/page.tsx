import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { resolveStudentPhotoUrlServer } from "@/lib/student-photo-url";
import QrCardsWorkspace from "@/components/schools/QrCardsWorkspace";
import SchoolShell from "@/components/schools/SchoolShell";

export const metadata = { title: "Cartes QR — UNIVIA" };

type StudentRow = {
  id: string;
  nom: string;
  prenom: string | null;
  code_qr: string;
  matricule: string | null;
  classe_id: string;
  photo_url: string | null;
  resolvedPhotoUrl?: string | null;
};

const PAGE_SIZE = 500;
const MAX_STUDENTS = 10_000;

export default async function SchoolQrCardsPage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (!roleCanAccess(access.role, "academic_write")) redirect(`/${slug}/dashboard`);

  const classesResult = await access.supabase.from("classes")
    .select("id,nom")
    .eq("school_id", access.school.id)
    .eq("is_demo", access.school.is_demo)
    .is("archived_at", null)
    .order("nom");
  if (classesResult.error) throw new Error("Impossible de charger les classes de cet établissement.");

  const students: StudentRow[] = [];
  for (let offset = 0; offset < MAX_STUDENTS; offset += PAGE_SIZE) {
    const { data, error } = await access.supabase.from("students")
      .select("id,nom,prenom,matricule,code_qr,classe_id,photo_url")
      .eq("school_id", access.school.id)
      .eq("is_demo", access.school.is_demo)
      .is("archived_at", null)
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error("Impossible de charger les cartes des élèves.");
    const batch = (data ?? []) as StudentRow[];
    students.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }

  // Résoudre les URLs de photos côté serveur avec signatures pour le bucket privé
  const supabaseAdmin = createSupabaseAdmin();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const studentsWithResolvedPhotos = await Promise.all(
    students.map(async (student) => ({
      ...student,
      resolvedPhotoUrl: await resolveStudentPhotoUrlServer(
        student.photo_url,
        supabaseAdmin,
        access.school.id,
        supabaseUrl
      ),
    }))
  );

  return (
    <SchoolShell schoolName={access.school.name} slug={slug} role={access.role} email={access.email}>
      <QrCardsWorkspace
        slug={slug}
        schoolName={access.school.name}
        students={studentsWithResolvedPhotos}
        classes={(classesResult.data ?? []).map((item) => ({ id: item.id, nom: item.nom }))}
        truncated={studentsWithResolvedPhotos.length === MAX_STUDENTS}
      />
    </SchoolShell>
  );
}
