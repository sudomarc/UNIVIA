import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { resolveSchoolAccess } from "@/lib/school-access";
import { roleCanAccess } from "@/lib/school-permissions";
import { sumPagedAmounts } from "@/lib/paged-financial-totals";
import { countsAsCollected, type PaymentValidationStatus } from "@/lib/payment-validation";
import {
  ACCOUNTING_OUT_OF_SCOPE,
  buildAccountingQueues,
  canAccessAccountingWorkspace,
  type AccountingCounts,
  type PaymentQueueItem,
} from "@/lib/accounting-workspace";
import {
  buildAccountingReport,
  parseAccountingReportFilters,
  CATEGORIES_DEPENSE,
  CATEGORIE_DEPENSE_LABEL,
  type CategorieDepense,
} from "@/lib/comptabilite";
import AccountingWorkspace from "@/components/schools/AccountingWorkspace";
import AccountingSegments from "@/components/schools/AccountingSegments";
import {
  isAccountingViewId,
  type AccountingViewId,
} from "@/lib/accounting-views";
import FeeObligationGeneration from "@/components/schools/FeeObligationGeneration";
import PaymentMethodAdmin from "@/components/schools/PaymentMethodAdmin";
import InstallmentPlanManager from "@/components/schools/InstallmentPlanManager";
import ScholarshipDocuments from "@/components/schools/ScholarshipDocuments";
import PaymentValidationQueue from "@/components/schools/PaymentValidationQueue";
import OverdueBulkRelance from "@/components/schools/OverdueBulkRelance";
import SchoolShell from "@/components/schools/SchoolShell";
import { formatFrDate, paymentValidationLabel } from "@/lib/display-labels";
import styles from "@/components/schools/SchoolWorkspace.module.css";

export const metadata = { title: "Comptabilité — UNIVIA" };

type PaymentRow = {
  id: string;
  montant_gnf: number | string | null;
  recu_le: string;
  validation_status?: PaymentValidationStatus | null;
};
type ExpenseRow = {
  id: string;
  libelle: string;
  categorie: string | null;
  montant_gnf: number | string | null;
  date_depense: string;
  note?: string | null;
  corrected_at?: string | null;
  correction_reason?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
};

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

