/**
 * Catalogue public des formations (#174).
 *
 * Un futur candidat consulte sans compte uniquement les programmes
 * publiés et ouverts aux candidatures. L'état est dérivé côté serveur
 * (jamais par le client) : non publié, ouvert, clôturé, archivé.
 * La projection publique est une liste blanche stricte : aucune donnée
 * candidate ou interne (capacité maximale, identifiants internes de
 * gestion) ne sort par cette surface.
 */

export type CatalogueState = "non_publie" | "ouvert" | "cloture" | "archive";

export type AdmissionProgramPublication = {
  is_published: boolean;
  archived_at?: string | null;
  application_opens_at: string | null;
  application_closes_at: string | null;
};

/** État de publication calculé avec l'horloge serveur. */
export function catalogueState(
  program: AdmissionProgramPublication,
  now: Date = new Date()
): CatalogueState {
  if (program.archived_at) return "archive";
  if (!program.is_published) return "non_publie";
  const opens = program.application_opens_at ? Date.parse(program.application_opens_at) : null;
  const closes = program.application_closes_at ? Date.parse(program.application_closes_at) : null;
  if (opens !== null && Number.isFinite(opens) && now.getTime() < opens) return "non_publie";
  if (closes !== null && Number.isFinite(closes) && now.getTime() > closes) return "cloture";
  return "ouvert";
}

/** Seuls les programmes ouverts sont listés publiquement. */
export function isPubliclyListed(
  program: AdmissionProgramPublication,
  now: Date = new Date()
): boolean {
  return catalogueState(program, now) === "ouvert";
}

/**
 * Pièces requises : ne conserver que des libellés textuels bornés.
 * Toute structure interne inattendue est écartée plutôt qu'exposée.
 */
export function sanitizeRequiredDocuments(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const documents: string[] = [];
  for (const item of value) {
    const record = item && typeof item === "object" ? (item as Record<string, unknown>) : null;
    const candidate = record?.label ?? record?.code ?? record?.type ?? record?.id;
    const label = typeof item === "string" ? item : typeof candidate === "string" ? candidate : null;
    const trimmed = label?.trim();
    if (trimmed && trimmed.length <= 160 && !documents.includes(trimmed)) {
      documents.push(trimmed);
    }
    if (documents.length >= 20) break;
  }
  return documents;
}

export type PublicCatalogueEntryInput = AdmissionProgramPublication & {
  id: string;
  publication_version?: number | null;
  application_fee_gnf: number | null;
  required_documents: unknown;
  prerequisites: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  school: { id: string; name: string; slug: string };
  program: { id: string; name: string; code: string; degree_type: string | null };
  academic_year: { id: string; label: string };
};

/**
 * Projection publique liste blanche, liée à la version publiée :
 * ce que le candidat voit correspond à `version_publiee`.
 */
export function toPublicCatalogueEntry(
  input: PublicCatalogueEntryInput,
  now: Date = new Date()
) {
  return {
    id: input.id,
    etat: catalogueState(input, now),
    version_publiee: input.publication_version ?? 0,
    school: { id: input.school.id, name: input.school.name, slug: input.school.slug },
    program: {
      id: input.program.id,
      name: input.program.name,
      code: input.program.code,
      degree_type: input.program.degree_type,
    },
    academic_year: { id: input.academic_year.id, label: input.academic_year.label },
    application_opens_at: input.application_opens_at,
    application_closes_at: input.application_closes_at,
    application_fee_gnf: input.application_fee_gnf ?? 0,
    required_documents: sanitizeRequiredDocuments(input.required_documents),
    prerequisites: input.prerequisites,
    contact_email: input.contact_email,
    contact_phone: input.contact_phone,
  };
}

/** Rôles habilités à administrer la publication du catalogue (#174). */
export const CATALOGUE_ADMIN_ROLES: readonly string[] = [
  "director",
  "admin",
  "admissions",
];

export function canAdministerCatalogue(role: string): boolean {
  return CATALOGUE_ADMIN_ROLES.includes(role);
}

export type CataloguePublicationAction = "publish" | "unpublish" | "archive";

export function parseCataloguePublicationAction(
  value: unknown
): { ok: true; action: CataloguePublicationAction } | { ok: false; error: string } {
  if (value === "publish" || value === "unpublish" || value === "archive") {
    return { ok: true, action: value };
  }
  return { ok: false, error: "action_publication_invalide" };
}

export type CataloguePublicationTransition = {
  is_published: boolean;
  archived_at: string | null;
  /** true si l'état demandé est déjà atteint (rejeu sans effet). */
  unchanged: boolean;
};

/**
 * Transition de publication pure. L'incrément de `publication_version`
 * et `published_at` sont posés par le trigger DB lors du passage
 * non publié -> publié ; republier un programme déjà publié est un
 * rejeu sans effet, jamais une nouvelle version silencieuse.
 */
export function cataloguePublicationTransition(
  current: { is_published: boolean; archived_at?: string | null },
  action: CataloguePublicationAction,
  now: Date = new Date()
): CataloguePublicationTransition {
  if (action === "publish") {
    return {
      is_published: true,
      archived_at: null,
      unchanged: current.is_published && !current.archived_at,
    };
  }
  if (action === "unpublish") {
    return {
      is_published: false,
      archived_at: current.archived_at ?? null,
      unchanged: !current.is_published && !current.archived_at,
    };
  }
  return {
    is_published: false,
    archived_at: current.archived_at ?? now.toISOString(),
    unchanged: !current.is_published && Boolean(current.archived_at),
  };
}

