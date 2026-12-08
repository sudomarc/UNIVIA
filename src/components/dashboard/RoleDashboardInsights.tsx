import type { DirectorDashboardSummary } from "@/lib/director-dashboard";
import type { ClassDistributionRow, FinancePeriodRow } from "@/lib/role-dashboard";
import styles from "./RoleDashboardInsights.module.css";

type Props = {
  role: "admin" | "director" | "registrar" | "teacher" | "accountant";
  classDistribution?: ClassDistributionRow[];
  attendance?: DirectorDashboardSummary | null;
  financeTrend?: FinancePeriodRow[];
};

function money(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " GNF";
}

function ClassDistribution({ rows }: { rows: ClassDistributionRow[] }) {
  const max = Math.max(1, ...rows.map((row) => row.students));
  return (
    <section className={styles.panel} aria-labelledby="class-distribution-title">
      <header className={styles.panelHeader}>
        <div>
          <p className={styles.eyebrow}>EFFECTIFS</p>
          <h2 className={styles.panelTitle} id="class-distribution-title">Répartition par classe</h2>
          <p className={styles.panelHint}>Dossiers étudiants actifs, regroupés par classe</p>
        </div>
        <span className={styles.total}>{rows.reduce((sum, row) => sum + row.students, 0).toLocaleString("fr-FR")} élèves</span>
      </header>
      {rows.length === 0 ? (
        <p className={styles.empty}>Aucune classe active à afficher.</p>
      ) : (
        <div className={styles.distribution}>
          {rows.slice(0, 8).map((row) => {
            const percentage = Math.round((row.students / max) * 100);
            return (
              <div className={styles.distributionRow} key={row.className}>
                <span className={styles.distributionLabel}>{row.className}</span>
                <span className={styles.distributionTrack} role="progressbar" aria-label={"Effectif de " + row.className} aria-valuemin={0} aria-valuemax={max} aria-valuenow={row.students}>
                  <span className={styles.distributionFill} style={{ width: percentage + "%" }} />
                </span>
                <strong className={styles.distributionValue}>{row.students.toLocaleString("fr-FR")}</strong>
              </div>
            );
          })}
        </div>
      )}
      <p className={styles.footnote}>Classement des huit classes ayant le plus grand effectif actif.</p>
    </section>
  );
}

