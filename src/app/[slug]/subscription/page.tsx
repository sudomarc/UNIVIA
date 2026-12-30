import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";

export const metadata = { title: "Paramètres — UNIVIA" };

/**
 * Ancienne page Abonnement : fusionnée dans le hub Paramètres
 * (section Licence et formule, lecture seule) le 2026-12-30.
 */
export default async function SchoolSubscriptionPage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (["director", "admin", "accountant"].includes(access.role)) {
    redirect(`/${slug}/settings?section=licence`);
  }
  if (access.role === "registrar") {
    redirect(`/${slug}/settings`);
  }
  redirect(`/${slug}/account`);
}
