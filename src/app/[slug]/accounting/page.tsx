import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { sumPagedAmounts } from "@/lib/paged-financial-totals";
import { COLLECTED_PAYMENTS_FILTER, collectedAmountOf } from "@/lib/accounting-payment-status";
import AccountingWorkspace from "@/components/schools/AccountingWorkspace";
import SchoolShell from "@/components/schools/SchoolShell";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Comptabilité — UNIVIA" };

type PaymentRow = { id: string; montant_gnf: number | string | null; recu_le: string; status?: string | null };
type ExpenseRow = {
  id: string;
  libelle: string;
  categorie: string | null;
  montant_gnf: number | string | null;
  date_depense: string;
};

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

export default async function SchoolAccountingPage({ params }: { params: Promise<{ slug: string }> }) {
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
  if (!roleCanAccess(access.role, "student_finance_read")) redirect(`/${slug}/dashboard`);

  const [paymentsResult, expensesResult] = await Promise.all([
    access.supabase.from("payments").select("id,montant_gnf,recu_le,status")
      .eq("school_id", access.school.id)
      .or(COLLECTED_PAYMENTS_FILTER)
      .order("recu_le", { ascending: false }).limit(100),
    access.supabase.from("expenses").select("id,libelle,categorie,montant_gnf,date_depense")
      .eq("school_id", access.school.id).order("date_depense", { ascending: false }).limit(100),
  ]);
  if (paymentsResult.error || expensesResult.error) {
    throw new Error("Impossible de charger les données comptables.");
  }

  const payments = (paymentsResult.data ?? []) as PaymentRow[];
  const expenses = (expensesResult.data ?? []) as ExpenseRow[];
  const scheduledFees = await sumPagedAmounts(async (afterId, pageSize) => {
    let query = access.supabase.from("fees")
      .select("id,montant_gnf")
      .eq("school_id", access.school.id)
      .order("id", { ascending: true })
      .limit(pageSize);
    if (afterId) query = query.gt("id", afterId);
    return query;
  }).catch(() => {
    throw new Error("Impossible de charger les frais programmés de cet établissement.");
  });
  const sum = (rows: { montant_gnf: number | string | null }[]) =>
    rows.reduce((total, row) => total + Number(row.montant_gnf ?? 0), 0);
  // A payment is collected only once accounting validated it. A pending
  // declaration or a rejected payment never reached the institution and must
  // not be presented as money in hand (#302).
  const collected = collectedAmountOf(payments);
  const spent = sum(expenses);
  const scheduled = scheduledFees.amount;
  const metric = (label: string, value: number, hint: string) => (
    <article className={styles.metric} key={label}>
      <div className={styles.metricLabel}>{label}</div>
      <div className={styles.metricValue}>{money(value)}</div>
      <div className={styles.metricHint}>{hint}</div>
    </article>
  );

  return (
    <SchoolShell
      schoolName={access.school.name}
      slug={slug}
      role={access.role}
      email={access.email}
    >
      <div className={styles.page}>
        <header className={styles.pageHeader}>
          <div className={styles.pageIntro}>
            <p className={styles.eyebrow}>UNIVIA · FINANCES</p>
            <h1 className={styles.title}>Comptabilité</h1>
            <p className={styles.lead}>Suivi des règlements, des dépenses et des frais programmés de {access.school.name}.</p>
          </div>
          <span className={styles.pill}>Périmètre établissement</span>
        </header>

        {access.school.is_demo ? (
          <div className={styles.demoNotice}>Données de démonstration : les opérations affichées appartiennent à l’environnement de test de cet établissement.</div>
        ) : null}

        <section className={styles.metrics} aria-label="Synthèse financière">
          {metric("100 derniers encaissements", collected, "Somme de la sélection récente")}
          {metric("100 dernières dépenses", spent, "Somme de la sélection récente")}
          {metric("Solde de la sélection", collected - spent, "Encaissements récents moins dépenses récentes")}
          {metric("Frais programmés", scheduled, "Grilles de frais, pas un montant impayé")}
        </section>

        <section className={styles.twoColumns}>
          <article className={styles.panel}>
            <div className={styles.panelHeader}>
              <div><h2 className={styles.panelTitle}>Derniers encaissements</h2><p className={styles.panelHint}>Jusqu’aux 100 règlements les plus récents.</p></div>
            </div>
            {payments.length === 0 ? (
              <div className={styles.empty}>Aucun encaissement enregistré.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead><tr><th>Date du règlement</th><th>Montant</th></tr></thead>
                  <tbody>
                    {payments.slice(0, 8).map((payment) => (
                      <tr key={payment.id}><td>{payment.recu_le}</td><td className={styles.money}>{money(Number(payment.montant_gnf ?? 0))}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>

          <article className={styles.panel}>
            <div className={styles.panelHeader}>
              <div><h2 className={styles.panelTitle}>Dernières dépenses</h2><p className={styles.panelHint}>Jusqu’aux 100 dépenses les plus récentes.</p></div>
            </div>
            {expenses.length === 0 ? (
              <div className={styles.empty}>Aucune dépense enregistrée.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead><tr><th>Dépense</th><th>Date</th><th>Montant</th></tr></thead>
                  <tbody>
                    {expenses.slice(0, 8).map((expense) => (
                      <tr key={expense.id}>
                        <td>{expense.libelle}<div className={styles.listMeta}>{expense.categorie ?? "Autre"}</div></td>
                        <td>{expense.date_depense}</td>
                        <td className={styles.money}>{money(Number(expense.montant_gnf ?? 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </section>

        <section className={styles.sectionStack} aria-label="Opérations comptables">
          <div>
            <p className={styles.eyebrow}>SAISIE ET SUIVI</p>
            <h2 className={styles.panelTitle}>Opérations comptables</h2>
            <p className={styles.lead}>Les formulaires ci-dessous conservent les contrôles et la validation du backend existant.</p>
          </div>
          <AccountingWorkspace slug={slug} />
        </section>

        <p className={styles.panelHint}>Le solde affiché est calculé sur les 100 règlements et les 100 dépenses les plus récents chargés par cette page. Les frais programmés représentent la somme des grilles de frais, pas les impayés individuels.</p>
      </div>
    </SchoolShell>
  );
}
