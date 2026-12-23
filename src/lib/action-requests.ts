/**
 * Moteur demandes → traitement → approbation → notification (#533).
 *
 * Principe produit (Patrick, 2026-12-18) : chaque rôle ouvre UNIVIA sur
 * une boîte d'actions, pas sur un dashboard statique. Ce module est le
 * socle pur partagé par tous les rôles : catalogue des types de
 * demandes, routage vers le rôle traitant, machine à états, validation
 * des entrées et règles de décision. Aucune écriture ici : les routes
 * serveur appliquent ces règles puis écrivent en base (RLS tenant) et
 * émettent la notification via l'outbox existante (#221), sans envoi
 * réel.
 */
import type { SchoolRole } from "./school-permissions.ts";

export type ActorRole = SchoolRole | "student" | "candidate" | "guardian";

/**
 * Décision Patrick (2026-12-23, #595) : parents et élèves/étudiants
 * consultent uniquement sur le web (notes, informations de l'école,
 * paiements en attente). Aucune écriture métier de leur part : les
 * demandes se font au guichet, l'école saisit et agit. Le candidat
 * reste un cas à part non tranché (trou 8 de la matrice) : son
 * comportement ne change pas dans cette étape.
 */
export const READ_ONLY_ACTOR_ROLES: readonly ActorRole[] = ["student", "guardian"];
export const READ_ONLY_ERROR = "lecture_seule_etudiant_parent";

export function isReadOnlyActor(role: unknown): boolean {
  return role === "student" || role === "guardian";
}

export type ActionRequestStatus =
  | "pending"
  | "in_review"
  | "approved"
  | "rejected"
  | "completed"
  | "cancelled";

export type ActionRequestType =
  // Étudiant (#538) — fermé en lecture seule (2026-12-23) : types historiques, aucun demandeur web, guichet uniquement
  | "attestation"
  | "certificate"
  | "absence_justification"
  | "payment_declaration"
  | "grade_contestation"
  | "option_enrollment"
  | "appointment"
  // Enseignant (#537)
  | "room_change"
  | "schedule_change"
  | "student_alert"
  | "leave_request"
  // Vers la Direction (#534)
  | "scholarship_approval"
  | "fee_discount"
  | "expense_approval"
  | "deliberation_validation"
  // Candidat (#539)
  | "application_completion"
  | "candidate_appointment"
  | "application_fee_declaration"
  // Parent (#540) — fermé en lecture seule (2026-12-23) : types historiques dormants, aucun demandeur web
  | "guardian_absence_justification"
  | "guardian_payment_declaration"
  | "outing_authorization"
  | "guardian_message";

export type ActionRequestRule = {
  /** Rôles autorisés à créer ce type de demande. */
  requesters: readonly ActorRole[];
  /** Rôle qui traite la demande dans sa boîte d'actions. */
  handler: SchoolRole;
  /** Libellé français affiché dans les boîtes d'actions. */
  label: string;
  /** Un montant est attendu (déclaration, remise, dépense). */
  amountExpected?: boolean;
  /** Module dormant : refusé tant que l'école ne l'active pas. */
  dormant?: boolean;
};

