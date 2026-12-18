/**
 * Enseignant qui fait cours (#537) : devoirs donnés à ses groupes,
 * avec date de rendu. L'enseignant n'agit que sur ses affectations ;
 * appel, notes et cahier de texte existent déjà, signalements et
 * demandes de salle/horaire passent par le moteur #533.
 */

export type HomeworkInput = {
  teachingAssignmentId: string;
  title: string;
  instructions: string;
  dueDate: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function checkHomeworkInput(
  body: Record<string, unknown>,
  today: string
): { ok: true; input: HomeworkInput } | { ok: false; error: string } {
  const assignmentId = typeof body.teaching_assignment_id === "string" ? body.teaching_assignment_id : "";
  if (!UUID_PATTERN.test(assignmentId)) return { ok: false, error: "affectation_invalide" };
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 3 || title.length > 160) return { ok: false, error: "titre_invalide" };
  const instructions = typeof body.instructions === "string" ? body.instructions.trim() : "";
  if (instructions.length < 3 || instructions.length > 2000) return { ok: false, error: "consignes_invalides" };
  const dueDate = typeof body.due_date === "string" ? body.due_date : "";
  if (!DATE_PATTERN.test(dueDate) || dueDate < today) return { ok: false, error: "date_rendu_invalide" };
  return { ok: true, input: { teachingAssignmentId: assignmentId, title, instructions, dueDate } };
}

export type HomeworkRow = {
  teacher_id: string;
  due_date: string;
  status: string;
  [key: string]: unknown;
};

/** Devoirs visibles : les siens pour un enseignant, triés par échéance. */
export function visibleHomework<T extends HomeworkRow>(
  rows: readonly T[],
  teacherId: string | null,
  isStaffReader: boolean
): T[] {
  const visible = isStaffReader ? rows.slice() : rows.filter((r) => teacherId && r.teacher_id === teacherId);
  return visible.sort((a, b) => a.due_date.localeCompare(b.due_date));
}
