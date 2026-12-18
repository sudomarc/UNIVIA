/**
 * Demo 1 parity fixtures: fictional, browser-local previews of the modules
 * merged in PRs #465-#530. Nothing here reads or writes a backend; every
 * amount, person and institution below is invented for demonstration.
 */

export type Demo1PaymentDecision = "validated" | "rejected";
export type Demo1ScholarshipDecision = "approved" | "refused";
export type Demo1CandidateDecision = "admitted" | "waitlisted";

export type Demo1ActionDecision = "approved" | "rejected" | "completed";

export type Demo1ParityState = {
  actionDecisions: Record<string, Demo1ActionDecision>;
  studentRequests: string[];
  announcements: string[];
  scolariteActions: string[];
  cashClosure: string | null;
  homework: string[];
  candidateActions: string[];
  paymentDecisions: Record<string, Demo1PaymentDecision>;
  scholarshipDecisions: Record<string, Demo1ScholarshipDecision>;
  candidateDecisions: Record<string, Demo1CandidateDecision>;
  gradeEntries: Record<string, string>;
  sessionLogEntries: string[];
};

export const DEMO1_PARITY_STORAGE_KEY = "univia-demo1-parity-v1";

export const DEMO1_PARITY_INITIAL_STATE: Demo1ParityState = {
  actionDecisions: {},
  studentRequests: [],
  announcements: [],
  scolariteActions: [],
  cashClosure: null,
  homework: [],
  candidateActions: [],
  paymentDecisions: {},
  scholarshipDecisions: {},
  candidateDecisions: {},
  gradeEntries: {},
  sessionLogEntries: [],
};

export type Demo1PendingPayment = {
  id: string;
  studentName: string;
  matricule: string;
  label: string;
  method: string;
  amountGnf: number;
  declaredAt: string;
  reference: string;
};

/** Payments declared by students, waiting for accounting validation (#468, #508). */
export const DEMO1_PENDING_PAYMENTS: Demo1PendingPayment[] = [
  { id: "demo1-pending-001", studentName: "Kadiatou Camara", matricule: "D1-26-008", label: "Scolarité — tranche 2", method: "Orange Money (déclaré)", amountGnf: 500_000, declaredAt: "2026-12-15", reference: "DEMO-OM-1042" },
  { id: "demo1-pending-002", studentName: "Mohamed Keita", matricule: "D1-26-009", label: "Scolarité — tranche 1", method: "Virement (déclaré)", amountGnf: 1_200_000, declaredAt: "2026-12-15", reference: "DEMO-VIR-087" },
  { id: "demo1-pending-003", studentName: "Hawa Sylla", matricule: "D1-26-010", label: "Frais d’examen", method: "Espèces caisse", amountGnf: 150_000, declaredAt: "2026-12-16", reference: "DEMO-CAI-231" },
];

/** Immutable student-credit ledger preview (#469). Entries never change. */
export const DEMO1_CREDIT_LEDGER = [
  { id: "demo1-credit-001", studentName: "Mamadou Diallo", matricule: "D1-26-001", kind: "Trop-perçu converti en crédit", amountGnf: 250_000, date: "2026-12-02" },
  { id: "demo1-credit-002", studentName: "Mamadou Diallo", matricule: "D1-26-001", kind: "Affectation automatique — tranche 2", amountGnf: -250_000, date: "2026-12-05" },
  { id: "demo1-credit-003", studentName: "Aïssatou Bah", matricule: "D1-26-002", kind: "Avoir bourse partielle", amountGnf: 300_000, date: "2026-12-09" },
] as const;

/** Versioned fee scales by program and year (#470, #515). */
export const DEMO1_FEE_SCALES = [
  { id: "demo1-scale-gestion-l1", program: "Licence 1 Gestion", year: "2026-2027", version: "v2 publiée", totalGnf: 2_500_000, installments: 3 },
  { id: "demo1-scale-droit-l1", program: "Licence 1 Droit", year: "2026-2027", version: "v1 publiée", totalGnf: 2_250_000, installments: 3 },
  { id: "demo1-scale-finance-m1", program: "Master 1 Finance", year: "2026-2027", version: "v3 publiée", totalGnf: 4_500_000, installments: 4 },
] as const;

/** Configurable payment methods and schedules (#471, #516). */
export const DEMO1_PAYMENT_METHODS = [
  { id: "demo1-method-cash", label: "Espèces à la caisse", active: true },
  { id: "demo1-method-om", label: "Orange Money (déclaration + validation)", active: true },
  { id: "demo1-method-transfer", label: "Virement bancaire (déclaration + validation)", active: true },
  { id: "demo1-method-card", label: "Carte bancaire", active: false },
] as const;

