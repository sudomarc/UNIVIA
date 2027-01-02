import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  apiErrorLabel,
  attendanceSourceLabel,
  attendanceStatusLabel,
  formatFrDate,
  normalizeSearchText,
  paymentValidationLabel,
  supportCategoryLabel,
  supportStatusLabel,
} from "../src/lib/display-labels.ts";
import { expireThemeCookie } from "../src/lib/theme.ts";

const read = (path: string) => readFileSync(path, "utf8");

test("1. enseignant : élèves filtrés par classes affectées, aucun code_qr affiché", () => {
  const schoolLife = read("src/app/[slug]/school-life/page.tsx");
  assert.match(schoolLife, /\.in\("classe_id", assignedClassIds\)/);
  assert.doesNotMatch(schoolLife, /code_qr/);
  assert.match(schoolLife, /student\.matricule/);
  const attendancePage = read("src/app/[slug]/attendance/page.tsx");
  assert.match(attendancePage, /access\.role === "teacher"/);
  assert.doesNotMatch(attendancePage, /code_qr/);
  const workspace = read("src/components/schools/AttendanceWorkspace.tsx");
  assert.doesNotMatch(workspace, /code_qr/);
});

test("2. fiche élève : vrai formulaire, segment conservé, renouvellement sur archived_at", () => {
  const qr = read("src/components/schools/QrWorkspace.tsx");
  assert.match(qr, /id="edit-student-form"/);
  assert.match(qr, /onSelect: openEditStudent/);
  assert.doesNotMatch(qr, /handleUpdateStudent\(\{/);
  assert.match(qr, /Aucune modification : les coordonnées sont déjà à jour/);
  assert.equal(qr.match(/openStudentModal\(selectedStudent, panelSegment\)/g)?.length, 2);
  assert.match(qr, /!selectedStudent\.archived_at/);
  assert.doesNotMatch(qr, /statusFilter === "active" \? \[\{ label: "Renouveler le QR"/);
});

test("3. modale : focus stable, piège Tab, pile Échap, ids uniques", () => {
  const modal = read("src/components/ui/Modal.tsx");
  assert.match(modal, /onCloseRef/);
  assert.match(modal, /\}, \[isOpen, reactId\]\);/);
  assert.doesNotMatch(modal, /\[isOpen, onClose/);
  assert.match(modal, /openModalStack/);
  assert.match(modal, /event\.key === "Tab"/);
  assert.match(modal, /useId\(\)/);
  assert.doesNotMatch(modal, /aria-labelledby="modal-title"/);
});

test("4. rapport mensuel parent : nom/matricule, jamais UUID", () => {
  const route = read("src/app/api/schools/[slug]/guardian/monthly-reports/route.ts");
  assert.match(route, /student_name/);
  assert.match(route, /student_matricule/);
  const component = read("src/components/schools/GuardianMonthlyReports.tsx");
  assert.doesNotMatch(component, /\{report\.student_id\}/);
  assert.match(component, /report\.student_name/);
  const demo = read("src/lib/demo-app-api.ts");
  assert.match(demo, /student_id: DEMO_STUDENT_ID,\s*\n\s*student_name:/);
});

test("5. paramètres : établissement seulement, recherche sans accents, pas de doublon", () => {
  const hub = read("src/components/schools/SettingsHub.tsx");
  assert.match(hub, /const SECTION_IDS = \[\s*\n\s*"etablissement",/);
  assert.doesNotMatch(hub, /"acces"|"compte"|"notifications",/);
  assert.match(hub, /normalizeSearchText\(query\)/);
  assert.doesNotMatch(hub, /id="mon-compte"/);
  const account = read("src/components/schools/AccountWorkspace.tsx");
  assert.doesNotMatch(account, /canOpenSettings/);
  assert.match(account, /<NotificationPrefs \/>/);
  assert.equal(normalizeSearchText("  Établissement "), "etablissement");
  assert.equal(normalizeSearchText("Sécurité"), normalizeSearchText("securite"));
});

test("6. thème : déconnexion nettoie cookie et clé globale, promesse exacte", () => {
  assert.match(expireThemeCookie(false), /univia-theme=; path=\/; max-age=0/);
  assert.match(expireThemeCookie(true), /Secure/);
  const theme = read("src/lib/theme.ts");
  assert.match(theme, /clearThemeDeviceState/);
  assert.match(theme, /removeItem\(THEME_GLOBAL_STORAGE_KEY\)/);
  for (const shell of [
    "src/components/schools/SchoolShell.tsx",
    "src/components/dashboard/Shell.tsx",
    "src/components/platform/PlatformShell.tsx",
  ]) {
    assert.match(read(shell), /clearThemeDeviceState\(\)/, shell);
  }
  const selector = read("src/components/ui/ThemeSelector.tsx");
  assert.match(selector, /if \(!userKey\) window\.localStorage\.setItem\(themeStorageKey\(null\)/);
  for (const file of [
    "src/components/schools/AccountWorkspace.tsx",
  ]) {
    assert.match(read(file), /gardé sur cet appareil pour ton compte/, file);
  }
});

test("7. libellés français et dates françaises, repli générique", () => {
  assert.equal(supportStatusLabel("en_cours"), "En cours");
  assert.equal(supportStatusLabel("attente_client"), "En attente de votre réponse");
  assert.equal(supportStatusLabel("code_inconnu"), "Statut inconnu");
  assert.equal(supportCategoryLabel("donnees_personnelles"), "Données personnelles");
  assert.equal(attendanceStatusLabel("present"), "Présent");
  assert.equal(attendanceSourceLabel("qr"), "Scan QR");
  assert.equal(attendanceSourceLabel("manual"), "Saisie manuelle");
  assert.equal(paymentValidationLabel("validated"), "Validé");
  assert.equal(apiErrorLabel("snake_case_inconnu", {}, "Repli."), "Repli.");
  assert.equal(formatFrDate("2027-01-02"), "2 janv. 2027");
  assert.equal(formatFrDate(null), "—");
  assert.equal(formatFrDate("pas-une-date"), "—");

  const support = read("src/components/schools/SupportWorkspace.tsx");
  assert.doesNotMatch(support, /<td>\{ticket\.category\}<\/td>|styles\.status\}>\{ticket\.status\}|value=\{status\}>\{status\}<\/option>/);
  const parent = read("src/components/schools/ParentSpace.tsx");
  assert.doesNotMatch(parent, /\{row\.statut\}|\{row\.source\}|\{row\.recu_le\}/);
  const fees = read("src/components/schools/FeeManager.tsx");
  assert.doesNotMatch(fees, /"frais_indisponibles"|"creation_frais_impossible"/);
  assert.match(fees, /formatFrDate\(fee\.echeance\)/);
  const kpi = read("src/components/schools/RoleKpiSection.tsx");
  assert.match(kpi, /label="Dépenses"[^>]*hint="Total des dépenses/);
  assert.doesNotMatch(kpi, /rubrique Vie scolaire|vues de vie scolaire/);
  const accounting = read("src/components/schools/AccountingWorkspace.tsx");
  assert.match(accounting, /formatFrDate\(expense\.date_depense\)/);
  assert.match(accounting, /formatFrDate\(lastReceipt\.date\)/);
});

test("8. plus aucun confirm() natif dans les écrans concernés", () => {
  for (const file of [
    "src/components/dashboard/ManagementViews.tsx",
    "src/components/dashboard/TeachersManager.tsx",
    "src/components/schools/SettingsHub.tsx",
    "src/components/schools/TeacherPayrollWorkspace.tsx",
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /window\.confirm/, file);
    assert.match(source, /useConfirmDialog/, file);
    assert.match(source, /\{confirmDialog\}/, file);
  }
});
