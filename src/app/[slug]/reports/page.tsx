import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import SchoolModulePlaceholder from "@/components/schools/SchoolModulePlaceholder";

export const metadata = { title: "Rapports — UNIVIA" };

export default async function SchoolReportsPage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (access.role === "teacher") redirect(`/${slug}/dashboard`);

  return (
    <SchoolModulePlaceholder
      schoolName={access.school.name}
      slug={slug}
      role={access.role}
      email={access.email}
      title="Rapports"
      description={`Les futurs rapports scolaires et financiers de ${access.school.name} seront regroupés dans cette rubrique.`}
    />
  );
}
