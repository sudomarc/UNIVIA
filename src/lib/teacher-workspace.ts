/**
 * Espace Enseignant (#433) : périmètre strictement limité aux
 * affectations de l'enseignant, cahier de texte historisé.
 *
 * Un enseignant ne voit ni les dossiers d'un autre établissement, ni
 * ceux d'un autre enseignant ; notes et présences restent soumises aux
 * workflows existants (jamais officielles par simple saisie). Aucune
 * règle académique ou de paie n'est inventée ici.
 */

import {
  assignmentCoversDate,
  type AssignmentPeriod,
} from "./teaching-assignment.ts";

export type TeacherAssignmentScope = AssignmentPeriod & {
  id: string;
  school_id: string;
  teacher_id: string;
  student_group_id: string | null;
};

/** Affectations visibles : les siennes, dans son tenant, rien d'autre. */
export function visibleTeacherAssignments(
  assignments: readonly TeacherAssignmentScope[],
  schoolId: string,
  teacherId: string
): TeacherAssignmentScope[] {
  return assignments.filter(
    (a) => a.school_id === schoolId && a.teacher_id === teacherId
  );
}

export function currentTeacherAssignments(
  assignments: readonly TeacherAssignmentScope[],
  schoolId: string,
  teacherId: string,
  date: string
): TeacherAssignmentScope[] {
  return visibleTeacherAssignments(assignments, schoolId, teacherId).filter(
    (a) => assignmentCoversDate(a, date)
  );
}

/**
 * L'enseignant peut-il agir (présences, notes, cahier de texte) sur ce
 * périmètre à cette date ? Affectation active couvrant la date exigée.
 */
export function teacherCanActOnAssignment(
  assignment: TeacherAssignmentScope | null,
  schoolId: string,
  teacherId: string,
  date: string
): boolean {
  if (!assignment) return false;
  if (assignment.school_id !== schoolId) return false;
  if (assignment.teacher_id !== teacherId) return false;
  return assignmentCoversDate(assignment, date);
}

export type LessonLogInput = {
  session_date: string;
  title: string;
  content: string;
  syllabus_progress_percent: number;
  resources?: readonly { title: string; url: string }[];
  status?: "draft" | "published";
};

export type ValidatedLessonLog = Required<Omit<LessonLogInput, "resources">> & {
  resources: { title: string; url: string }[];
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validateLessonLog(
  input: LessonLogInput
): { ok: true; value: ValidatedLessonLog } | { ok: false; error: string } {
  if (!DATE.test(input.session_date ?? "")) {
    return { ok: false, error: "date_seance_invalide" };
  }
  const title = (input.title ?? "").trim();
  const content = (input.content ?? "").trim();
  if (title.length < 2 || title.length > 200) {
    return { ok: false, error: "titre_invalide" };
  }
  if (content.length < 2 || content.length > 10000) {
    return { ok: false, error: "contenu_invalide" };
  }
  const progress = input.syllabus_progress_percent;
  if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
    return { ok: false, error: "progression_invalide" };
  }
  const resources = input.resources ?? [];
  if (resources.length > 20) return { ok: false, error: "trop_de_ressources" };
  for (const resource of resources) {
    const resourceTitle = (resource.title ?? "").trim();
    if (resourceTitle.length < 1 || resourceTitle.length > 200) {
      return { ok: false, error: "ressource_invalide" };
    }
    let url: URL;
    try {
      url = new URL(resource.url);
    } catch {
      return { ok: false, error: "ressource_invalide" };
    }
    // HTTPS uniquement : pas de javascript:, data: ni http en clair.
    if (url.protocol !== "https:") {
      return { ok: false, error: "ressource_invalide" };
    }
  }
  const status = input.status ?? "draft";
  if (status !== "draft" && status !== "published") {
    return { ok: false, error: "statut_invalide" };
  }
  return {
    ok: true,
    value: {
      session_date: input.session_date,
      title,
      content,
      syllabus_progress_percent: progress,
      resources: resources.map((r) => ({
        title: r.title.trim(),
        url: r.url,
      })),
      status,
    },
  };
}

/**
 * Correction d'une entrée du cahier de texte : auteur uniquement, et
 * toujours en nouvelle révision historisée — jamais d'écrasement.
 */
export function checkLessonLogRevision(input: {
  role: string;
  authorTeacherId: string;
  actorTeacherId: string | null;
  reason?: string | null;
}): { allowed: true } | { allowed: false; error: string } {
  if (input.role !== "teacher" || input.actorTeacherId !== input.authorTeacherId) {
    return { allowed: false, error: "auteur_uniquement" };
  }
  const reason = (input.reason ?? "").trim();
  if (reason.length < 3 || reason.length > 500) {
    return { allowed: false, error: "motif_requis" };
  }
  return { allowed: true };
}

export type TeacherWorkspaceState =
  | "loading"
  | "permission-denied"
  | "offline"
  | "pending-sync"
  | "error"
  | "empty"
  | "ready";

/** États d'interface exigés, par priorité d'affichage. */
export function resolveTeacherWorkspaceState(input: {
  loading: boolean;
  permissionDenied: boolean;
  online: boolean;
  pendingSyncCount: number;
  error: boolean;
  itemCount: number;
}): TeacherWorkspaceState {
  if (input.loading) return "loading";
  if (input.permissionDenied) return "permission-denied";
  if (!input.online) return "offline";
  if (input.pendingSyncCount > 0) return "pending-sync";
  if (input.error) return "error";
  if (input.itemCount === 0) return "empty";
  return "ready";
}
