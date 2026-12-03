/**
 * Export CSV des présences réelles (pas seulement les absences).
 * Une ligne par présence enregistrée (scan ou saisie manuelle).
 */

import { csvEscape } from "./csv.ts";
import { SCHOOL_TIME_ZONE } from "./time.ts";

/** Date et heure locales Conakry d'un horodatage, dérivées d'un seul fuseau. */
export function formatScannedAt(scannedAt: string): string {
  const d = new Date(scannedAt);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("fr-CA", {
    timeZone: SCHOOL_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

export type AttendanceCsvRow = {
  id: string;
  student_id: string;
  course_id: string;
  student_nom: string;
  student_prenom: string | null;
  student_code_qr: string;
  classe_nom: string;
  course_nom: string;
  course_jour_semaine: number;
  course_heure_debut: string;
  course_heure_fin: string | null;
  scanned_at: string;
  statut: "present" | "absent" | "retard";
  source: "scan" | "manual";
  motif: string | null;
};

export function buildAttendanceCsv(rows: AttendanceCsvRow[]): string {
  const headers = [
    "id",
    "date_heure",
    "eleve_id",
    "eleve_nom",
    "eleve_prenom",
    "eleve_code_qr",
    "classe",
    "cours",
    "jour_semaine",
    "heure_debut",
    "heure_fin",
    "statut",
    "source",
    "motif",
  ];

  const lines: string[] = [headers.map(csvEscape).join(",")];

  for (const row of rows) {
    const dateHeure = formatScannedAt(row.scanned_at);

    const jourSemaineLabel = [
      "Dimanche",
      "Lundi",
      "Mardi",
      "Mercredi",
      "Jeudi",
      "Vendredi",
      "Samedi",
    ][row.course_jour_semaine] ?? "";

    lines.push(
      [
        row.id,
        dateHeure,
        row.student_id,
        row.student_nom,
        row.student_prenom ?? "",
        row.student_code_qr,
        row.classe_nom,
        row.course_nom,
        jourSemaineLabel,
        row.course_heure_debut,
        row.course_heure_fin ?? "",
        row.statut,
        row.source,
        row.motif ?? "",
      ].map(csvEscape).join(",")
    );
  }

  // BOM UTF-8 pour Excel + retours CRLF (CSV RFC 4180).
  return "\uFEFF" + lines.join("\r\n");
}