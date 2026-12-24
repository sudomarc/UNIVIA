/**
 * Projection cloud en lecture seule (#595, décision #208).
 *
 * Le cloud reflète l'école, jamais l'inverse : la source de vérité
 * reste le serveur local de l'établissement. La projection cloud est
 * destinée à la consultation étudiant/parent (lecture seule) — aucune
 * écriture n'y est jamais possible, quelle que soit la licence.
 *
 * Les données projetées couvrent uniquement la consultation :
 * présences, résultats PUBLIÉS, annonces, et l'état d'abonnement
 * lisible. Aucune donnée sensible supplémentaire n'est projetée.
 */

export type ProjectionTable =
  | "students"
  | "attendance"
  | "student_results"
  | "announcements"
  | "subscription_status";

export const PROJECTION_TABLES: readonly ProjectionTable[] = [
  "students",
  "attendance",
  "student_results",
  "announcements",
  "subscription_status",
];

/** La projection n'accepte aucune écriture : liste vide, à toute fin. */
export const PROJECTION_ALLOWED_WRITES: readonly never[] = [];

export function isProjectionTable(table: string): table is ProjectionTable {
  return (PROJECTION_TABLES as readonly string[]).includes(table);
}

/**
 * Contrôle d'écriture fail-closed : refuse toute action d'écriture sur
 * la projection cloud, pour toute table, tout acteur, tout état de
 * licence (lecture seule y compris).
 */
export function checkProjectionWrite(
  table: string,
  action: "insert" | "update" | "delete",
  context: { schoolId?: string; licenseState?: string } = {}
): { ok: false; error: "cloud_projection_read_only" } {
  void table;
  void action;
  void context;
  return { ok: false, error: "cloud_projection_read_only" };
}

/** Lecture toujours permise : c'est la seule finalité de la projection. */
export function checkProjectionRead(
  table: string,
  context: { schoolId?: string } = {}
): { ok: true; table: ProjectionTable } | { ok: false; error: "table_hors_projection" } {
  void context;
  if (!isProjectionTable(table)) return { ok: false, error: "table_hors_projection" };
  return { ok: true, table };
}

/**
 * Périmètre projeté par table : la projection ne montre que les
 * colonnes de consultation, jamais les colonnes sensibles.
 */
export const PROJECTION_COLUMNS: Record<ProjectionTable, readonly string[]> = {
  students: ["id", "nom", "prenom", "matricule"],
  attendance: ["id", "student_id", "scanned_at", "statut", "source"],
  student_results: ["id", "student_id", "average", "credits_earned", "decision", "published_at"],
  announcements: ["id", "title", "body", "published_at"],
  subscription_status: ["school_id", "state", "expires_at", "grace_ends_at"],
};

/**
 * Manifeste de projection prêt à être consommé par le sync local :
 * tables + colonnes autorisées + interdiction d'écriture explicite.
 */
export function projectionManifest() {
  return {
    direction: "school_to_cloud" as const,
    write: "none" as const,
    source_of_truth: "local_school_server" as const,
    tables: PROJECTION_TABLES.map((table) => ({
      table,
      columns: PROJECTION_COLUMNS[table],
      write: "none" as const,
    })),
  };
}