function AttendanceRegister({ summary, role }: { summary: DirectorDashboardSummary; role: "admin" | "registrar" | "teacher" }) {
  const title = role === "teacher" ? "Présences de mes cours" : "Présences du jour";
  return (
    <section className={styles.panel} aria-labelledby="role-attendance-title">
      <header className={styles.panelHeader}>
        <div>
          <p className={styles.eyebrow}>{role === "teacher" ? "ESPACE ENSEIGNANT" : "SUIVI QUOTIDIEN"}</p>
          <h2 className={styles.panelTitle} id="role-attendance-title">{title}</h2>
          <p className={styles.panelHint}>Cours et pointages du jour, limités au périmètre autorisé</p>
        </div>
        <div className={styles.attendanceTotals}>
          <span><strong>{summary.presentStudents}</strong> présents</span>
          <span><strong>{summary.qrScans}</strong> scans QR</span>
        </div>
      </header>
      {summary.rows.length === 0 ? (
        <p className={styles.empty}>Aucun cours n’est prévu dans votre périmètre aujourd’hui.</p>
      ) : (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead><tr><th>Classe</th><th>Cours</th><th>Horaire</th><th>Présents</th><th>Absents saisis</th><th>Présents / effectif</th></tr></thead>
            <tbody>
              {summary.rows.map((row) => {
                const rate = row.expected > 0 ? Math.min(100, Math.round(row.present / row.expected * 100)) : 0;
                return (
                  <tr key={row.course + "-" + row.className + "-" + row.start}>
                    <td>{row.className}</td>
                    <td className={styles.course}>{row.course}</td>
                    <td className={styles.time}>{row.start}–{row.end}</td>
                    <td><strong className={styles.present}>{row.present}</strong>{row.expected > 0 ? <span className={styles.muted}> / {row.expected}</span> : null}</td>
                    <td><strong className={styles.absent}>{row.absent}</strong></td>
                    <td>
                      {row.expected > 0 ? (
                        <div className={styles.rateCell}>
                          <span className={styles.rateTrack} role="progressbar" aria-label={"Présences enregistrées pour " + row.course} aria-valuemin={0} aria-valuemax={100} aria-valuenow={rate}>
                            <span className={styles.rateFill} style={{ width: rate + "%" }} />
                          </span>
                          <span>{rate}%</span>
                        </div>
                      ) : <span className={styles.muted}>Effectif indisponible</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className={styles.footnote}>Une absence est comptée uniquement lorsqu’elle a été explicitement enregistrée. L’absence de scan ne signifie pas automatiquement une absence scolaire.</p>
    </section>
  );
}

function FinanceTrend({ rows }: { rows: FinancePeriodRow[] }) {
  const max = Math.max(1, ...rows.flatMap((row) => [row.collected, row.expenses]));
  const totalCollected = rows.reduce((sum, row) => sum + row.collected, 0);
  const totalExpenses = rows.reduce((sum, row) => sum + row.expenses, 0);
  return (
    <section className={styles.panel} aria-labelledby="finance-trend-title">
      <header className={styles.panelHeader}>
        <div>
          <p className={styles.eyebrow}>FINANCES · 6 MOIS</p>
          <h2 className={styles.panelTitle} id="finance-trend-title">Évolution des flux financiers</h2>
          <p className={styles.panelHint}>Encaissements et dépenses agrégés par mois · GNF</p>
        </div>
        <span className={styles.periodTotal}>{money(totalCollected)} encaissés</span>
      </header>
      <div className={styles.legend}>
        <span><i className={styles.collectedDot} /> Encaissements</span>
        <span><i className={styles.expenseDot} /> Dépenses</span>
      </div>
      {rows.length === 0 ? (
        <p className={styles.empty}>Aucune période disponible.</p>
      ) : (
        <div className={styles.financeRows}>
          {rows.map((row) => (
            <div className={styles.financeRow} key={row.key}>
              <span className={styles.month}>{row.label}</span>
              <div className={styles.financeBars}>
                <div className={styles.financeBarLine}>
                  <span className={styles.barLabel}>Entrées</span>
                  <span className={styles.barTrack} role="progressbar" aria-label={"Encaissements " + row.label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={row.collected}>
                    <span className={styles.collectedBar} style={{ width: Math.round(row.collected / max * 100) + "%" }} />
                  </span>
                  <strong>{money(row.collected)}</strong>
                </div>
                <div className={styles.financeBarLine}>
                  <span className={styles.barLabel}>Sorties</span>
                  <span className={styles.barTrack} role="progressbar" aria-label={"Dépenses " + row.label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={row.expenses}>
                    <span className={styles.expenseBar} style={{ width: Math.round(row.expenses / max * 100) + "%" }} />
                  </span>
                  <strong>{money(row.expenses)}</strong>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className={styles.footnote}>Totaux des six mois affichés : {money(totalCollected)} d’encaissements et {money(totalExpenses)} de dépenses. Les lignes comptables individuelles restent dans l’espace Comptabilité.</p>
    </section>
  );
}

export default function RoleDashboardInsights({ role, classDistribution = [], attendance, financeTrend = [] }: Props) {
  if (role === "accountant") return <FinanceTrend rows={financeTrend} />;
  if (role === "director") return <ClassDistribution rows={classDistribution} />;
  if (role === "registrar") {
    return <div className={styles.stack}><AttendanceRegister summary={attendance ?? { activeStudents: 0, presentStudents: 0, qrScans: 0, plannedCourses: 0, rows: [] }} role={role} /><ClassDistribution rows={classDistribution} /></div>;
  }
  if (role === "teacher") return attendance ? <AttendanceRegister summary={attendance} role={role} /> : null;
  return <div className={styles.stack}><ClassDistribution rows={classDistribution} />{attendance ? <AttendanceRegister summary={attendance} role={role} /> : null}</div>;
}