export const ACTION_REQUEST_CATALOG: Record<ActionRequestType, ActionRequestRule> = {
  attestation: { requesters: [], handler: "registrar", label: "Demande d'attestation" },
  certificate: { requesters: [], handler: "registrar", label: "Demande de certificat" },
  absence_justification: { requesters: [], handler: "registrar", label: "Justificatif d'absence" },
  payment_declaration: { requesters: [], handler: "accountant", label: "Paiement déclaré", amountExpected: true },
  grade_contestation: { requesters: [], handler: "registrar", label: "Contestation de note" },
  option_enrollment: { requesters: [], handler: "registrar", label: "Inscription à une option" },
  appointment: { requesters: [], handler: "registrar", label: "Rendez-vous scolarité" },
  room_change: { requesters: ["teacher"], handler: "registrar", label: "Changement de salle" },
  schedule_change: { requesters: ["teacher"], handler: "registrar", label: "Changement d'horaire" },
  student_alert: { requesters: ["teacher"], handler: "registrar", label: "Signalement étudiant en difficulté" },
  leave_request: { requesters: ["teacher", "registrar", "accountant", "admissions"], handler: "director", label: "Demande de congé" },
  scholarship_approval: { requesters: ["registrar", "accountant"], handler: "director", label: "Bourse à approuver", amountExpected: true },
  fee_discount: { requesters: ["accountant", "registrar"], handler: "director", label: "Remise de frais à approuver", amountExpected: true },
  expense_approval: { requesters: ["accountant", "registrar", "admin"], handler: "director", label: "Dépense à approuver", amountExpected: true },
  deliberation_validation: { requesters: ["registrar"], handler: "director", label: "Délibérations à valider" },
  application_completion: { requesters: ["candidate"], handler: "admissions", label: "Dossier candidat complété" },
  candidate_appointment: { requesters: ["candidate"], handler: "admissions", label: "Rendez-vous candidat" },
  application_fee_declaration: { requesters: ["candidate"], handler: "accountant", label: "Frais de dossier déclarés", amountExpected: true },
  guardian_absence_justification: { requesters: [], handler: "registrar", label: "Justificatif d'absence (parent)", dormant: true },
  guardian_payment_declaration: { requesters: [], handler: "accountant", label: "Paiement déclaré (parent)", amountExpected: true, dormant: true },
  outing_authorization: { requesters: [], handler: "registrar", label: "Autorisation de sortie", dormant: true },
  guardian_message: { requesters: [], handler: "registrar", label: "Message parent à l'école", dormant: true },
};

export function isActionRequestType(value: unknown): value is ActionRequestType {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ACTION_REQUEST_CATALOG, value);
}

export type ActionRequestInput = {
  type: ActionRequestType;
  title: string;
  details: string;
  amountGnf: number | null;
  attachmentRef: string | null;
  idempotencyKey: string;
};

const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

/**
 * Valide une création de demande pour un rôle demandeur donné.
 * Les types dormants sont refusés sauf activation explicite par
 * l'école (`dormantEnabled`), jamais par défaut.
 */
export function checkActionRequestInput(
  body: Record<string, unknown>,
  requesterRole: ActorRole,
  options: { dormantEnabled?: boolean } = {}
): { ok: true; input: ActionRequestInput; handler: SchoolRole } | { ok: false; error: string; status: 400 | 403 } {
  if (isReadOnlyActor(requesterRole)) {
    return { ok: false, error: READ_ONLY_ERROR, status: 403 };
  }
  if (!isActionRequestType(body.type)) return { ok: false, error: "type_demande_invalide", status: 400 };
  const rule = ACTION_REQUEST_CATALOG[body.type];
  if (rule.dormant && !options.dormantEnabled) {
    return { ok: false, error: "module_dormant_desactive", status: 403 };
  }
  if (!rule.requesters.includes(requesterRole)) {
    return { ok: false, error: "demande_non_autorisee_pour_ce_role", status: 403 };
  }
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 3 || title.length > 160) return { ok: false, error: "titre_invalide", status: 400 };
  const details = typeof body.details === "string" ? body.details.trim() : "";
  if (details.length < 3 || details.length > 2000) return { ok: false, error: "details_invalides", status: 400 };
  let amountGnf: number | null = null;
  if (body.amount_gnf !== undefined && body.amount_gnf !== null) {
    if (typeof body.amount_gnf !== "number" || !Number.isFinite(body.amount_gnf) || body.amount_gnf <= 0 || body.amount_gnf > 1_000_000_000) {
      return { ok: false, error: "montant_invalide", status: 400 };
    }
    amountGnf = Math.round(body.amount_gnf);
  }
  if (rule.amountExpected && amountGnf === null) {
    return { ok: false, error: "montant_requis", status: 400 };
  }
  const attachmentRef = typeof body.attachment_ref === "string" && body.attachment_ref.trim()
    ? body.attachment_ref.trim()
    : null;
  if (attachmentRef && attachmentRef.length > 300) return { ok: false, error: "piece_jointe_invalide", status: 400 };
  const idempotencyKey = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
  if (!IDEMPOTENCY_PATTERN.test(idempotencyKey)) {
    return { ok: false, error: "cle_idempotence_invalide", status: 400 };
  }
  return {
    ok: true,
    handler: rule.handler,
    input: { type: body.type, title, details, amountGnf, attachmentRef, idempotencyKey },
  };
}

