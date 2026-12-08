/**
 * Admissions domain rules (pure functions, safe to unit-test without a database).
 *
 * The database migration `20261211000000_admissions_workflow.sql` mirrors these
 * transitions as a defence-in-depth trigger. Keep both in sync.
 */

export const APPLICATION_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "additional_docs_requested",
  "accepted",
  "rejected",
  "withdrawn",
  "cancelled",
  "converted",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export type AdmissionsActorRole =
  | "candidate"
  | "director"
  | "admin"
  | "registrar"
  | "admissions"
  | "teacher"
  | "accountant"
  | "attendance_agent";

export type RequiredDocument = {
  code: string;
  label: string;
};

export type ApplicationDocumentLike = {
  document_type: string;
  verified?: boolean | null;
  verification_status?: "pending" | "verified" | "rejected" | string | null;
};

const CANDIDATE_TRANSITIONS: Partial<Record<ApplicationStatus, ApplicationStatus[]>> = {
  draft: ["submitted", "withdrawn"],
  submitted: ["withdrawn"],
  under_review: ["withdrawn"],
  additional_docs_requested: ["submitted", "withdrawn"],
};

const ADMISSIONS_WRITE_TRANSITIONS: Partial<Record<ApplicationStatus, ApplicationStatus[]>> = {
  submitted: ["under_review", "additional_docs_requested", "withdrawn"],
  under_review: ["additional_docs_requested"],
  additional_docs_requested: ["withdrawn"],
};

const ADMISSIONS_DECISION_TRANSITIONS: Partial<Record<ApplicationStatus, ApplicationStatus[]>> = {
  under_review: ["accepted", "rejected"],
  additional_docs_requested: ["accepted", "rejected"],
};

const SCOLARITE_CONVERSION_TRANSITIONS: Partial<Record<ApplicationStatus, ApplicationStatus[]>> = {
  accepted: ["converted"],
};

export const DECISION_STATUSES: readonly ApplicationStatus[] = ["accepted", "rejected"];

export const DECISION_REASON_MIN_LENGTH = 5;
export const DECISION_REASON_MAX_LENGTH = 1000;

export function isApplicationStatus(value: unknown): value is ApplicationStatus {
  return typeof value === "string" && (APPLICATION_STATUSES as readonly string[]).includes(value);
}

/**
 * A decision is never implicit: an accepted or rejected application always
 * carries a motive. Internal notes (`admin_notes`) are staff-only and must never
 * be reused as the candidate-facing decision reason.
 */
export function isDecisionReason(value: unknown): value is string {
  return typeof value === "string"
    && value.trim().length >= DECISION_REASON_MIN_LENGTH
    && value.trim().length <= DECISION_REASON_MAX_LENGTH;
}

/**
 * PostgREST embeds a to-one relation as an object and a to-many relation as an
 * array. Normalise either shape so API routes stay correct regardless of the
 * generated types or the direction of the foreign key.
 */
export function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return (value[0] as T | undefined) ?? null;
  return (value as T | undefined) ?? null;
}

export function isDecisionStatus(status: ApplicationStatus): boolean {
  return DECISION_STATUSES.includes(status);
}

function includesStatus(
  table: Partial<Record<ApplicationStatus, ApplicationStatus[]>>,
  from: ApplicationStatus,
  to: ApplicationStatus
): boolean {
  return table[from]?.includes(to) ?? false;
}

/** True when moving to `to` is an official admission decision. */
export function isDecisionTransition(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return includesStatus(ADMISSIONS_DECISION_TRANSITIONS, from, to);
}

/** True when moving to `to` is the Scolarité conversion of an accepted candidate. */
export function isConversionTransition(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return includesStatus(SCOLARITE_CONVERSION_TRANSITIONS, from, to);
}

/**
 * Whether an actor may move an application from `from` to `to`.
 * Candidate actions are intentionally limited and can never reach a decision.
 */
export function canTransitionApplication(
  actorRole: AdmissionsActorRole,
  from: ApplicationStatus,
  to: ApplicationStatus
): boolean {
  if (from === to) return false;

  if (actorRole === "candidate") {
    return includesStatus(CANDIDATE_TRANSITIONS, from, to);
  }

  if (includesStatus(SCOLARITE_CONVERSION_TRANSITIONS, from, to)) {
    return actorRole === "director" || actorRole === "admin" || actorRole === "registrar";
  }

  if (includesStatus(ADMISSIONS_DECISION_TRANSITIONS, from, to)) {
    return actorRole === "director";
  }

  if (includesStatus(ADMISSIONS_WRITE_TRANSITIONS, from, to)) {
    return actorRole === "director" || actorRole === "admin" || actorRole === "admissions";
  }

  return false;
}

