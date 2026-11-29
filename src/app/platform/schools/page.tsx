import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerSupabase, SESSION_COOKIE } from "@/lib/auth";
import SchoolCreateForm from "@/components/schools/SchoolCreateForm";

export const metadata = { title: "Console Super Admin — UNIVIA" };

export default async function PlatformSchoolsPage() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) redirect("/login");
  const supabase = createServerSupabase(token);
  const { data: auth } = await supabase.auth.getUser(token);
  if (!auth.user) redirect("/login");
  const { data: role } = await supabase.from("app_user_roles").select("role,is_active").eq("user_id", auth.user.id).maybeSingle();
  if (role?.role !== "dev" || role.is_active !== true) redirect("/dashboard");
  const { data: schools, error } = await supabase.from("schools").select("id,name,slug,status,is_demo,created_at").order("name");
  if (error) throw new Error("Impossible de charger les établissements.");

  return (
    <main style={{ maxWidth: 1120, margin: "0 auto", padding: "40px 24px 56px", color: "#172b45" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 24, flexWrap: "wrap", marginBottom: 24 }}>
        <div>
          <p style={{ color: "#526780", fontSize: 12, fontWeight: 700, letterSpacing: ".12em" }}>UNIVIA · PLATEFORME</p>
          <h1 style={{ fontSize: 32, margin: "8px 0" }}>Tableau de bord Super Admin</h1>
          <p style={{ color: "#66788d", margin: 0 }}>Administration centrale des établissements et de leurs accès.</p>
        </div>
        <span style={{ padding: "7px 10px", border: "1px solid #dce4ed", borderRadius: 7, color: "#34516f", fontSize: 12, fontWeight: 700 }}>SUPER ADMIN · DEV</span>
      </header>

      <nav aria-label="Administration de la plateforme" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 14, marginBottom: 26 }}>
        <Link href="/platform/schools" aria-current="page" style={{ display: "block", padding: 18, border: "1px solid #b9cadd", borderRadius: 12, background: "#f4f7fb", color: "#173f70", textDecoration: "none" }}>
          <strong style={{ display: "block", fontSize: 16 }}>Établissements</strong>
          <span style={{ display: "block", marginTop: 6, color: "#66788d", fontSize: 13 }}>Créer, consulter et ouvrir les écoles enregistrées.</span>
        </Link>
        <Link href="/platform/accounts" style={{ display: "block", padding: 18, border: "1px solid #dce4ed", borderRadius: 12, background: "#fff", color: "#173f70", textDecoration: "none" }}>
          <strong style={{ display: "block", fontSize: 16 }}>Comptes des établissements</strong>
          <span style={{ display: "block", marginTop: 6, color: "#66788d", fontSize: 13 }}>Modifier le nom d’un compte et définir un nouveau mot de passe.</span>
        </Link>
      </nav>

      <SchoolCreateForm />
      <section aria-label="Indicateurs des établissements" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 16, margin: "28px 0" }}>
        <article style={{ padding: 20, border: "1px solid #dce4ed", borderRadius: 14, background: "#fff" }}><p style={{ color: "#687b90", margin: 0 }}>Établissements</p><strong style={{ fontSize: 30 }}>{schools?.length ?? 0}</strong></article>
        <article style={{ padding: 20, border: "1px solid #dce4ed", borderRadius: 14, background: "#fff" }}><p style={{ color: "#687b90", margin: 0 }}>Actifs</p><strong style={{ fontSize: 30 }}>{schools?.filter((s) => s.status === "active").length ?? 0}</strong></article>
        <article style={{ padding: 20, border: "1px solid #dce4ed", borderRadius: 14, background: "#fff" }}><p style={{ color: "#687b90", margin: 0 }}>Démonstration</p><strong style={{ fontSize: 30 }}>{schools?.filter((s) => s.is_demo).length ?? 0}</strong></article>
      </section>

      <section style={{ border: "1px solid #dce4ed", borderRadius: 14, overflow: "hidden", background: "#fff" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #e5ebf1", fontWeight: 700 }}>Tous les établissements</div>
        {schools?.map((school) => <article key={school.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "18px 20px", borderBottom: "1px solid #edf1f5", flexWrap: "wrap" }}>
          <div><strong>{school.name}</strong><p style={{ margin: "5px 0 0", color: "#718197", fontSize: 13 }}>/{school.slug} · {school.is_demo ? "Démonstration" : "Client"}</p></div>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}><span style={{ fontSize: 12, color: school.status === "active" ? "#24634b" : "#8a4d35" }}>{school.status === "active" ? "Actif" : "Suspendu"}</span><a href={\`/\${school.slug}\`} style={{ padding: "9px 13px", borderRadius: 8, background: "#173f70", color: "white", textDecoration: "none", fontSize: 13, fontWeight: 650 }}>Ouvrir l’école</a></div>
        </article>)}
      </section>
    </main>
  );
}