const TRANSITIONS: Record<ActionRequestStatus, readonly ActionRequestStatus[]> = {
  pending: ["in_review", "approved", "rejected", "cancelled"],
  in_review: ["approved", "rejected", "completed", "cancelled"],
  approved: ["completed"],
  rejected: [],
  completed: [],
  cancelled: [],
};

export function canTransition(from: ActionRequestStatus, to: ActionRequestStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export type ActionDecision = "in_review" | "approved" | "rejected" | "completed" | "cancelled";

export type ActionRequestRow = {
  id: string;
  school_id: string;
  type: string;
  status: ActionRequestStatus;
  requester_user_id: string;
  requester_role: string;
  handler_role: string;
  [key: string]: unknown;
};

/**
 * Règle de décision : seul le rôle traitant décide (l'admin peut
 * suppléer), seul le demandeur non lecture-seule annule sa propre demande en attente (étudiant/parent : aucune écriture, annulation comprise),
 * un refus exige un motif. Aucune transition hors machine à états.
 */
export function checkActionDecision(input: {
  request: Pick<ActionRequestRow, "status" | "handler_role" | "requester_user_id">;
  actorUserId: string;
  actorRole: ActorRole;
  decision: unknown;
  reason: unknown;
}): { ok: true; to: ActionDecision; reason: string | null } | { ok: false; error: string; status: 400 | 403 | 409 } {
  const decisions: readonly string[] = ["in_review", "approved", "rejected", "completed", "cancelled"];
  if (typeof input.decision !== "string" || !decisions.includes(input.decision)) {
    return { ok: false, error: "decision_invalide", status: 400 };
  }
  if (isReadOnlyActor(input.actorRole)) {
    return { ok: false, error: READ_ONLY_ERROR, status: 403 };
  }
  const to = input.decision as ActionDecision;
  const reason = typeof input.reason === "string" && input.reason.trim() ? input.reason.trim() : null;
  if (reason && reason.length > 500) return { ok: false, error: "motif_trop_long", status: 400 };
  if (!canTransition(input.request.status, to)) {
    return { ok: false, error: "transition_interdite", status: 409 };
  }
  if (to === "cancelled") {
    if (input.actorUserId !== input.request.requester_user_id) {
      return { ok: false, error: "annulation_reservee_au_demandeur", status: 403 };
    }
  } else if (input.actorRole !== input.request.handler_role && input.actorRole !== "admin") {
    return { ok: false, error: "decision_reservee_au_role_traitant", status: 403 };
  }
  if (to === "rejected" && (!reason || reason.length < 3)) {
    return { ok: false, error: "motif_refus_requis", status: 400 };
  }
  return { ok: true, to, reason };
}

/** Boîte d'actions d'un rôle traitant : en attente ou en cours, plus anciennes d'abord. */
export function inboxForRole<T extends Pick<ActionRequestRow, "handler_role" | "status">>(
  requests: readonly T[],
  role: SchoolRole
): T[] {
  return requests.filter(
    (request) =>
      (request.handler_role === role || role === "admin") &&
      (request.status === "pending" || request.status === "in_review")
  );
}

/** Mes demandes : celles du demandeur uniquement, tous statuts. */
export function myRequests<T extends Pick<ActionRequestRow, "requester_user_id">>(
  requests: readonly T[],
  userId: string
): T[] {
  return requests.filter((request) => request.requester_user_id === userId);
}

/** Événement outbox émis après décision confirmée, jamais d'envoi direct. */
export function actionDecisionEvent(input: {
  requestId: string;
  type: string;
  status: ActionRequestStatus;
  schoolSlug: string;
}) {
  return {
    event_code: "action_request.decided",
    dedupe_key: `action:${input.requestId}:${input.status}`,
    payload: { reference: input.requestId, status: input.status, type: input.type },
    action_path: `/${input.schoolSlug}/dashboard`,
  };
}