export default async function SchoolAccountingPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const rawSearch = await searchParams;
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
  if (!roleCanAccess(access.role, "student_finance_read") || !canAccessAccountingWorkspace(access.role)) {
    redirect(`/${slug}/dashboard`);
  }

  // Repli propre tant que la migration de validation (#302) n'est pas
  // appliquée en Production : sans colonne, tout est historique.
  let paymentsResult: { data: PaymentRow[] | null; error: unknown } =
    await access.supabase.from("payments")
    .select("id,montant_gnf,recu_le,validation_status")
    .eq("school_id", access.school.id).order("recu_le", { ascending: false }).limit(100);
  if (paymentsResult.error) {
    paymentsResult = await access.supabase.from("payments")
      .select("id,montant_gnf,recu_le")
      .eq("school_id", access.school.id).order("recu_le", { ascending: false }).limit(100);
  }
  let expensesResult: { data: ExpenseRow[] | null; error: { code?: string } | null } = await access.supabase.from("expenses")
    .select("id,libelle,categorie,montant_gnf,date_depense,note,corrected_at,correction_reason,cancelled_at,cancellation_reason")
    .eq("school_id", access.school.id).order("date_depense", { ascending: false }).limit(100);
  const expenseTraceabilityAvailable = !expensesResult.error;
  if (expensesResult.error && !["42703", "PGRST204"].includes(expensesResult.error.code ?? "")) {
    throw new Error("Impossible de charger les données comptables.");
  }
  if (expensesResult.error) {
    // Les migrations de traçabilité ne sont jamais supposées appliquées
    // en Production : garder la consultation, mais désactiver les mutations
    // de correction/annulation tant que les colonnes ne sont pas disponibles.
    expensesResult = await access.supabase.from("expenses")
      .select("id,libelle,categorie,montant_gnf,date_depense,note")
      .eq("school_id", access.school.id).order("date_depense", { ascending: false }).limit(100);
  }
  if (paymentsResult.error || expensesResult.error) {
    throw new Error("Impossible de charger les données comptables.");
  }

  const countByStatus = async (status: PaymentValidationStatus): Promise<number | null> => {
    const { count, error } = await access.supabase
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("school_id", access.school.id)
      .eq("validation_status", status);
    return error ? null : (count ?? 0);
  };
  const queueCounts: AccountingCounts = {
    payments_pending: await countByStatus("pending"),
    payments_rejected: await countByStatus("rejected"),
    payments_legacy: await countByStatus("legacy"),
  };
  const queues = buildAccountingQueues(queueCounts);

  // Écran de traitement (#302/#202) : files pending/legacy/rejected du
  // tenant avec étudiant et frais, pour décision explicite du comptable.
  // Repli propre si la migration de validation n'est pas encore appliquée.
  type QueuePaymentRow = {
    id: string;
    student_id: string;
    fee_id: string;
    montant_gnf: number | string | null;
    recu_le: string;
    validation_status: "pending" | "legacy" | "rejected";
    rejection_reason: string | null;
  };
  const queueResult = await access.supabase
    .from("payments")
    .select("id,student_id,fee_id,montant_gnf,recu_le,validation_status,rejection_reason")
    .eq("school_id", access.school.id)
    .in("validation_status", ["pending", "legacy", "rejected"])
    .order("recu_le", { ascending: false })
    .limit(100);
  const validationAvailable = !queueResult.error;
  const queuePayments = (queueResult.data ?? []) as QueuePaymentRow[];
  const studentIds = [...new Set(queuePayments.map((payment) => payment.student_id))];
  const feeIds = [...new Set(queuePayments.map((payment) => payment.fee_id))];
  const [queueStudents, queueFees] = await Promise.all([
    studentIds.length
      ? access.supabase
          .from("students")
          .select("id,nom,prenom")
          .eq("school_id", access.school.id)
          .in("id", studentIds)
      : Promise.resolve({ data: [], error: null }),
    feeIds.length
      ? access.supabase
          .from("fees")
          .select("id,libelle,annee_scolaire")
          .eq("school_id", access.school.id)
          .in("id", feeIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (queueStudents.error || queueFees.error) {
    throw new Error("Impossible de charger les files de validation comptable.");
  }
  const studentNameById = new Map(
    ((queueStudents.data ?? []) as { id: string; nom: string; prenom: string | null }[]).map(
      (student) => [student.id, [student.prenom, student.nom].filter(Boolean).join(" ")]
    )
  );
  const feeLabelById = new Map(
    ((queueFees.data ?? []) as { id: string; libelle: string; annee_scolaire: string }[]).map(
      (fee) => [fee.id, `${fee.libelle} · ${fee.annee_scolaire}`]
    )
  );
  const validationItems: PaymentQueueItem[] = queuePayments.map((payment) => ({
    id: payment.id,
    studentName: studentNameById.get(payment.student_id) ?? "Étudiant introuvable",
    feeLabel: feeLabelById.get(payment.fee_id) ?? "Frais introuvables",
    amountGnf: Number(payment.montant_gnf ?? 0),
    receivedOn: payment.recu_le,
    status: payment.validation_status,
    rejectionReason: payment.rejection_reason,
  }));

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
  // Encaissés = validés ou historiques uniquement (#302) : pending et
  // rejected ne gonflent jamais les rapports.
  const collected = sum(payments.filter((payment) => countsAsCollected(payment.validation_status)));
  const spent = sum(expenses.filter((expense) => !expense.cancelled_at));
  const scheduled = scheduledFees.amount;
  // Rapport filtré (#202) : mêmes filtres, lignes et totaux pour
  // l'écran, l'export CSV et l'impression (route accounting/report).
  const reportParams = new URLSearchParams();
  for (const key of ["from", "to", "kind", "status", "categorie", "q"]) {
    const value = rawSearch[key];
    if (typeof value === "string" && value) reportParams.set(key, value);
  }
  const parsedFilters = parseAccountingReportFilters(reportParams);
  const reportFilters = parsedFilters.ok ? parsedFilters.filters : {};
  const [reportPayments, reportExpenses] = await Promise.all([
    access.supabase.from("payments")
      .select("id,student_id,fee_id,montant_gnf,recu_le,validation_status")
      .eq("school_id", access.school.id)
      .order("recu_le", { ascending: false }).limit(5000),
    access.supabase.from("expenses")
      .select("id,libelle,categorie,montant_gnf,date_depense,cancelled_at")
      .eq("school_id", access.school.id)
      .order("date_depense", { ascending: false }).limit(5000),
  ]);
  // Libellés du rapport alignés sur la route d'export (recherche q).
  const reportStudentIds = [...new Set(((reportPayments.data ?? []) as { student_id: string }[]).map((row) => row.student_id))];
  const reportFeeIds = [...new Set(((reportPayments.data ?? []) as { fee_id: string }[]).map((row) => row.fee_id))];
  const [reportStudents, reportFees] = await Promise.all([
    reportStudentIds.length
      ? access.supabase.from("students").select("id,nom,prenom").eq("school_id", access.school.id).in("id", reportStudentIds)
      : Promise.resolve({ data: [], error: null }),
    reportFeeIds.length
      ? access.supabase.from("fees").select("id,libelle,annee_scolaire").eq("school_id", access.school.id).in("id", reportFeeIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  for (const student of (reportStudents.data ?? []) as { id: string; nom: string; prenom: string | null }[]) {
    studentNameById.set(student.id, [student.prenom, student.nom].filter(Boolean).join(" "));
  }
  for (const fee of (reportFees.data ?? []) as { id: string; libelle: string; annee_scolaire: string }[]) {
    feeLabelById.set(fee.id, `${fee.libelle} · ${fee.annee_scolaire}`);
  }
  type ReportPaymentRow = PaymentRow & { student_id: string; fee_id: string };
  const reportPaymentRows = (reportPayments.data ?? []) as ReportPaymentRow[];
  const report = buildAccountingReport(
    {
      payments: reportPaymentRows.map((payment) => ({
        id: payment.id,
        montant_gnf: Number(payment.montant_gnf ?? 0),
        recu_le: payment.recu_le,
        validation_status: payment.validation_status ?? null,
        student_name: studentNameById.get(payment.student_id) ?? null,
        fee_label: feeLabelById.get(payment.fee_id) ?? null,
      })),
      expenses: ((reportExpenses.data ?? []) as ExpenseRow[]).map((expense) => ({
        id: expense.id,
        libelle: expense.libelle,
        categorie: (expense.categorie ?? "autre") as CategorieDepense,
        montant_gnf: Number(expense.montant_gnf ?? 0),
        date_depense: expense.date_depense,
        cancelled_at: expense.cancelled_at ?? null,
      })),
    },
    reportFilters
  );
  const reportQuery = reportParams.toString();
  const reportHref = (format: string) =>
    `/api/schools/${encodeURIComponent(slug)}/accounting/report?format=${format}${reportQuery ? `&${reportQuery}` : ""}`;

  // Sous-vue initiale (tranche 5) : lien profond ?vue=, sinon le
  // rapport si des filtres sont dans l'URL, sinon la synthèse.
  const requestedView = rawSearch.vue;
  const initialView: AccountingViewId = isAccountingViewId(
    typeof requestedView === "string" ? requestedView : null
  )
    ? (requestedView as AccountingViewId)
    : reportParams.toString()
      ? "rapport"
      : "synthese";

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

        <AccountingSegments
          initialView={initialView}
          pendingCount={queueCounts.payments_pending ?? 0}
          syncUrl
        >
          {{
            synthese: (
              <>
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
                      <tr key={payment.id}><td>{formatFrDate(payment.recu_le)}</td><td className={styles.money}>{money(Number(payment.montant_gnf ?? 0))}</td></tr>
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
                        <td>{expense.libelle}<div className={styles.listMeta}>{expense.categorie ? CATEGORIE_DEPENSE_LABEL[expense.categorie as CategorieDepense] ?? "Autre" : "Autre"}</div></td>
                        <td>{formatFrDate(expense.date_depense)}</td>
                        <td className={styles.money}>{money(Number(expense.montant_gnf ?? 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </section>

              </>
            ),
            rapport: (
        <section className={styles.panel} aria-label="Rapport comptabilité filtré">
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Rapport filtré</h2>
              <p className={styles.panelHint}>
                Mêmes filtres et totaux à l&apos;écran, en export CSV et en
                impression PDF. Recettes = paiements validés ou historiques
                uniquement ; en attente/rejetés listés mais non comptés.
              </p>
            </div>
          </div>
          <div className={styles.panelBody}>
            <form method="get">
              <input type="hidden" name="vue" value="rapport" />
              <label>Du <input className={styles.input} type="date" name="from" defaultValue={reportFilters.from ?? ""} /></label>{" "}
              <label>Au <input className={styles.input} type="date" name="to" defaultValue={reportFilters.to ?? ""} /></label>{" "}
              <label>Type{" "}
                <select className={styles.select} name="kind" defaultValue={reportFilters.kind ?? "all"}>
                  <option value="all">Tout</option>
                  <option value="recette">Recettes</option>
                  <option value="depense">Dépenses</option>
                </select>
              </label>{" "}
              <label>Statut paiement{" "}
                <select className={styles.select} name="status" defaultValue={reportFilters.status ?? ""}>
                  <option value="">Tous</option>
                  <option value="validated">Validés</option>
                  <option value="legacy">Historiques</option>
                  <option value="pending">En attente</option>
                  <option value="rejected">Rejetés</option>
                </select>
              </label>{" "}
              <label>Catégorie{" "}
                <select className={styles.select} name="categorie" defaultValue={reportFilters.categorie ?? ""}>
                  <option value="">Toutes</option>
                  {CATEGORIES_DEPENSE.map((categorie) => (
                    <option key={categorie} value={categorie}>{CATEGORIE_DEPENSE_LABEL[categorie]}</option>
                  ))}
                </select>
              </label>{" "}
              <label>Recherche <input className={styles.input} type="search" name="q" defaultValue={reportFilters.query ?? ""} /></label>{" "}
              <button type="submit" className={styles.button}>Filtrer</button>{" "}
              <a className={styles.inlineLink} href={reportHref("csv")}>Exporter CSV</a>{" "}
              <a className={styles.inlineLink} href={reportHref("print")}>Imprimer PDF</a>
            </form>
            {!parsedFilters.ok ? (
              <p className={styles.panelHint} role="alert">Filtre invalide : rapport non filtré affiché.</p>
            ) : null}
            <p className={styles.panelHint}>
              {report.totaux.nb_ecritures} écriture(s) · Recettes {money(report.totaux.recettes_gnf)} ·
              Dépenses {money(report.totaux.depenses_gnf)} · Solde {money(report.totaux.solde_gnf)}
              {report.totaux.nb_non_comptabilisees > 0
                ? ` · ${report.totaux.nb_non_comptabilisees} non comptabilisée(s)`
                : ""}
            </p>
            {report.rows.length === 0 ? (
              <div className={styles.empty}>Aucune écriture pour ces filtres.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead><tr><th>Date</th><th>Type</th><th>Libellé</th><th>Statut</th><th>Montant</th></tr></thead>
                  <tbody>
                    {report.rows.slice(0, 50).map((row) => (
                      <tr key={row.id}>
                        <td>{formatFrDate(row.date)}</td>
                        <td>{row.type === "recette" ? "Recette" : "Dépense"}</td>
                        <td>{row.libelle}</td>
                        <td>{row.type === "recette" ? paymentValidationLabel(row.statut) : "Dépense"}{row.counted ? "" : " (non comptée)"}</td>
                        <td className={styles.money}>{money(row.montant_gnf)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

            ),
            "a-traiter": (
              <>
        <section className={styles.panel} aria-label="Files comptables">
          <div className={styles.panelBody}>
            <ul className={styles.panelList}>
              {queues.map((queue) => (
                <li key={queue.key} className={styles.listRow}>
                  <div className={styles.listMain}>
                    <span className={styles.listTitle}>{queue.label}</span>
                    <span className={styles.listMeta}>Action : {queue.action}</span>
                  </div>
                  <span className={styles.pill}>{queue.count ?? "—"}</span>
                </li>
              ))}
            </ul>
            <p className={styles.panelHint}>
              Hors périmètre de cet espace : {ACCOUNTING_OUT_OF_SCOPE.join(" · ")}.
            </p>
          </div>
        </section>

        <section className={styles.sectionStack} aria-label="Validation comptable">
          <PaymentValidationQueue
            slug={slug}
            items={validationItems}
            available={validationAvailable}
          />
        </section>

        <section className={styles.sectionStack} aria-label="Relance des impayés">
          <OverdueBulkRelance slug={slug} />
        </section>

              </>
            ),
            frais: (
              <>
        <section className={styles.sectionStack} aria-label="Génération des obligations">
          <FeeObligationGeneration slug={slug} role={access.role} />
        </section>

        <section className={styles.sectionStack} aria-label="Moyens de paiement">
          <PaymentMethodAdmin slug={slug} role={access.role} />
        </section>

        <section className={styles.sectionStack} aria-label="Échéanciers étudiants">
          <InstallmentPlanManager slug={slug} role={access.role} />
        </section>

        <section className={styles.sectionStack} aria-label="Justificatifs de bourse">
          <ScholarshipDocuments slug={slug} role={access.role} />
        </section>

              </>
            ),
            operations: (
        <section className={styles.sectionStack} aria-label="Opérations comptables">
          <div>
            <p className={styles.eyebrow}>SAISIE ET SUIVI</p>
            <h2 className={styles.panelTitle}>Opérations comptables</h2>
            <p className={styles.lead}>Les formulaires ci-dessous conservent les contrôles et la validation du backend existant.</p>
          </div>
          <AccountingWorkspace
            slug={slug}
            initialExpenses={expenses.map((expense) => ({
              ...expense,
              montant_gnf: Number(expense.montant_gnf ?? 0),
            }))}
            expenseTraceabilityAvailable={expenseTraceabilityAvailable}
            studentCreditAvailable
            canManageStudentCredit={roleCanAccess(access.role, "finance_write")}
          />
        </section>

            ),
          }}
        </AccountingSegments>

        <p className={styles.panelHint}>Le solde affiché est calculé sur les 100 règlements et les 100 dépenses les plus récents chargés par cette page. Les frais programmés représentent la somme des grilles de frais, pas les impayés individuels.</p>
      </div>
    </SchoolShell>
  );
}
