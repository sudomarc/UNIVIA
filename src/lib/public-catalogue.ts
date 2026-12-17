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
