"use client";

/**
 * Sections de parité Demo 1 : aperçus fictifs, 100 % locaux.
 * Aucun réseau, aucune donnée réelle, aucun paiement, aucun message envoyé.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import type { Demo1Role } from "@/lib/demo1-fixtures";
import {
  DEMO1_ACTION_INBOX,
  DEMO1_CANDIDATES,
  DEMO1_CATALOGUE,
  DEMO1_CREDIT_LEDGER,
  DEMO1_DELIBERATION,
  DEMO1_DORMANT_MODULES,
  DEMO1_ENROLLMENTS,
  DEMO1_FEE_SCALES,
  DEMO1_GRADE_ROWS,
  DEMO1_KPIS,
  DEMO1_LOGBOOK,
  DEMO1_OFFICIAL_DOCUMENTS,
  DEMO1_OVERDUE_ALERTS,
  DEMO1_PAYMENT_METHODS,
  DEMO1_PENDING_PAYMENTS,
  DEMO1_PLATFORM,
  DEMO1_SCHEDULE_EXAMPLE,
  DEMO1_SCHOLARSHIP_REQUESTS,
  DEMO1_SESSIONS,
  DEMO1_STUDENT_PORTAL,
  demo1ActionInboxForRole,
  demo1ActionStatus,
  demo1CandidateStatus,
  demo1GradeDisplay,
  demo1ParitySummary,
  demo1PendingPaymentStatus,
  demo1ScholarshipStatus,
  type Demo1ActionDecision,
  type Demo1CandidateDecision,
  type Demo1ParityState,
  type Demo1PaymentDecision,
  type Demo1ScholarshipDecision,
} from "@/lib/demo1-parity";
import {
  demo1CanDecideScholarship,
  demo1CanPerform,
  demo1CanReadFinanceDetails,
  demo1CanValidatePayment,
} from "@/lib/demo1-permissions";
import styles from "./Demo1Workspace.module.css";

export type Demo1ParityHandlers = {
  onActionDecision: (itemId: string, decision: Demo1ActionDecision) => void;
  onStudentRequest: (label: string) => void;
  onAnnouncement: (title: string) => void;
  onScolariteAction: (label: string) => void;
  onCashClosure: () => void;
  onHomework: (label: string) => void;
  onCandidateAction: (label: string) => void;
  onPaymentDecision: (paymentId: string, decision: Demo1PaymentDecision) => void;
  onScholarshipDecision: (requestId: string, decision: Demo1ScholarshipDecision) => void;
  onCandidateDecision: (candidateId: string, decision: Demo1CandidateDecision) => void;
  onGradeEntry: (rowId: string, score: string) => void;
  onLogbookEntry: (entry: string) => void;
};

function gnf(amount: number): string {
  return amount.toLocaleString("fr-FR") + " GNF";
}

function Header({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className={styles.pageHeader}>
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {action ? <div className={styles.pageAction}>{action}</div> : null}
    </div>
  );
}

function Panel({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>{title}</h2>
        {count !== undefined ? <span className={styles.panelCount}>{count}</span> : null}
      </div>
      {children}
    </section>
  );
}

function StatusBadge({ label }: { label: string }) {
  const tone = label.startsWith("Validé") || label.startsWith("Approuvée") || label.startsWith("Admis")
    ? styles.present
    : label.startsWith("Rejeté") || label.startsWith("Refusée")
      ? styles.absent
      : styles.pending;
  return <span className={styles.status + " " + tone}>{label}</span>;
}

/** Une décision : action principale visible, alternative dans le menu « … ». */
function Decision({
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
  menuLabel,
}: {
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel: string;
  onSecondary: () => void;
  menuLabel: string;
}) {
  return (
    <span className={styles.decision}>
      <Button size="sm" onClick={onPrimary}>{primaryLabel}</Button>
      <ActionMenu label={menuLabel} items={[{ label: secondaryLabel, danger: true, onSelect: onSecondary }]} />
    </span>
  );
}

