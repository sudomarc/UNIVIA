/**
 * Périmètre de la liste élèves (GET /students) par rôle.
 *
 * - Direction / Administration / Scolarité : tout l'établissement,
 *   `code_qr` inclus (cartes QR, fiche élève).
 * - Enseignant : uniquement les classes de ses cours, sans `code_qr`
 *   (le roster d'appel n'a pas besoin du secret de la carte).
 * - Agent de pointage : uniquement les classes des cours de ses
 *   affectations actives, sans `code_qr`. Sans affectation active,
 *   aucune classe (fail-closed) — l'écran Présences charge le roster
 *   de la classe du cours choisi, il ne doit pas recevoir un 403.
 *
 * Les autres rôles (comptabilité, admissions…) n'ont pas accès à
 * cette liste.
 */
import type { SchoolRole } from "./school-permissions.ts";

export const STUDENT_LIST_ROLES: readonly SchoolRole[] = [
  "director",
  "admin",
  "registrar",
  "teacher",
  "attendance_agent",
];

/** Rôles dont la liste est limitée à des classes précises. */
export function isScopedStudentListRole(role: SchoolRole): boolean {
  return role === "teacher" || role === "attendance_agent";
}

/**
 * Colonnes renvoyées selon le rôle : `code_qr` et les coordonnées ne
 * sortent que pour les rôles scolarité qui en ont l'usage (QR/fiche).
 */
export function studentListColumns(role: SchoolRole): string {
  return isScopedStudentListRole(role)
    ? "id,nom,prenom,matricule,classe_id,created_at"
    : "id,nom,prenom,matricule,code_qr,classe_id,email,telephone,photo_url,archived_at,created_at";
}

/** Classes distinctes d'un ensemble de cours (périmètre roster). */
export function classIdsFromCourses(
  courses: readonly { classe_id: string | null }[]
): string[] {
  return [
    ...new Set(
      courses
        .map((course) => course.classe_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];
}