export const DEMO1_SCHEDULE_EXAMPLE = [
  { label: "Tranche 1 — inscription", due: "2026-10-15", amountGnf: 1_000_000, status: "Réglée" },
  { label: "Tranche 2", due: "2026-12-20", amountGnf: 750_000, status: "À venir" },
  { label: "Tranche 3", due: "2027-02-20", amountGnf: 750_000, status: "À venir" },
] as const;

/** Scholarships/reductions decided by Direction only (#472, #517). */
export const DEMO1_SCHOLARSHIP_REQUESTS = [
  { id: "demo1-scholarship-001", studentName: "Nènè Camara", matricule: "D1-26-012", kind: "Réduction sociale 30 %", amountGnf: 750_000, evidence: "Justificatif fictif joint" },
  { id: "demo1-scholarship-002", studentName: "Boubacar Barry", matricule: "D1-26-011", kind: "Exonération frais d’inscription", amountGnf: 250_000, evidence: "Justificatif fictif joint" },
] as const;

/** Overdue alerts without automatic sanction (#475, #526). */
export const DEMO1_OVERDUE_ALERTS = [
  { id: "demo1-overdue-001", studentName: "Ousmane Barry", matricule: "D1-26-007", label: "Tranche 2 en retard de 6 jours", amountGnf: 750_000, action: "Rappel simulé — aucune sanction automatique" },
] as const;

/** Enrollment lifecycle preview (#476, #509). */
export const DEMO1_ENROLLMENTS = [
  { id: "demo1-enrollment-001", studentName: "Ibrahima Camara", program: "Licence 1 Gestion", state: "Dossier à compléter", history: "Candidature → Admission → Inscription en cours" },
  { id: "demo1-enrollment-002", studentName: "Fatoumata Barry", program: "Licence 1 Droit", state: "Inscrite", history: "Candidature → Admission → Inscription validée" },
  { id: "demo1-enrollment-003", studentName: "Alpha Condé", program: "Master 1 Finance", state: "Réinscription", history: "L3 validée → Proposition de progression → Réinscription" },
] as const;

/** Grade states: present-without-score never becomes zero (#480, #510). */
export const DEMO1_GRADE_ROWS = [
  { id: "demo1-grade-001", studentName: "Mamadou Diallo", course: "Comptabilité générale", state: "Saisie", score: "14,5 / 20" },
  { id: "demo1-grade-002", studentName: "Kadiatou Camara", course: "Comptabilité générale", state: "Présente, note en attente", score: "— (jamais convertie en zéro)" },
  { id: "demo1-grade-003", studentName: "Ibrahima Camara", course: "Introduction à l’économie", state: "Absent justifié", score: "—" },
  { id: "demo1-grade-004", studentName: "Nènè Camara", course: "Comptabilité générale", state: "Validée par la scolarité", score: "16 / 20" },
] as const;

/** Deliberation snapshot and progression proposals (#481, #482, #511). */
export const DEMO1_DELIBERATION = {
  cohort: "Licence 1 Gestion — semestre 1 (fictif)",
  rulesSnapshot: "Règles figées au 2026-12-10 : moyenne ≥ 10, aucune UE < 7",
  rows: [
    { studentName: "Mamadou Diallo", average: "13,2", proposal: "Admis — progression L2 proposée" },
    { studentName: "Kadiatou Camara", average: "11,8", proposal: "Admise — progression L2 proposée" },
    { studentName: "Ibrahima Camara", average: "8,9", proposal: "Ajourné — redoublement proposé, décision humaine" },
  ],
} as const;

/** Public catalogue and candidate portal preview (#477, #478, #514, #520). */
export const DEMO1_CATALOGUE = [
  { id: "demo1-catalogue-gestion", program: "Licence Gestion", level: "Licence 1 à 3", published: true, seats: "Places fictives : 120" },
  { id: "demo1-catalogue-droit", program: "Licence Droit", level: "Licence 1 à 3", published: true, seats: "Places fictives : 90" },
  { id: "demo1-catalogue-finance", program: "Master Finance", level: "Master 1 à 2", published: false, seats: "Brouillon non publié" },
] as const;

export const DEMO1_CANDIDATES = [
  { id: "demo1-candidate-001", name: "Candidate fictive A", reference: "CAND-DEMO-7F3K", program: "Licence Gestion", documents: "Bac + pièce d’identité reçus", state: "Dossier complet" },
  { id: "demo1-candidate-002", name: "Candidat fictif B", reference: "CAND-DEMO-9Q2M", program: "Licence Droit", documents: "Relevé manquant — délai de pièces en cours", state: "Pièces complémentaires attendues" },
] as const;

/** Admission attestation and verifiable official documents (#473, #474). */
export const DEMO1_OFFICIAL_DOCUMENTS = [
  { id: "demo1-doc-001", label: "Attestation d’admission (PDF fictif)", reference: "ATT-DEMO-2026-001", verification: "QR de vérification simulé" },
  { id: "demo1-doc-002", label: "Certificat de scolarité (fictif)", reference: "CERT-DEMO-2026-014", verification: "Registre de documents simulé" },
] as const;

