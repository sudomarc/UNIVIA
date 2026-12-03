/**
 * L'export CSV des présences doit dériver date ET heure d'un même fuseau
 * (Africa/Conakry, GMT+0 sans heure d'été). Un mélange UTC / heure serveur
 * produisait des lignes incohérentes selon l'hôte d'exécution.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { buildAttendanceCsv, formatScannedAt, type AttendanceCsvRow } from "../src/lib/attendance-csv.ts";

function row(scannedAt: string): AttendanceCsvRow {
  return {
    id: "att-1",
    student_id: "stu-1",
    course_id: "crs-1",
    student_nom: "Diallo",
    student_prenom: "Aïcha",
    student_code_qr: "UV-000001",
    classe_nom: "L1 Info",
    course_nom: "Algorithmique",
    course_jour_semaine: 1,
    course_heure_debut: "08:00",
    course_heure_fin: "10:00",
    scanned_at: scannedAt,
    statut: "present",
    source: "scan",
    motif: null,
  };
}

test("date et heure du CSV proviennent du même instant et du même fuseau", () => {
  // Conakry est GMT+0 : l'instant UTC et l'instant local coïncident, ce qui
  // rend le test déterministe sur n'importe quel hôte CI.
  assert.equal(formatScannedAt("2026-12-01T23:30:00.000Z"), "2026-12-01 23:30");
  assert.equal(formatScannedAt("2026-01-05T00:05:00.000Z"), "2026-01-05 00:05");

  const csv = buildAttendanceCsv([row("2026-12-01T23:30:00.000Z")]);
  const line = csv.split("\r\n")[1]!;
  // Date et heure doivent appartenir au même instant : un instant de fin de
  // journée UTC reste sur le même jour calendrier (Conakry = GMT+0).
  assert.match(line, /"2026-12-01 23:30"/);
});

test("un horodatage invalide produit une cellule vide, pas une exception", () => {
  assert.equal(formatScannedAt("pas-une-date"), "");
  const csv = buildAttendanceCsv([row("pas-une-date")]);
  assert.ok(csv.startsWith("\uFEFF"), "le BOM UTF-8 doit rester en tête pour Excel");
});