"use client";

/**
 * Demo 1 parity sections: browser-local, fictional previews of the modules
 * merged in PRs #465-#530. No network request, no real data, no payment and
 * no message is ever sent from here; every action is a labeled local
 * simulation kept in this browser only.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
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

function Header({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return (
    <div className={styles.sectionTitle}>
      <div>
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h1>{title}</h1>
        <p className={styles.sectionDescription}>{description}</p>
      </div>
    </div>
  );
}

function Panel({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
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

/** Finance parity blocks rendered inside the existing Comptabilité section. */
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
  return (
    <>
      <Panel title="Clôture de journée" subtitle="Espèces comptées contre espèces attendues, écart explicite (simulation locale).">
        <div className={styles.activityList}>
          <div>
            <strong>{state.cashClosure ?? "Journée non clôturée (fictive)"}</strong>
            {canValidate && !state.cashClosure ? (
              <button type="button" onClick={() => handlers.onCashClosure()}>Clôturer la journée</button>
            ) : (
              <span className={styles.helper}>{canValidate ? "Clôture locale enregistrée" : "Clôture réservée à Comptabilité"}</span>
            )}
          </div>
        </div>
      </Panel>
      <Panel
        title="Validation comptable des paiements déclarés"
        subtitle={
          summary.pendingPayments +
          " paiement(s) fictif(s) en attente. La validation est une simulation locale : aucun encaissement réel."
        }
      >
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr><th>Élève</th><th>Motif</th><th>Moyen déclaré</th><th>Montant</th><th>Statut</th><th>Action locale simulée</th></tr>
            </thead>
            <tbody>
              {DEMO1_PENDING_PAYMENTS.map((payment) => {
                const status = demo1PendingPaymentStatus(payment.id, state);
                return (
                  <tr key={payment.id}>
                    <td><strong>{details ? payment.studentName : "Élève (détail réservé Comptabilité)"}</strong>{details ? <><br /><span className={styles.mono}>{payment.matricule} · {payment.reference}</span></> : null}</td>
                    <td>{payment.label}</td>
                    <td>{payment.method}</td>
                    <td>{gnf(payment.amountGnf)}</td>
                    <td><StatusBadge label={status} /></td>
                    <td>
                      {canValidate && status === "En attente de validation" ? (
                        <>
                          <button type="button" className={styles.textButton} onClick={() => handlers.onPaymentDecision(payment.id, "validated")}>Valider (simulation)</button>{" "}
                          <button type="button" className={styles.dangerLink} onClick={() => handlers.onPaymentDecision(payment.id, "rejected")}>Rejeter (simulation)</button>
                        </>
                      ) : (
                        <span className={styles.helper}>{canValidate ? "Décision locale enregistrée" : "Validation réservée à Comptabilité"}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Crédit étudiant — ledger immuable (aperçu)" subtitle="Écritures fictives non modifiables ; l’affectation automatique est simulée, aucun solde réel.">
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Élève</th><th>Écriture</th><th>Montant</th><th>Date fictive</th></tr></thead>
            <tbody>
              {DEMO1_CREDIT_LEDGER.map((entry) => (
                <tr key={entry.id}>
                  <td>{details ? entry.studentName : "Élève (détail réservé Comptabilité)"}</td>
                  <td>{entry.kind}</td>
                  <td>{entry.amountGnf < 0 ? "−" : "+"}{gnf(Math.abs(entry.amountGnf))}</td>
                  <td>{entry.date}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Barèmes versionnés, moyens de paiement et échéanciers" subtitle="Grilles fictives publiées par formation et année ; les obligations seraient générées depuis la grille publiée.">
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Formation</th><th>Année</th><th>Version</th><th>Total fictif</th><th>Tranches</th></tr></thead>
            <tbody>
              {DEMO1_FEE_SCALES.map((scale) => (
                <tr key={scale.id}><td><strong>{scale.program}</strong></td><td>{scale.year}</td><td>{scale.version}</td><td>{gnf(scale.totalGnf)}</td><td>{scale.installments}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={styles.activityList}>
          {DEMO1_PAYMENT_METHODS.map((method) => (
            <div key={method.id}>
              <strong>{method.label}</strong>
              <span>{method.active ? "Actif dans la démo" : "Désactivé dans la démo — réactivation possible côté Comptabilité"}</span>
            </div>
          ))}
          {DEMO1_SCHEDULE_EXAMPLE.map((installment) => (
            <div key={installment.label}>
              <strong>{installment.label} — {gnf(installment.amountGnf)}</strong>
              <span>Échéance fictive {installment.due} · {installment.status}</span>
            </div>
          ))}
          {DEMO1_OVERDUE_ALERTS.map((alert) => (
            <div key={alert.id}>
              <strong>{alert.label} — {gnf(alert.amountGnf)}</strong>
              <span>{alert.action}. Aucun message n’est envoyé depuis la démo.</span>
            </div>
          ))}
        </div>
      </Panel>

      <Panel
        title="Bourses, réductions et exonérations"
        subtitle="Décision Direction seule, justificatifs en historique immuable. Simulation locale, aucun avoir réel."
      >
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Élève</th><th>Demande</th><th>Montant fictif</th><th>Justificatif</th><th>Statut</th><th>Action locale simulée</th></tr></thead>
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
                    <td>
                      {canDecide && status.startsWith("En attente") ? (
                        <>
                          <button type="button" className={styles.textButton} onClick={() => handlers.onScholarshipDecision(request.id, "approved")}>Approuver (simulation)</button>{" "}
                          <button type="button" className={styles.dangerLink} onClick={() => handlers.onScholarshipDecision(request.id, "refused")}>Refuser (simulation)</button>
                        </>
                      ) : (
                        <span className={styles.helper}>{canDecide ? "Décision locale enregistrée" : "Décision réservée à la Direction"}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
  return (
    <>
      <Header
        eyebrow="ADMISSIONS · DONNÉES FICTIVES"
        title="Admissions"
        description="Catalogue public, portail candidat et attestations en aperçu local. Aucune candidature réelle n’est reçue et aucun document officiel n’est émis."
      />
      <Panel title="Candidat qui agit" subtitle="Compléter son dossier, déclarer les frais, prendre rendez-vous (simulation locale).">
        <div className={styles.activityList}>
          {["Compléter mon dossier fictif", "Déclarer les frais de dossier fictifs", "Prendre rendez-vous d’entretien fictif"].map((label) => (
            <div key={label}>
              <strong>{label}</strong>
              <button type="button" onClick={() => handlers.onCandidateAction(label + " — en attente (simulation locale)")}>Envoyer</button>
            </div>
          ))}
          {state.candidateActions.map((action, index) => (
            <div key={index}><strong>{action}</strong><span>Routé vers admissions ou comptabilité</span></div>
          ))}
        </div>
      </Panel>
      <Panel title="Catalogue public des formations" subtitle="Publication contrôlée : seuls les programmes publiés sont visibles des candidats.">
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Formation</th><th>Niveau</th><th>Publication</th><th>Capacité</th></tr></thead>
            <tbody>
              {DEMO1_CATALOGUE.map((program) => (
                <tr key={program.id}>
                  <td><strong>{program.program}</strong></td>
                  <td>{program.level}</td>
                  <td><span className={styles.status + " " + (program.published ? styles.present : styles.pending)}>{program.published ? "Publiée" : "Brouillon"}</span></td>
                  <td>{program.seats}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Portail candidat — dossiers fictifs" subtitle="Références non prédictibles, pièces contrôlées, délai de pièces complémentaires. Décisions simulées localement.">
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Candidat</th><th>Référence</th><th>Formation</th><th>Pièces</th><th>Statut</th><th>Action locale simulée</th></tr></thead>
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
                    <td>
                      {canDecide && !decided ? (
                        <>
                          <button type="button" className={styles.textButton} onClick={() => handlers.onCandidateDecision(candidate.id, "admitted")}>Admettre (simulation)</button>{" "}
                          <button type="button" className={styles.textButton} onClick={() => handlers.onCandidateDecision(candidate.id, "waitlisted")}>Liste d’attente (simulation)</button>
                        </>
                      ) : (
                        <span className={styles.helper}>{canDecide ? "Décision locale enregistrée" : "Décision réservée Direction / Scolarité"}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Attestations et documents officiels vérifiables" subtitle="Aperçu du registre de documents : références fictives, QR de vérification simulé, aucun PDF réel généré.">
        <div className={styles.activityList}>
          {DEMO1_OFFICIAL_DOCUMENTS.map((document) => (
            <div key={document.id}>
              <strong>{document.label}</strong>
              <span>Référence {document.reference} · {document.verification}</span>
            </div>
          ))}
        </div>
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
      <Header
        eyebrow="SCOLARITÉ · DONNÉES FICTIVES"
        title="Scolarité"
        description="Cycle de vie des inscriptions, grille de notes, délibération et progression en aperçu local. Aucune note ni décision réelle n’est enregistrée."
      />
      <Panel title="Traiter, pas seulement consulter" subtitle="File de demandes fictives routées vers la scolarité (simulation locale).">
        <div className={styles.activityList}>
          {["Traiter la prochaine attestation", "Générer une carte QR fictive", "Ouvrir les inscriptions (fictif)", "Publier l’emploi du temps (fictif)"].map((label) => (
            <div key={label}>
              <strong>{label}</strong>
              <button type="button" onClick={() => handlers.onScolariteAction(label + " — fait (simulation locale)")}>Faire</button>
            </div>
          ))}
          {state.scolariteActions.map((action, index) => (
            <div key={index}><strong>{action}</strong><span>Journal fictif</span></div>
          ))}
        </div>
      </Panel>
      <Panel title="Inscriptions — cycle de vie historisé" subtitle="Transitions fictives : candidature, admission, inscription, réinscription.">
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Élève</th><th>Formation</th><th>État</th><th>Historique simulé</th></tr></thead>
            <tbody>
              {DEMO1_ENROLLMENTS.map((enrollment) => (
                <tr key={enrollment.id}>
                  <td><strong>{enrollment.studentName}</strong></td>
                  <td>{enrollment.program}</td>
                  <td>{enrollment.state}</td>
                  <td>{enrollment.history}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Grille de saisie des notes" subtitle="États explicites : une présence sans note ne devient jamais un zéro. Saisie locale simulée uniquement.">
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Élève</th><th>Cours</th><th>État</th><th>Note</th><th>Saisie locale simulée</th></tr></thead>
            <tbody>
              {DEMO1_GRADE_ROWS.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.studentName}</strong></td>
                  <td>{row.course}</td>
                  <td>{row.state}</td>
                  <td>{demo1GradeDisplay(row.id, state)}</td>
                  <td>
                    {canEnterGrades ? (
                      <form
                        onSubmit={(event: FormEvent<HTMLFormElement>) => {
                          event.preventDefault();
                          const value = (drafts[row.id] ?? "").trim();
                          if (value) handlers.onGradeEntry(row.id, value);
                        }}
                      >
                        <input
                          aria-label={"Note simulée pour " + row.studentName}
                          inputMode="decimal"
                          placeholder="ex. 12,5"
                          value={drafts[row.id] ?? ""}
                          onChange={(event) => setDrafts((current) => ({ ...current, [row.id]: event.target.value }))}
                        />{" "}
                        <button type="submit" className={styles.textButton}>Enregistrer (simulation)</button>
                      </form>
                    ) : (
                      <span className={styles.helper}>Saisie réservée Enseignant / Scolarité</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title={"Délibération — " + DEMO1_DELIBERATION.cohort} subtitle={DEMO1_DELIBERATION.rulesSnapshot + ". Propositions fictives, décision humaine toujours requise."}>
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Élève</th><th>Moyenne fictive</th><th>Proposition de progression</th></tr></thead>
            <tbody>
              {DEMO1_DELIBERATION.rows.map((row) => (
                <tr key={row.studentName}><td><strong>{row.studentName}</strong></td><td>{row.average} / 20</td><td>{row.proposal}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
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
  const sessions = DEMO1_SESSIONS.filter((session) => assignedCourseNames.includes(session.course));
  const logbook = DEMO1_LOGBOOK.filter((log) => assignedCourseNames.includes(log.course));
  const canWrite = demo1CanPerform(role, "logbook_write");
  return (
    <>
      <Header
        eyebrow="ESPACE ENSEIGNANT · DONNÉES FICTIVES"
        title="Mes séances & cahier de texte"
        description="Séances datées à récurrence bornée et cahier de texte historisé, limités aux cours affectés à ce profil. Aucune écriture serveur."
      />
      <Panel title="Donner un devoir" subtitle="Devoir fictif pour un de mes groupes, avec date de rendu (simulation locale).">
        <div className={styles.activityList}>
          <div>
            <strong>Exercices chapitre 4 — rendu fictif dans 7 jours</strong>
            {canWrite ? (
              <button type="button" onClick={() => handlers.onHomework("Devoir fictif publié à mon groupe (simulation locale)")}>Publier le devoir</button>
            ) : (
              <span className={styles.helper}>Réservé à l’enseignant du groupe</span>
            )}
          </div>
          {state.homework.map((item, index) => (
            <div key={index}><strong>{item}</strong><span>Visible par le groupe</span></div>
          ))}
        </div>
      </Panel>
      <Panel title="Séances programmées" subtitle="Conflits de salle et d’horaire contrôlés côté serveur dans l’app réelle ; aperçu fictif ici.">
        {sessions.length ? (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th>Cours</th><th>Horaire</th><th>Salle</th><th>Récurrence</th><th>Conflit</th></tr></thead>
              <tbody>
                {sessions.map((session) => (
                  <tr key={session.id}><td><strong>{session.course}</strong></td><td>{session.when}</td><td>{session.room}</td><td>{session.recurrence}</td><td>{session.conflict}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={styles.emptyState}>Aucune séance fictive pour les cours affectés à ce profil.</p>
        )}
      </Panel>
      <Panel title="Cahier de texte" subtitle="Entrées fictives historisées. L’ajout ci-dessous reste dans ce navigateur.">
        <div className={styles.activityList}>
          {logbook.map((log) => (
            <div key={log.id}><strong>{log.course} — {log.date}</strong><span>{log.entry}</span></div>
          ))}
          {state.sessionLogEntries.map((logEntry, index) => (
            <div key={index}><strong>Entrée locale simulée</strong><span>{logEntry}</span></div>
          ))}
        </div>
        {canWrite ? (
          <form
            className={styles.formPanel}
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              const value = entry.trim();
              if (!value) return;
              handlers.onLogbookEntry(value);
              setEntry("");
            }}
          >
            <div className={styles.formHeading}><h2>Ajouter une entrée (simulation locale)</h2><p>Aucun cahier de texte réel n’est modifié.</p></div>
            <label>Contenu de la séance<input value={entry} onChange={(event) => setEntry(event.target.value)} maxLength={160} placeholder="Ex. Chapitre 4 — exercices corrigés" required /></label>
            <button type="submit" className={styles.primaryButton}>Ajouter localement</button>
          </form>
        ) : null}
      </Panel>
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
      <Header
        eyebrow="PORTAIL ÉTUDIANT · APERÇU FICTIF"
        title="Portail Étudiant (aperçu)"
        description="Ce que verrait un élève fictif dans son espace personnel. Aperçu de démonstration : aucun compte élève n’est connecté."
      />
      <div className={styles.metricsCompact}>
        <article className={styles.metric}><span>Élève fictif</span><strong>{portal.studentName}</strong><small>{portal.matricule} · {portal.program}</small></article>
        <article className={styles.metric}><span>Présence</span><strong>{portal.attendanceRate}</strong><small>Registre fictif</small></article>
        <article className={styles.metric}><span>Solde restant fictif</span><strong>{gnf(portal.balanceGnf)}</strong><small>{portal.nextDue}</small></article>
      </div>
      <Panel title="Agir, pas seulement regarder" subtitle="Demandes fictives routées vers la scolarité ou la comptabilité (simulation locale).">
        <div className={styles.activityList}>
          {["Demander une attestation", "Justifier une absence", "Déclarer un paiement", "Contester une note", "Prendre rendez-vous avec la scolarité"].map((label) => (
            <div key={label}>
              <strong>{label}</strong>
              <button type="button" onClick={() => handlers.onStudentRequest(label + " — en attente de traitement (simulation locale)")}>
                Envoyer la demande
              </button>
            </div>
          ))}
          {state.studentRequests.map((request, index) => (
            <div key={index}><strong>{request}</strong><span>Visible dans la boîte d’actions du rôle traitant</span></div>
          ))}
        </div>
      </Panel>
      <Panel title="Mes notes publiées" subtitle="Seules les notes publiées par la scolarité sont visibles de l’élève.">
        <div className={styles.activityList}>
          {portal.grades.map((grade) => (
            <div key={grade.course}><strong>{grade.course}</strong><span>{grade.score}</span></div>
          ))}
          {portal.documents.map((document) => (
            <div key={document}><strong>{document}</strong><span>Document de démonstration, sans valeur officielle</span></div>
          ))}
        </div>
      </Panel>
    </>
  );
}

export function Demo1ReportingSection({ role }: { role: Demo1Role }) {
  const kpis = role === "accountant"
    ? DEMO1_KPIS.filter((kpi) => kpi.scope === "Comptabilité")
    : DEMO1_KPIS;
  return (
    <>
      <Header
        eyebrow="REPORTING · DONNÉES FICTIVES"
        title="Reporting KPI"
        description="Indicateurs calculés avec fraîcheur affichée. Les exports PDF/CSV de l’app réelle sont journalisés ; aucun export n’est généré depuis la démo."
      />
      <div className={styles.metrics}>
        {kpis.map((kpi) => (
          <article key={kpi.id} className={styles.metric}>
            <span>{kpi.label}</span>
            <strong>{kpi.value}</strong>
            <small>{kpi.freshness} · périmètre {kpi.scope}</small>
          </article>
        ))}
      </div>
      <p className={styles.helper}>Dictionnaire KPI par rôle : chaque indicateur déclare son périmètre et sa fraîcheur. Chiffres entièrement fictifs.</p>
    </>
  );
}

export function Demo1PlatformSection() {
  return (
    <>
      <Header
        eyebrow="PLATEFORME SAAS · DÉMONSTRATION"
        title="Plateforme SaaS (démonstration)"
        description="Aperçu opérateur fictif : plans, abonnements et quotas. Aucun abonnement, aucune facture et aucun provisionnement réels."
      />
      <Panel title="Catalogue plans et modules" subtitle="Dépendances et versions de modules ; prix non décidés, affichés comme tels.">
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Plan fictif</th><th>Modules</th><th>Prix</th></tr></thead>
            <tbody>
              {DEMO1_PLATFORM.plans.map((plan) => (
                <tr key={plan.id}><td><strong>{plan.name}</strong></td><td>{plan.modules}</td><td>{plan.price}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Abonnements et provisionnement" subtitle="Cycle de vie tracé, quotas mesurés côté serveur, onboarding idempotent — aperçu fictif.">
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Établissement fictif</th><th>Plan</th><th>État</th><th>Quota</th></tr></thead>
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
      <Header
        eyebrow="MODULES DORMANTS · DÉSACTIVÉS PAR DÉFAUT"
        title="Modules dormants"
        description="Aperçus synthétiques des modules livrés mais désactivés par défaut. Ils ne sont pas actifs pour cet établissement fictif et n’envoient rien."
      />
      <div className={styles.classGrid}>
        {DEMO1_DORMANT_MODULES.map((module) => (
          <article key={module.id} className={styles.classCard}>
            <span>Module dormant, désactivé par défaut</span>
            <h3>{module.label}</h3>
            <p>{module.preview}</p>
            <small>Activation = décision d’abonnement et de l’établissement, hors démo.</small>
          </article>
        ))}
      </div>
    </>
  );
}

/** Boîte d'actions (#533) : décider au lieu de regarder, simulation locale. */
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
  return (
    <Panel
      title="Boîte d'actions"
      subtitle={
        pending.length > 0
          ? pending.length + " demande(s) fictive(s) attendent votre décision."
          : "Aucune demande fictive en attente pour ce rôle."
      }
    >
      {mine.length === 0 ? (
        <EmptyState title="Rien à traiter" description="Ce rôle n’a pas de file de traitement dans la démo." />
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Demande</th><th>Demandeur</th><th>Détail</th><th>Statut</th><th>Action</th></tr></thead>
            <tbody>
              {mine.map((item) => (
                <tr key={item.id}>
                  <td><strong>{item.label}</strong>{item.amountGnf ? " — " + gnf(item.amountGnf) : ""}</td>
                  <td>{item.requester}</td>
                  <td>{item.detail}</td>
                  <td><StatusBadge label={demo1ActionStatus(item.id, state)} /></td>
                  <td>
                    {!state.actionDecisions[item.id] && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <Button size="sm" onClick={() => handlers.onActionDecision(item.id, "approved")}>Approuver</Button>
                        <ActionMenu
                          label={"Plus d'actions pour " + item.label}
                          items={[{ label: "Refuser la demande", danger: true, onSelect: () => handlers.onActionDecision(item.id, "rejected") }]}
                        />
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className={styles.helper}>Simulation locale : aucune décision réelle, aucune notification envoyée.</p>
      {(role === "director" || role === "admin") && (
        <div className={styles.activityList}>
          <div>
            <strong>Publier une annonce école (fictive)</strong>
            <button type="button" onClick={() => handlers.onAnnouncement("Annonce fictive publiée à toute l’école (simulation locale)")}>
              Publier
            </button>
          </div>
          {state.announcements.map((announcement, index) => (
            <div key={index}><strong>{announcement}</strong><span>Visible par le personnel</span></div>
          ))}
        </div>
      )}
    </Panel>
  );
}
