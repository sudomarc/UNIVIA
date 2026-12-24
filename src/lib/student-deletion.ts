/**
 * Garde de suppression physique d'un étudiant (défaut D1, audit CRUD).
 *
 * Plusieurs tables liées à `students` sont en `ON DELETE CASCADE`
 * (paiements, présences, inscriptions, notes, résultats, échéanciers,
 * crédits…) : supprimer la ligne étudiant détruirait silencieusement
 * l'historique financier et académique. La suppression physique n'est donc
 * autorisée que si AUCUN historique n'existe ; sinon, l'archivage
 * (`archived_at`) est la seule voie.
 *
 * La décision est « fail-closed » : si une vérification d'historique échoue
 * (erreur base, table non déployée, comptage absent), la suppression est
 * refusée plutôt qu'autorisée par défaut.
 */

/** Tables portant un historique rattaché à un étudiant (colonne student_id). */
export const STUDENT_HISTORY_TABLES = [
  "payments",
  "installments",
  "student_credit_ledger",
  "scholarship_applications",
  "administrative_enrollments",
  "pedagogical_enrollments",
  "attendance",
  "student_group_memberships",
  "student_assessment_grades",
  "student_results",
  "student_academic_paths",
  "student_matricule_assignments",
  "official_documents",
  "guardian_links",
  "student_account_links",
] as const;

export type StudentHistoryTable = (typeof STUDENT_HISTORY_TABLES)[number];

export interface StudentHistoryCheckResult {
  table: StudentHistoryTable;
  count: number | null;
  error: unknown;
}

export type StudentDeletionDecision =
  | { allowed: true }
  | { allowed: false; reason: "history_exists"; tables: StudentHistoryTable[] }
  | { allowed: false; reason: "history_check_failed"; tables: StudentHistoryTable[] };

/**
 * Décide si la suppression physique est autorisée à partir des comptages
 * d'historique. Toute erreur ou tout comptage manquant bloque (fail-closed).
 */
export function evaluateStudentDeletion(
  results: readonly StudentHistoryCheckResult[]
): StudentDeletionDecision {
  const failed = results
    .filter((result) => result.error != null || result.count === null)
    .map((result) => result.table);
  if (failed.length > 0) {
    return { allowed: false, reason: "history_check_failed", tables: failed };
  }
  const withHistory = results
    .filter((result) => (result.count ?? 0) > 0)
    .map((result) => result.table);
  if (withHistory.length > 0) {
    return { allowed: false, reason: "history_exists", tables: withHistory };
  }
  return { allowed: true };
}

/** Client minimal compatible avec le query builder Supabase utilisé ici. */
interface HistoryQueryClient {
  from(table: string): {
    select(
      columns: string,
      options: { count: "exact"; head: true }
    ): {
      eq(column: string, value: string): {
        eq(column: string, value: string): PromiseLike<{
          count: number | null;
          error: unknown;
        }>;
      };
    };
  };
}

/**
 * Compte l'historique d'un étudiant dans le tenant donné, table par table.
 * Ne lève jamais : les erreurs sont rapportées pour décision fail-closed.
 */
export async function checkStudentHistory(
  client: unknown,
  schoolId: string,
  studentId: string
): Promise<StudentHistoryCheckResult[]> {
  const supabase = client as HistoryQueryClient;
  return Promise.all(
    STUDENT_HISTORY_TABLES.map(async (table) => {
      try {
        const { count, error } = await supabase
          .from(table)
          .select("id", { count: "exact", head: true })
          .eq("student_id", studentId)
          .eq("school_id", schoolId);
        return { table, count: count ?? null, error: error ?? null };
      } catch (error) {
        return { table, count: null, error };
      }
    })
  );
}
