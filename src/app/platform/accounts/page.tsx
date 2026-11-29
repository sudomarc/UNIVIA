import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerSupabase, SESSION_COOKIE } from "@/lib/auth";
import PlatformAccountsManager from "@/components/platform/PlatformAccountsManager";

export const metadata = { title: "Comptes des établissements — UNIVIA" };

export default async function PlatformAccountsPage() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) redirect("/login");
  const supabase = createServerSupabase(token);
  const { data: auth } = await supabase.auth.getUser(token);
  if (!auth.user) redirect("/login");
  const { data: role } = await supabase.from("app_user_roles")
    .select("role,is_active")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (role?.role !== "dev" || role.is_active !== true) redirect("/dashboard");

  return (
    <main style={{ maxWidth: 1180, margin: "0 auto", padding: "40px 24px 56px", color: "#172b45" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 20, flexWrap: "wrap", marginBottom: 24 }}>
        <div>
          <p style={{ color: "#526780", fontSize: 12, fontWeight: 700, letterSpacing: ".12em" }}>UNIVIA · SUPER ADMIN</p>
          <h1 style={{ fontSize: 32, margin: "8px 0" }}>Comptes des établissements</h1>
          <p style={{ color: "#66788d", margin: 0 }}>Consulter les comptes rattachés aux écoles et gérer leurs accès de connexion.</p>
        </div>
        <Link href="/platform/schools" style={{ padding: "10px 14px", border: "1px solid #dce4ed", borderRadius: 8, textDecoration: "none", color: "#173f70" }}>Retour au tableau de bord</Link>
      </header>
      <PlatformAccountsManager />
    </main>
  );
}