/** Dated sessions, bounded recurrence and teacher logbook (#493, #513, #524, #528). */
export const DEMO1_SESSIONS = [
  { id: "demo1-session-001", course: "Comptabilité générale", when: "Lundi 08:00–10:00", room: "A-201", recurrence: "Hebdomadaire, 12 séances bornées", conflict: "Aucun conflit" },
  { id: "demo1-session-002", course: "Introduction à l’économie", when: "Mardi 10:00–12:00", room: "A-202", recurrence: "Hebdomadaire, 12 séances bornées", conflict: "Aucun conflit" },
] as const;

export const DEMO1_LOGBOOK = [
  { id: "demo1-log-001", course: "Comptabilité générale", entry: "Chapitre 3 — le bilan, exercices 1 à 4", date: "2026-12-15" },
  { id: "demo1-log-002", course: "Introduction à l’économie", entry: "Offre et demande, étude de cas marché de Madina (fictif)", date: "2026-12-16" },
] as const;

/** Student portal preview (#485, #512): one fictional student's own view. */
export const DEMO1_STUDENT_PORTAL = {
  studentName: "Mamadou Diallo",
  matricule: "D1-26-001",
  program: "Licence 1 Gestion",
  attendanceRate: "92 % (fictif)",
  balanceGnf: 500_000,
  nextDue: "Tranche 2 — 750 000 GNF avant le 2026-12-20 (fictif)",
  grades: [
    { course: "Comptabilité générale", score: "14,5 / 20 — publiée" },
    { course: "Introduction à l’économie", score: "En attente de publication" },
  ],
  documents: ["Carte QR fictive", "Certificat de scolarité fictif"],
} as const;

/** Reporting KPI dictionary preview (#494, #521). */
export const DEMO1_KPIS = [
  { id: "demo1-kpi-attendance", label: "Taux de présence du jour", value: "75 %", freshness: "Calculé à l’instant (fictif)", scope: "Établissement" },
  { id: "demo1-kpi-collection", label: "Taux de recouvrement tranche 1", value: "68 %", freshness: "Données fictives du 2026-12-16", scope: "Comptabilité" },
  { id: "demo1-kpi-enrollment", label: "Inscriptions validées", value: "10 / 12", freshness: "Données fictives du 2026-12-16", scope: "Scolarité" },
  { id: "demo1-kpi-overdue", label: "Échéances en retard", value: "1 dossier", freshness: "Alerte sans sanction automatique", scope: "Comptabilité" },
] as const;

/** Platform SaaS preview (#487-#491, #525, #529): operator view, demonstration only. */
export const DEMO1_PLATFORM = {
  plans: [
    { id: "demo1-plan-pilot", name: "Pilote", modules: "QR, présences, direction", price: "Prix non décidé (décision Patrick #208)" },
    { id: "demo1-plan-complete", name: "Complet", modules: "Pilote + scolarité, comptabilité, admissions", price: "Prix non décidé (décision Patrick #208)" },
  ],
  subscriptions: [
    { id: "demo1-sub-001", institution: "Établissement fictif Demo 1", plan: "Complet (démonstration)", state: "Actif — cycle de vie tracé", quota: "Élèves fictifs 12 / quota mesuré serveur" },
    { id: "demo1-sub-002", institution: "Institut fictif B", plan: "Pilote (démonstration)", state: "Provisionnement en cours — idempotent", quota: "Onboarding journalisé" },
  ],
  note: "Vue opérateur plateforme de démonstration. Dans l’app réelle, le Super Admin plateforme est distinct des rôles scolaires ; aucun établissement ne peut s’activer seul un abonnement, déclarer sa consommation ou se déclarer payé.",
} as const;

/** Dormant modules, disabled by default (#486, #495-#503, #527, #530). */
export const DEMO1_DORMANT_MODULES = [
  { id: "guardian", label: "Portail parent / tuteur", preview: "Justifier une absence, déclarer un paiement, autoriser une sortie, écrire à l’école — désactivé tant que l’école ne l’active pas, consentement et lien validé exigés." },
  { id: "multi-campus", label: "Multi-campus", preview: "Délégations locales et transferts tracés, modèle dormant." },
  { id: "library", label: "Bibliothèque", preview: "Prêts et licences, module dormant." },
  { id: "campus-services", label: "Services de campus", preview: "Résidence, transport, restauration à capacité bornée, dormant." },
  { id: "inventory", label: "Inventaire & maintenance", preview: "Équipements et réservations, dormant." },
  { id: "career", label: "Stages, mémoires & alumni", preview: "Suivi carrière dormant." },
  { id: "advising", label: "Réussite étudiante", preview: "Signaux explicables seulement, interventions dormantes." },
  { id: "partner-api", label: "API partenaires & webhooks", preview: "Clés scopées et webhooks signés dormants, aucun envoi sortant." },
  { id: "hr", label: "RH & paie", preview: "Contrats historisés et périodes immuables, activation à décider." },
  { id: "import", label: "Import CSV / XLSX", preview: "Dry-run journalisé sans écriture métier, aperçu seulement." },
] as const;