/** Liste d'actions à envoyer + journal des envois. */
function ActionList({
  labels,
  buttonLabel,
  done,
  onSend,
}: {
  labels: string[];
  buttonLabel: string;
  done: string[];
  onSend: (label: string) => void;
}) {
  return (
    <>
      <ul className={styles.rows}>
        {labels.map((label) => (
          <li key={label} className={styles.row}>
            <span className={styles.rowMain}><strong>{label}</strong></span>
            <Button size="sm" variant="secondary" onClick={() => onSend(label)}>{buttonLabel}</Button>
          </li>
        ))}
      </ul>
      {done.length > 0 ? (
        <ul className={styles.rowsDone}>
          {done.map((item, index) => (
            <li key={index} className={styles.row}>
              <span className={styles.rowMain}><strong>{item}</strong></span>
              <span className={styles.status + " " + styles.pending}>En attente</span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** Blocs finance rendus dans la section Comptabilité. */
export function Demo1FinanceParity({
  role,
  state,
  handlers,
}: {
  role: Demo1Role;
  state: Demo1ParityState;
  handlers: Demo1ParityHandlers;
}) {
  const summary = demo1ParitySummary(state);
  const canValidate = demo1CanValidatePayment(role);
  const canDecide = demo1CanDecideScholarship(role);
  const details = demo1CanReadFinanceDetails(role);
  const hiddenStudent = "Élève masqué";
  return (
    <>
      <Panel title="À valider" count={summary.pendingPayments}>
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr><th>Élève</th><th>Motif</th><th>Moyen</th><th>Montant</th><th>Statut</th><th><span className={styles.srOnly}>Décision</span></th></tr>
            </thead>
            <tbody>
              {DEMO1_PENDING_PAYMENTS.map((payment) => {
                const status = demo1PendingPaymentStatus(payment.id, state);
                return (
                  <tr key={payment.id}>
                    <td>
                      <strong>{details ? payment.studentName : hiddenStudent}</strong>
                      {details ? <><br /><span className={styles.mono}>{payment.matricule} · {payment.reference}</span></> : null}
                    </td>
                    <td>{payment.label}</td>
                    <td>{payment.method}</td>
                    <td>{gnf(payment.amountGnf)}</td>
                    <td><StatusBadge label={status} /></td>
                    <td className={styles.cellAction}>
                      {canValidate && status === "En attente de validation" ? (
                        <Decision
                          primaryLabel="Valider"
                          onPrimary={() => handlers.onPaymentDecision(payment.id, "validated")}
                          secondaryLabel="Rejeter le paiement"
                          onSecondary={() => handlers.onPaymentDecision(payment.id, "rejected")}
                          menuLabel={"Plus d'actions pour " + payment.label}
                        />
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Bourses et réductions" count={DEMO1_SCHOLARSHIP_REQUESTS.length}>
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Élève</th><th>Demande</th><th>Montant</th><th>Justificatif</th><th>Statut</th><th><span className={styles.srOnly}>Décision</span></th></tr></thead>
            <tbody>
              {DEMO1_SCHOLARSHIP_REQUESTS.map((request) => {
                const status = demo1ScholarshipStatus(request.id, state);
                return (
                  <tr key={request.id}>
                    <td><strong>{request.studentName}</strong><br /><span className={styles.mono}>{request.matricule}</span></td>
                    <td>{request.kind}</td>
                    <td>{gnf(request.amountGnf)}</td>
                    <td>{request.evidence}</td>
                    <td><StatusBadge label={status} /></td>
                    <td className={styles.cellAction}>
                      {canDecide && status.startsWith("En attente") ? (
                        <Decision
                          primaryLabel="Approuver"
                          onPrimary={() => handlers.onScholarshipDecision(request.id, "approved")}
                          secondaryLabel="Refuser la demande"
                          onSecondary={() => handlers.onScholarshipDecision(request.id, "refused")}
                          menuLabel={"Plus d'actions pour " + request.studentName}
                        />
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className={styles.overviewGrid}>
        <Panel title="Caisse du jour">
          <ul className={styles.rows}>
            <li className={styles.row}>
              <span className={styles.rowMain}>
                <strong>{state.cashClosure ?? "Journée ouverte"}</strong>
                {!state.cashClosure ? <small>Espèces comptées contre espèces attendues</small> : null}
              </span>
              {canValidate && !state.cashClosure ? (
                <Button size="sm" onClick={() => handlers.onCashClosure()}>Clôturer</Button>
              ) : null}
            </li>
          </ul>
        </Panel>
        <Panel title="Crédit étudiant">
          <ul className={styles.rows}>
            {DEMO1_CREDIT_LEDGER.map((entry) => (
              <li key={entry.id} className={styles.row}>
                <span className={styles.rowMain}>
                  <strong>{details ? entry.studentName : hiddenStudent}</strong>
                  <small>{entry.kind} · {entry.date}</small>
                </span>
                <span className={styles.rowMeta}>{entry.amountGnf < 0 ? "−" : "+"}{gnf(Math.abs(entry.amountGnf))}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Barèmes">
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Formation</th><th>Année</th><th>Version</th><th>Total</th><th>Tranches</th></tr></thead>
            <tbody>
              {DEMO1_FEE_SCALES.map((scale) => (
                <tr key={scale.id}><td><strong>{scale.program}</strong></td><td>{scale.year}</td><td>{scale.version}</td><td>{gnf(scale.totalGnf)}</td><td>{scale.installments}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className={styles.details}>
          <summary>Moyens de paiement, échéances et retards</summary>
          <ul className={styles.rows}>
            {DEMO1_PAYMENT_METHODS.map((method) => (
              <li key={method.id} className={styles.row}>
                <span className={styles.rowMain}><strong>{method.label}</strong></span>
                <span className={styles.status + " " + (method.active ? styles.present : styles.pending)}>{method.active ? "Actif" : "Inactif"}</span>
              </li>
            ))}
            {DEMO1_SCHEDULE_EXAMPLE.map((installment) => (
              <li key={installment.label} className={styles.row}>
                <span className={styles.rowMain}><strong>{installment.label}</strong><small>Échéance {installment.due} · {installment.status}</small></span>
                <span className={styles.rowMeta}>{gnf(installment.amountGnf)}</span>
              </li>
            ))}
            {DEMO1_OVERDUE_ALERTS.map((alert) => (
              <li key={alert.id} className={styles.row}>
                <span className={styles.rowMain}><strong>{alert.label}</strong><small>{alert.action}</small></span>
                <span className={styles.rowMeta}>{gnf(alert.amountGnf)}</span>
              </li>
            ))}
          </ul>
        </details>
      </Panel>
    </>
  );
}

export function Demo1AdmissionsSection({
  role,
  state,
  handlers,
}: {
  role: Demo1Role;
  state: Demo1ParityState;
  handlers: Demo1ParityHandlers;
}) {
  const canDecide = demo1CanPerform(role, "candidate_decide");
  const pending = DEMO1_CANDIDATES.filter((candidate) => !state.candidateDecisions[candidate.id]).length;
  return (
    <>
      <Header title="Admissions" subtitle={pending + " dossiers à décider"} />
      <Panel title="Candidatures" count={DEMO1_CANDIDATES.length}>
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Candidat</th><th>Référence</th><th>Formation</th><th>Pièces</th><th>Statut</th><th><span className={styles.srOnly}>Décision</span></th></tr></thead>
            <tbody>
              {DEMO1_CANDIDATES.map((candidate) => {
                const status = demo1CandidateStatus(candidate.id, state);
                const decided = Boolean(state.candidateDecisions[candidate.id]);
                return (
                  <tr key={candidate.id}>
                    <td><strong>{candidate.name}</strong></td>
                    <td className={styles.mono}>{candidate.reference}</td>
                    <td>{candidate.program}</td>
                    <td>{candidate.documents}</td>
                    <td><StatusBadge label={status} /></td>
                    <td className={styles.cellAction}>
                      {canDecide && !decided ? (
                        <Decision
                          primaryLabel="Admettre"
                          onPrimary={() => handlers.onCandidateDecision(candidate.id, "admitted")}
                          secondaryLabel="Mettre en liste d’attente"
                          onSecondary={() => handlers.onCandidateDecision(candidate.id, "waitlisted")}
                          menuLabel={"Plus d'actions pour " + candidate.name}
                        />
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className={styles.overviewGrid}>
        <Panel title="Côté candidat">
          <ActionList
            labels={["Compléter mon dossier", "Déclarer les frais de dossier", "Prendre rendez-vous d’entretien"]}
            buttonLabel="Envoyer"
            done={state.candidateActions}
            onSend={(label) => handlers.onCandidateAction(label + " — en attente (simulation locale)")}
          />
        </Panel>
        <Panel title="Documents vérifiables">
          <ul className={styles.rows}>
            {DEMO1_OFFICIAL_DOCUMENTS.map((document) => (
              <li key={document.id} className={styles.row}>
                <span className={styles.rowMain}><strong>{document.label}</strong><small>{document.reference} · {document.verification}</small></span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <Panel title="Formations publiées">
        <ul className={styles.rows}>
          {DEMO1_CATALOGUE.map((program) => (
            <li key={program.id} className={styles.row}>
              <span className={styles.rowMain}><strong>{program.program}</strong><small>{program.level} · {program.seats} places</small></span>
              <span className={styles.status + " " + (program.published ? styles.present : styles.pending)}>{program.published ? "Publiée" : "Brouillon"}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}

export function Demo1ScolariteSection({
  role,
  state,
  handlers,
}: {
  role: Demo1Role;
  state: Demo1ParityState;
  handlers: Demo1ParityHandlers;
}) {
  const canEnterGrades = demo1CanPerform(role, "grade_enter");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  return (
    <>
      <Header title="Scolarité" subtitle="Inscriptions, notes, délibération" />
      <Panel title="À traiter">
        <ActionList
          labels={["Traiter la prochaine attestation", "Générer une carte QR", "Ouvrir les inscriptions", "Publier l’emploi du temps"]}
          buttonLabel="Faire"
          done={state.scolariteActions}
          onSend={(label) => handlers.onScolariteAction(label + " — fait (simulation locale)")}
        />
      </Panel>
      <Panel title="Notes" count={DEMO1_GRADE_ROWS.length}>
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Élève</th><th>Cours</th><th>État</th><th>Note</th>{canEnterGrades ? <th>Saisie</th> : null}</tr></thead>
            <tbody>
              {DEMO1_GRADE_ROWS.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.studentName}</strong></td>
                  <td>{row.course}</td>
                  <td>{row.state}</td>
                  <td>{demo1GradeDisplay(row.id, state)}</td>
                  {canEnterGrades ? (
                    <td>
                      <form
                        className={styles.inlineForm}
                        onSubmit={(event: FormEvent<HTMLFormElement>) => {
                          event.preventDefault();
                          const value = (drafts[row.id] ?? "").trim();
                          if (value) handlers.onGradeEntry(row.id, value);
                        }}
                      >
                        <input
                          aria-label={"Note pour " + row.studentName}
                          inputMode="decimal"
                          placeholder="12,5"
                          value={drafts[row.id] ?? ""}
                          onChange={(event) => setDrafts((current) => ({ ...current, [row.id]: event.target.value }))}
                        />
                        <Button type="submit" size="sm" variant="secondary">OK</Button>
                      </form>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className={styles.overviewGrid}>
        <Panel title="Inscriptions">
          <ul className={styles.rows}>
            {DEMO1_ENROLLMENTS.map((enrollment) => (
              <li key={enrollment.id} className={styles.row}>
                <span className={styles.rowMain}>
                  <strong>{enrollment.studentName}</strong>
                  <small>{enrollment.program} · {enrollment.history}</small>
                </span>
                <span className={styles.status + " " + styles.pending}>{enrollment.state}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={"Délibération · " + DEMO1_DELIBERATION.cohort}>
          <ul className={styles.rows}>
            {DEMO1_DELIBERATION.rows.map((row) => (
              <li key={row.studentName} className={styles.row}>
                <span className={styles.rowMain}><strong>{row.studentName}</strong><small>{row.proposal}</small></span>
                <span className={styles.rowMeta}>{row.average} / 20</span>
              </li>
            ))}
          </ul>
          <p className={styles.helper}>{DEMO1_DELIBERATION.rulesSnapshot}</p>
        </Panel>
      </div>
    </>
  );
}

export function Demo1TeachingSection({
  role,
  state,
  handlers,
  assignedCourseNames,
}: {
  role: Demo1Role;
  state: Demo1ParityState;
  handlers: Demo1ParityHandlers;
  assignedCourseNames: string[];
}) {
  const [entry, setEntry] = useState("");
  const [showEntryForm, setShowEntryForm] = useState(false);
  const sessions = DEMO1_SESSIONS.filter((session) => assignedCourseNames.includes(session.course));
  const logbook = DEMO1_LOGBOOK.filter((log) => assignedCourseNames.includes(log.course));
  const canWrite = demo1CanPerform(role, "logbook_write");
  return (
    <>
      <Header
        title="Mes séances"
        subtitle={sessions.length + " séances programmées"}
        action={canWrite ? <Button onClick={() => setShowEntryForm(true)}>Nouvelle entrée</Button> : undefined}
      />
      <Panel title="Séances" count={sessions.length}>
        {sessions.length ? (
          <ul className={styles.rows}>
            {sessions.map((session) => (
              <li key={session.id} className={styles.row}>
                <span className={styles.rowMain}>
                  <strong>{session.course}</strong>
                  <small>{session.when} · {session.room} · {session.recurrence}</small>
                </span>
                <span className={styles.rowMeta}>{session.conflict}</span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Aucune séance" description="Rien de programmé pour tes cours." />
        )}
      </Panel>
      <div className={styles.overviewGrid}>
        <Panel title="Cahier de texte">
          {logbook.length === 0 && state.sessionLogEntries.length === 0 ? (
            <EmptyState title="Cahier vide" description="Ajoute la première entrée de séance." />
          ) : (
            <ul className={styles.rows}>
              {logbook.map((log) => (
                <li key={log.id} className={styles.row}>
                  <span className={styles.rowMain}><strong>{log.course}</strong><small>{log.date} · {log.entry}</small></span>
                </li>
              ))}
              {state.sessionLogEntries.map((logEntry, index) => (
                <li key={index} className={styles.row}>
                  <span className={styles.rowMain}><strong>Nouvelle entrée</strong><small>{logEntry}</small></span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Devoirs">
          <ul className={styles.rows}>
            <li className={styles.row}>
              <span className={styles.rowMain}><strong>Exercices chapitre 4</strong><small>Rendu dans 7 jours</small></span>
              {canWrite ? (
                <Button size="sm" variant="secondary" onClick={() => handlers.onHomework("Devoir publié à mon groupe (simulation locale)")}>Publier</Button>
              ) : null}
            </li>
            {state.homework.map((item, index) => (
              <li key={index} className={styles.row}>
                <span className={styles.rowMain}><strong>{item}</strong></span>
                <span className={styles.status + " " + styles.present}>Publié</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <Modal isOpen={showEntryForm && canWrite} onClose={() => setShowEntryForm(false)} title="Entrée du cahier de texte" size="sm">
        <form
          className={styles.form}
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            const value = entry.trim();
            if (!value) return;
            handlers.onLogbookEntry(value);
            setEntry("");
            setShowEntryForm(false);
          }}
        >
          <label>Contenu de la séance<input value={entry} onChange={(event) => setEntry(event.target.value)} maxLength={160} placeholder="Ex. Chapitre 4 — exercices corrigés" required autoFocus /></label>
          <Button type="submit" fullWidth>Ajouter</Button>
        </form>
      </Modal>
    </>
  );
}

export function Demo1StudentPortalSection({
  state,
  handlers,
}: {
  state: Demo1ParityState;
  handlers: Demo1ParityHandlers;
}) {
  const portal = DEMO1_STUDENT_PORTAL;
  return (
    <>
      <Header title="Portail" subtitle={portal.studentName + " · " + portal.program} />
      <div className={styles.metricsCompact}>
        <article className={styles.metric}><span>Matricule</span><strong>{portal.matricule}</strong><small>{portal.program}</small></article>
        <article className={styles.metric}><span>Présence</span><strong>{portal.attendanceRate}</strong><small>ce trimestre</small></article>
        <article className={styles.metric}><span>Reste à payer</span><strong>{gnf(portal.balanceGnf)}</strong><small>{portal.nextDue}</small></article>
      </div>
      <div className={styles.overviewGrid}>
        <Panel title="Mes demandes">
          <ActionList
            labels={["Demander une attestation", "Justifier une absence", "Déclarer un paiement", "Contester une note", "Prendre rendez-vous"]}
            buttonLabel="Envoyer"
            done={state.studentRequests}
            onSend={(label) => handlers.onStudentRequest(label + " — en attente de traitement (simulation locale)")}
          />
        </Panel>
        <Panel title="Mes notes">
          <ul className={styles.rows}>
            {portal.grades.map((grade) => (
              <li key={grade.course} className={styles.row}>
                <span className={styles.rowMain}><strong>{grade.course}</strong></span>
                <span className={styles.rowMeta}>{grade.score}</span>
              </li>
            ))}
            {portal.documents.map((document) => (
              <li key={document} className={styles.row}>
                <span className={styles.rowMain}><strong>{document}</strong><small>Sans valeur officielle</small></span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}

export function Demo1ReportingSection({ role }: { role: Demo1Role }) {
  const kpis = role === "accountant"
    ? DEMO1_KPIS.filter((kpi) => kpi.scope === "Comptabilité")
    : DEMO1_KPIS;
  return (
    <>
      <Header title="Indicateurs" subtitle="Données fictives" />
      <div className={styles.metrics}>
        {kpis.map((kpi) => (
          <article key={kpi.id} className={styles.metric}>
            <span>{kpi.label}</span>
            <strong>{kpi.value}</strong>
            <small>{kpi.freshness} · {kpi.scope}</small>
          </article>
        ))}
      </div>
    </>
  );
}

export function Demo1PlatformSection() {
  return (
    <>
      <Header title="Plateforme" subtitle="Plateforme SaaS (démonstration)" />
      <Panel title="Plans">
        <ul className={styles.rows}>
          {DEMO1_PLATFORM.plans.map((plan) => (
            <li key={plan.id} className={styles.row}>
              <span className={styles.rowMain}><strong>{plan.name}</strong><small>{plan.modules}</small></span>
              <span className={styles.rowMeta}>{plan.price}</span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Abonnements">
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Établissement</th><th>Plan</th><th>État</th><th>Quota</th></tr></thead>
            <tbody>
              {DEMO1_PLATFORM.subscriptions.map((subscription) => (
                <tr key={subscription.id}><td><strong>{subscription.institution}</strong></td><td>{subscription.plan}</td><td>{subscription.state}</td><td>{subscription.quota}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.helper}>{DEMO1_PLATFORM.note}</p>
      </Panel>
    </>
  );
}

export function Demo1DormantModulesSection() {
  return (
    <>
      <Header title="Modules" subtitle="Inactifs pour cet établissement" />
      <div className={styles.classGrid}>
        {DEMO1_DORMANT_MODULES.map((module) => (
          <article key={module.id} className={styles.classCard}>
            <span className={styles.status + " " + styles.pending}>Inactif</span>
            <h3>{module.label}</h3>
            <p>{module.preview}</p>
            <small>Module dormant, désactivé par défaut</small>
          </article>
        ))}
      </div>
    </>
  );
}

/** Boîte d'actions : décider, pas regarder. Simulation locale. */
export function Demo1ActionInboxSection({
  role,
  state,
  handlers,
}: {
  role: Demo1Role;
  state: Demo1ParityState;
  handlers: Demo1ParityHandlers;
}) {
  const pending = demo1ActionInboxForRole(role, state);
  const mine = DEMO1_ACTION_INBOX.filter((item) => item.handlerRole === role || role === "admin");
  const canAnnounce = role === "director" || role === "admin";
  return (
    <Panel title="À traiter" count={pending.length}>
      {mine.length === 0 ? (
        <EmptyState title="Rien à traiter" description="Aucune demande pour ce rôle." />
      ) : pending.length === 0 && state.announcements.length === 0 && !canAnnounce ? (
        <EmptyState title="Tout est traité" description="Aucune demande en attente." />
      ) : (
        <ul className={styles.rows}>
          {mine.map((item) => (
            <li key={item.id} className={styles.row}>
              <span className={styles.rowMain}>
                <strong>{item.label}{item.amountGnf ? " — " + gnf(item.amountGnf) : ""}</strong>
                <small>{item.requester} · {item.detail}</small>
              </span>
              {state.actionDecisions[item.id] ? (
                <StatusBadge label={demo1ActionStatus(item.id, state)} />
              ) : (
                <Decision
                  primaryLabel="Approuver"
                  onPrimary={() => handlers.onActionDecision(item.id, "approved")}
                  secondaryLabel="Refuser la demande"
                  onSecondary={() => handlers.onActionDecision(item.id, "rejected")}
                  menuLabel={"Plus d'actions pour " + item.label}
                />
              )}
            </li>
          ))}
          {canAnnounce ? (
            <li className={styles.row}>
              <span className={styles.rowMain}><strong>Annonce à toute l’école</strong></span>
              <Button size="sm" variant="secondary" onClick={() => handlers.onAnnouncement("Annonce publiée à toute l’école (simulation locale)")}>Publier</Button>
            </li>
          ) : null}
          {state.announcements.map((announcement, index) => (
            <li key={index} className={styles.row}>
              <span className={styles.rowMain}><strong>{announcement}</strong></span>
              <span className={styles.status + " " + styles.present}>Publiée</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
