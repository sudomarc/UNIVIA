import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import AccountingWorkspace from "@/components/schools/AccountingWorkspace";

export const metadata = { title: "Comptabilité — UNIVIA" };

export default async function SchoolAccountingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const jar = await cookies();
  const result = await resolveSchoolAccess(jar.get(SESSION_COOKIE)?.value, slug, jar.get(REFRESH_COOKIE)?.value);
  if (!result.ok) {
    if (result.status === 401) redirect("/login");
    if (result.status === 404) notFound();
    redirect(`/${slug}/dashboard`);
  }

  const { access } = result;
  if (!roleCanAccess(access.role, "finance_read")) redirect(`/${slug}/dashboard`);

  const [payments, expenses, fees] = await Promise.all([
    access.supabase.from("payments").select("id,montant_gnf,recu_le").eq("school_id", access.school.id).order("recu_le", { ascending: false }).limit(100),
    access.supabase.from("expenses").select("id,libelle,categorie,montant_gnf,date_depense").eq("school_id", access.school.id).order("date_depense", { ascending: false }).limit(100),
    access.supabase.from("fees").select("id,montant_gnf,libelle,annee_scolaire").eq("school_id", access.school.id),
  ]);
  if (payments.error || expenses.error || fees.error) throw new Error("Impossible de charger les données comptables.");

  const sum = (rows: { montant_gnf: number | string | null }[] | null) => (rows ?? []).reduce((total, row) => total + Number(row.montant_gnf ?? 0), 0);
  const collected = sum(payments.data);
  const spent = sum(expenses.data);
  const scheduled = sum(fees.data);
  const money = (value: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
  const metric = (label: string, value: number) => <article key={label} style={{ padding: 20, border: "1px solid #dce4ed", background: "#fff", borderRadius: 14 }}><p style={{ margin: 0, color: "#687b90", fontSize: 13 }}>{label}</p><strong style={{ display: "block", marginTop: 8, fontSize: 26 }}>{money(value)}</strong></article>;

  return (
    <main style={{ maxWidth: 1180, margin: "0 auto", padding: "36px 24px", color: "#172b45" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 20, flexWrap: "wrap" }}>
        <div><p style={{ color: "#526780", fontSize: 12, fontWeight: 700, letterSpacing: ".12em" }}>UNIVIA · FINANCES</p><h1 style={{ fontSize: 32, margin: "8px 0" }}>Comptabilité</h1><p style={{ color: "#66788d" }}>{access.school.name}</p></div>
        <a href={`/${slug}/dashboard`} style={{ padding: "10px 14px", border: "1px solid #dce4ed", borderRadius: 8, textDecoration: "none", color: "#173f70" }}>Retour au dashboard</a>
      </header>
      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 14, marginTop: 28 }}>
        {metric("Encaissements cumulés", collected)}
        {metric("Dépenses cumulées", spent)}
        {metric("Solde de trésorerie", collected - spent)}
        {metric("Montant des frais programmés", scheduled)}
      </section>
      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: 18, marginTop: 28 }}>
        <article style={{ padding: 22, border: "1px solid #dce4ed", background: "#fff", borderRadius: 14 }}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>Derniers encaissements</h2>
          {payments.data?.slice(0, 10).map((payment) => <div key={payment.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: "1px solid #edf1f5" }}><span style={{ color: "#687b90", fontSize: 13 }}>{payment.recu_le}</span><strong>{money(Number(payment.montant_gnf ?? 0))}</strong></div>)}
          {!payments.data?.length ? <p style={{ color: "#718197" }}>Aucun encaissement enregistré.</p> : null}
        </article>
        <article style={{ padding: 22, border: "1px solid #dce4ed", background: "#fff", borderRadius: 14 }}>
          <h2 style={{ marginTop: 0, fontSize: 19 }}>Dernières dépenses</h2>
          {expenses.data?.slice(0, 10).map((expense) => <div key={expense.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: "1px solid #edf1f5" }}><span><strong style={{ display: "block", fontSize: 13 }}>{expense.libelle}</strong><small style={{ color: "#718197" }}>{expense.date_depense} · {expense.categorie ?? "Autre"}</small></span><strong>{money(Number(expense.montant_gnf ?? 0))}</strong></div>)}
          {!expenses.data?.length ? <p style={{ color: "#718197" }}>Aucune dépense enregistrée.</p> : null}
        </article>
      </section>
      <AccountingWorkspace slug={slug} />
      <p style={{ marginTop: 18, color: "#77869a", fontSize: 12 }}>Les frais programmés représentent le montant des grilles de frais, pas un solde impayé. Les soldes individuels doivent être calculés par échéance et par élève.</p>
    </main>
  );
}