export function demo1PendingPaymentStatus(
  paymentId: string,
  state: Demo1ParityState,
): "En attente de validation" | "Validé (simulation locale)" | "Rejeté (simulation locale)" {
  const decision = state.paymentDecisions[paymentId];
  if (decision === "validated") return "Validé (simulation locale)";
  if (decision === "rejected") return "Rejeté (simulation locale)";
  return "En attente de validation";
}

export function demo1ScholarshipStatus(
  requestId: string,
  state: Demo1ParityState,
): "En attente — décision Direction" | "Approuvée (simulation locale)" | "Refusée (simulation locale)" {
  const decision = state.scholarshipDecisions[requestId];
  if (decision === "approved") return "Approuvée (simulation locale)";
  if (decision === "refused") return "Refusée (simulation locale)";
  return "En attente — décision Direction";
}

export function demo1CandidateStatus(
  candidateId: string,
  state: Demo1ParityState,
): string {
  const decision = state.candidateDecisions[candidateId];
  if (decision === "admitted") return "Admis (simulation locale) — attestation fictive générable";
  if (decision === "waitlisted") return "Liste d’attente (simulation locale)";
  return DEMO1_CANDIDATES.find((candidate) => candidate.id === candidateId)?.state ?? "En cours";
}

/** A present-without-score grade stays pending; it is never coerced to zero. */
export function demo1GradeDisplay(rowId: string, state: Demo1ParityState): string {
  const entered = state.gradeEntries[rowId]?.trim();
  if (entered) return entered + " / 20 (saisie locale simulée)";
  return DEMO1_GRADE_ROWS.find((row) => row.id === rowId)?.score ?? "—";
}

export function demo1ParitySummary(state: Demo1ParityState) {
  return {
    pendingPayments: DEMO1_PENDING_PAYMENTS.filter(
      (payment) => !state.paymentDecisions[payment.id],
    ).length,
    pendingScholarships: DEMO1_SCHOLARSHIP_REQUESTS.filter(
      (request) => !state.scholarshipDecisions[request.id],
    ).length,
    pendingCandidates: DEMO1_CANDIDATES.filter(
      (candidate) => !state.candidateDecisions[candidate.id],
    ).length,
    dormantModules: DEMO1_DORMANT_MODULES.length,
  };
}

/** Boîte d'actions par rôle (#533) : demandes fictives routées vers le rôle traitant. */
export const DEMO1_ACTION_INBOX = [
  { id: "demo1-action-001", handlerRole: "registrar", requester: "Mamadou Diallo (étudiant fictif)", label: "Demande d'attestation", detail: "Attestation de scolarité pour stage fictif", amountGnf: null },
  { id: "demo1-action-002", handlerRole: "registrar", requester: "Kadiatou Camara (étudiante fictive)", label: "Justificatif d'absence", detail: "Absence du 2026-12-16, pièce fictive jointe", amountGnf: null },
  { id: "demo1-action-003", handlerRole: "accountant", requester: "Mohamed Keita (étudiant fictif)", label: "Paiement déclaré", detail: "Tranche 1 déclarée, reçu fictif joint", amountGnf: 1_200_000 },
  { id: "demo1-action-004", handlerRole: "director", requester: "Comptabilité (fictive)", label: "Remise de frais à approuver", detail: "Réduction sociale proposée, justificatif fictif", amountGnf: 750_000 },
  { id: "demo1-action-005", handlerRole: "director", requester: "Enseignant fictif", label: "Demande de congé", detail: "Deux jours, remplacement proposé", amountGnf: null },
  { id: "demo1-action-006", handlerRole: "registrar", requester: "Enseignant fictif", label: "Changement de salle", detail: "Séance du jeudi, salle trop petite", amountGnf: null },
] as const;

export function demo1ActionInboxForRole(role: string, state: Demo1ParityState) {
  return DEMO1_ACTION_INBOX.filter(
    (item) => (item.handlerRole === role || role === "admin") && !state.actionDecisions[item.id],
  );
}

export function demo1ActionStatus(itemId: string, state: Demo1ParityState): string {
  const decision = state.actionDecisions[itemId];
  if (decision === "approved") return "Approuvée (simulation locale)";
  if (decision === "rejected") return "Refusée avec motif (simulation locale)";
  if (decision === "completed") return "Traitée (simulation locale)";
  return "En attente de votre décision";
}