export type CatalogueAdminInput = {
  application_opens_at?: unknown;
  application_closes_at?: unknown;
  application_fee_gnf?: unknown;
  max_applications?: unknown;
  required_documents?: unknown;
  prerequisites?: unknown;
  contact_email?: unknown;
  contact_phone?: unknown;
};

export type CatalogueAdminConfig = {
  application_opens_at: string | null;
  application_closes_at: string | null;
  application_fee_gnf: number;
  max_applications: number | null;
  required_documents: string[];
  prerequisites: string | null;
  contact_email: string | null;
  contact_phone: string | null;
};

function parseOptionalDateTime(
  value: unknown
): { ok: true; value: string | null } | { ok: false } {
  if (value === undefined || value === null || value === "") {
    return { ok: true, value: null };
  }
  if (typeof value !== "string") return { ok: false };
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return { ok: false };
  return { ok: true, value: new Date(parsed).toISOString() };
}

function parseOptionalText(
  value: unknown,
  maxLength: number
): { ok: true; value: string | null } | { ok: false } {
  if (value === undefined || value === null || value === "") {
    return { ok: true, value: null };
  }
  if (typeof value !== "string") return { ok: false };
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > maxLength) return { ok: false };
  return { ok: true, value: trimmed };
}

/**
 * Configuration d'une entrée de catalogue créée par l'administration.
 * Créée toujours non publiée : la publication est une action séparée,
 * explicite, qui incrémente la version visible par les candidats.
 */
export function parseCatalogueAdminConfig(
  input: CatalogueAdminInput
): { ok: true; config: CatalogueAdminConfig } | { ok: false; error: string } {
  const opens = parseOptionalDateTime(input.application_opens_at);
  const closes = parseOptionalDateTime(input.application_closes_at);
  if (!opens.ok || !closes.ok) return { ok: false, error: "periode_candidature_invalide" };
  if (opens.value && closes.value && opens.value >= closes.value) {
    return { ok: false, error: "periode_candidature_invalide" };
  }

  const fee = input.application_fee_gnf ?? 0;
  if (
    typeof fee !== "number" ||
    !Number.isSafeInteger(fee) ||
    fee < 0 ||
    fee > 2_147_483_647
  ) {
    return { ok: false, error: "frais_candidature_invalides" };
  }

  let maxApplications: number | null = null;
  if (input.max_applications !== undefined && input.max_applications !== null) {
    if (
      typeof input.max_applications !== "number" ||
      !Number.isSafeInteger(input.max_applications) ||
      input.max_applications <= 0 ||
      input.max_applications > 1_000_000
    ) {
      return { ok: false, error: "capacite_candidatures_invalide" };
    }
    maxApplications = input.max_applications;
  }

  const prerequisites = parseOptionalText(input.prerequisites, 2000);
  const contactEmail = parseOptionalText(input.contact_email, 254);
  const contactPhone = parseOptionalText(input.contact_phone, 40);
  if (!prerequisites.ok || !contactEmail.ok || !contactPhone.ok) {
    return { ok: false, error: "champs_catalogue_invalides" };
  }
  if (contactEmail.value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.value)) {
    return { ok: false, error: "contact_email_invalide" };
  }

  return {
    ok: true,
    config: {
      application_opens_at: opens.value,
      application_closes_at: closes.value,
      application_fee_gnf: fee,
      max_applications: maxApplications,
      required_documents: sanitizeRequiredDocuments(input.required_documents),
      prerequisites: prerequisites.value,
      contact_email: contactEmail.value,
      contact_phone: contactPhone.value,
    },
  };
}

export const CATALOGUE_ADMIN_ERROR_LABELS: Record<string, string> = {
  fonctionnalite_non_deployee:
    "Fonctionnalité non déployée : la migration d'administration du catalogue n'est pas encore appliquée sur cet environnement.",
  permission_catalogue_requise:
    "Accès refusé : la publication du catalogue est réservée à la Direction, à l'administration et au service Admissions.",
  session_requise: "Votre session a expiré. Reconnectez-vous.",
  programme_catalogue_introuvable: "Cette entrée du catalogue n'existe plus dans cet établissement.",
  programme_catalogue_deja_existant:
    "Une entrée existe déjà pour cette formation et cette année académique.",
  formation_ou_annee_invalide:
    "La formation ou l'année académique ne fait pas partie de cet établissement.",
  periode_candidature_invalide:
    "La période de candidature est invalide : l'ouverture doit précéder la clôture.",
  frais_candidature_invalides: "Les frais de candidature doivent être un montant entier positif ou nul.",
  capacite_candidatures_invalide: "La capacité de candidatures doit être un nombre entier positif.",
  contact_email_invalide: "L'adresse e-mail de contact est invalide.",
  champs_catalogue_invalides: "Certains champs du catalogue sont invalides.",
  action_publication_invalide: "Action de publication inconnue.",
  publication_catalogue_impossible: "La publication n'a pas pu être enregistrée. Réessayez.",
  catalogue_indisponible: "Le catalogue est indisponible pour le moment.",
  trop_de_requetes: "Trop de demandes. Réessayez dans une minute.",
};

export function catalogueAdminErrorLabel(code: string): string {
  return CATALOGUE_ADMIN_ERROR_LABELS[code] ?? "Une erreur est survenue. Réessayez.";
}