export function allowedTransitions(
  actorRole: AdmissionsActorRole,
  from: ApplicationStatus
): ApplicationStatus[] {
  return APPLICATION_STATUSES.filter((to) => canTransitionApplication(actorRole, from, to));
}

type RawRequiredDocument =
  | string
  | {
      code?: unknown;
      type?: unknown;
      id?: unknown;
      label?: unknown;
      name?: unknown;
      required?: unknown;
    };

function cleanDocumentCode(value: string): string {
  return value.trim().slice(0, 80);
}

/**
 * Normalize the flexible `admission_programs.required_documents` JSON shape.
 * Supported values: ["birth_certificate"], [{ code, label, required }].
 * Objects flagged `required: false` are ignored.
 */
export function normalizeRequiredDocuments(value: unknown): RequiredDocument[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const documents: RequiredDocument[] = [];

  for (const item of value as RawRequiredDocument[]) {
    if (typeof item === "string") {
      const code = cleanDocumentCode(item);
      if (!code || seen.has(code)) continue;
      seen.add(code);
      documents.push({ code, label: code.replaceAll("_", " ") });
      continue;
    }
    if (!item || typeof item !== "object" || item.required === false) continue;
    const rawCode = item.code ?? item.type ?? item.id;
    if (typeof rawCode !== "string") continue;
    const code = cleanDocumentCode(rawCode);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const rawLabel = item.label ?? item.name;
    documents.push({
      code,
      label: typeof rawLabel === "string" && rawLabel.trim() ? rawLabel.trim().slice(0, 120) : code.replaceAll("_", " "),
    });
  }

  return documents;
}

export function isDocumentVerified(document: ApplicationDocumentLike): boolean {
  if (document.verification_status) return document.verification_status === "verified";
  return document.verified === true;
}

/**
 * Returns required document codes that are missing.
 * Set `verifiedOnly` before an official decision: an uploaded but unverified
 * document is not enough to admit a candidate.
 */
export function missingRequiredDocuments(
  required: unknown,
  documents: readonly ApplicationDocumentLike[],
  options: { verifiedOnly?: boolean } = {}
): RequiredDocument[] {
  const present = new Set(
    documents
      .filter((document) => (options.verifiedOnly ? isDocumentVerified(document) : true))
      .map((document) => document.document_type)
  );

  return normalizeRequiredDocuments(required).filter((document) => !present.has(document.code));
}

export function splitFullName(fullName: string): { nom: string; prenom: string | null } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { nom: "", prenom: null };
  if (parts.length === 1) return { nom: parts[0], prenom: null };
  return { nom: parts[parts.length - 1], prenom: parts.slice(0, -1).join(" ") };
}

/** Generate a deterministic, tenant-safe administrative enrollment number. */
export function buildEnrollmentNumber(reference: string, academicYearLabel: string): string {
  const year = academicYearLabel.replace(/[^0-9A-Za-z-]/g, "").slice(0, 16) || "ANNEE";
  const ref = reference.replace(/[^0-9A-Za-z-]/g, "").slice(0, 40) || "CAND";
  return `ADM-${year}-${ref}`;
}

export function notificationForStatus(
  status: ApplicationStatus
):
  | {
      type:
        | "application_submitted"
        | "application_under_review"
        | "additional_docs_requested"
        | "application_accepted"
        | "application_rejected"
        | "converted_to_student"
        | "transferred_to_scolarite";
      title: string;
      message: string;
    }
  | null {
  switch (status) {
    case "submitted":
      return {
        type: "application_submitted",
        title: "Dossier soumis",
        message: "Votre dossier de candidature a bien été soumis. Vous pouvez suivre son état dans votre espace candidat.",
      };
    case "under_review":
      return {
        type: "application_under_review",
        title: "Dossier en instruction",
        message: "Votre dossier est en cours d'instruction par le service des admissions.",
      };
    case "additional_docs_requested":
      return {
        type: "additional_docs_requested",
        title: "Pièces complémentaires demandées",
        message: "Des pièces complémentaires sont nécessaires. Consultez le motif dans votre espace candidat.",
      };
    case "accepted":
      return {
        type: "application_accepted",
        title: "Candidature acceptée",
        message: "Votre candidature a été acceptée. La scolarité procédera au contrôle final et à votre inscription.",
      };
    case "rejected":
      return {
        type: "application_rejected",
        title: "Décision d'admission",
        message: "Votre candidature n'a pas été retenue. Le motif est consultable dans votre espace candidat.",
      };
    case "converted":
      return {
        type: "converted_to_student",
        title: "Inscription confirmée",
        message: "Votre inscription a été enregistrée et votre matricule permanent est disponible.",
      };
    default:
      return null;
  }
}
