import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import SchoolModulePlaceholder from "@/components/schools/SchoolModulePlaceholder";

export const metadata = { title: "Paramètres — UNIVIA" };

export default async function SchoolSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (!["dev", "director", "admin"].includes(access.role)) redirect(`/${slug}/dashboard`);

  return (
    <SchoolModulePlaceholder
      schoolName={access.school.name}
      slug={slug}
      role={access.role}
      email={access.email}
      title="Paramètres"
      description={`Les réglages propres à ${access.school.name} seront regroupés dans cette rubrique.`}
    />
  );
}
