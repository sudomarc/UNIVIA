import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import TeamManager from "@/components/schools/TeamManager";

export const metadata = { title: "Équipe — UNIVIA" };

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
    redirect("/dashboard");
  }
  const { access } = result;
  if (!["dev", "director", "admin"].includes(access.role)) redirect(`/${slug}/dashboard`);

  return (
    <main style={{ maxWidth: 1180, margin: "0 auto", padding: "36px 24px", color: "#172b45" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 20, flexWrap: "wrap", marginBottom: 28 }}>
        <div>
          <p style={{ color: "#526780", fontSize: 12, fontWeight: 700, letterSpacing: ".12em" }}>UNIVIA · ADMINISTRATION</p>
          <h1 style={{ fontSize: 32, margin: "8px 0" }}>Équipe de l’établissement</h1>
          <p style={{ color: "#66788d" }}>{access.school.name} · Gestion des accès et des rôles</p>
        </div>
        <a href={`/${slug}/dashboard`} style={{ padding: "10px 14px", border: "1px solid #dce4ed", borderRadius: 8, textDecoration: "none", color: "#173f70" }}>Retour au dashboard</a>
      </header>
      <TeamManager slug={slug} actorRole={access.role as "dev" | "director" | "admin"} />
    </main>
  );
}
