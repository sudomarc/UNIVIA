/**
 * Export CSV des présences réelles (pas seulement les absences).
 * Une ligne par présence enregistrée (scan ou saisie manuelle).
 */

import { csvEscape } from "./csv";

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
    const scannedAt = new Date(row.scanned_at);
    const dateStr = scannedAt.toISOString().split("T")[0];
    const timeStr = scannedAt.toTimeString().slice(0, 5);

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
        `${dateStr} ${timeStr}`,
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
  return "﻿" + lines.join("\r\n");
}