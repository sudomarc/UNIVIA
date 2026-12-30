import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";

export const metadata = { title: "Paramètres — UNIVIA" };

/**
 * Ancienne page Personnel/Comptes : fusionnée dans le hub Paramètres
 * (section Personnes et accès) le 2026-12-30. Redirection permanente
 * du parcours, garde de rôle inchangée via la page Paramètres.
 */
export default async function SchoolTeamPage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (access.role === "director" || access.role === "admin") {
    redirect(`/${slug}/settings?section=acces`);
  }
  if (access.role === "accountant" || access.role === "registrar") {
    redirect(`/${slug}/settings`);
  }
  redirect(`/${slug}/account`);
}
