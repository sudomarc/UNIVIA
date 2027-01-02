import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  getSchoolNavigation,
  getSchoolUtilityNavigation,
} from "../src/lib/school-navigation.ts";
import {
  buildCommandItems,
  searchCommandItems,
} from "../src/lib/command-palette.ts";
import {
  STUDENT_LIST_ROLES,
  classIdsFromCourses,
  isScopedStudentListRole,
  studentListColumns,
} from "../src/lib/roster-scope.ts";
import { formatFrDate, formatFrMonth } from "../src/lib/display-labels.ts";
import { handleDemoApi } from "../src/lib/demo-app-api.ts";
import {
  createDemoState,
  DEMO_SLUG,
  DEMO_TEACHER_ID,
} from "../src/lib/demo-app-store.ts";
import type { SchoolRole } from "../src/lib/school-permissions.ts";

/**
 * Findings des 3 cycles de review (2027-01-02) : modale au-dessus de
 * la fiche élève + Échap en pile, roster agent/enseignant scopé sans
 * code_qr, commande dédupliquée par pathname et honnête par rôle,
 * démo Équipe/emploi du temps, visuel (rayons, cibles, dates FR),
 * thème des shells, déconnexion honnête, confirmations qui restent
 * ouvertes en cas d'échec.
 */

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const SLUG = "ecole-test";
function commandFor(role: SchoolRole, pilotMode = true) {
  const navigation = getSchoolNavigation(SLUG, role, pilotMode);
  const extras = [
    ...getSchoolUtilityNavigation(SLUG, role),
    { href: `/${SLUG}/notifications`, label: "Notifications" },
  ].filter((item) => !navigation.some((nav) => nav.href === item.href));
  return buildCommandItems([...navigation, ...extras], role);
}

test("modale au-dessus de la fiche élève, Échap en pile", () => {
  const modalCss = read("src/components/ui/Modal.module.css");
  const workspaceCss = read("src/components/schools/SchoolWorkspace.module.css");
  const z = (css: string, selector: string) => {
    const block = css.slice(css.indexOf(selector));
    return Number(block.match(/z-index:\s*(\d+)/)?.[1]);
  };
  assert.ok(z(modalCss, ".backdrop") > z(workspaceCss, ".studentPanel {"));
  assert.ok(z(modalCss, ".modal {") > z(modalCss, ".backdrop"));

  const modal = read("src/components/ui/Modal.tsx");
  assert.match(modal, /export function hasOpenModal/);
  const panel = read("src/components/schools/StudentPanel.tsx");
  assert.match(panel, /if \(hasOpenModal\(\)\) return;/);
});

test("roster : rôles, colonnes sans code_qr pour enseignant/agent", () => {
  assert.ok(STUDENT_LIST_ROLES.includes("attendance_agent"));
  assert.ok(STUDENT_LIST_ROLES.includes("teacher"));
  assert.ok(!STUDENT_LIST_ROLES.includes("accountant"));
  assert.ok(!STUDENT_LIST_ROLES.includes("admissions"));
  for (const role of ["teacher", "attendance_agent"] as const) {
    assert.ok(isScopedStudentListRole(role));
    assert.ok(!studentListColumns(role).includes("code_qr"), role);
    assert.ok(!studentListColumns(role).includes("email"), role);
  }
  for (const role of ["director", "admin", "registrar"] as const) {
    assert.ok(studentListColumns(role).includes("code_qr"), role);
  }
  assert.deepEqual(
    classIdsFromCourses([
      { classe_id: "a" },
      { classe_id: "a" },
      { classe_id: "b" },
      { classe_id: null },
    ]),
    ["a", "b"]
  );

  const studentsRoute = read("src/app/api/schools/[slug]/students/route.ts");
  assert.match(studentsRoute, /attendance_agent_assignments/);
  assert.match(studentsRoute, /activeAssignedCourseIds/);
  assert.match(studentsRoute, /studentListColumns\(access\.role\)/);
  assert.match(studentsRoute, /scopedClassIds/);

  const attendanceRoute = read("src/app/api/schools/[slug]/attendance/route.ts");
  assert.match(
    attendanceRoute,
    /access\.role === "teacher"[\s\S]*?teacher_id/,
    "GET présences enseignant scopé à ses cours"
  );
});

test("commande : dédup par pathname, Paramètres unique", () => {
  for (const role of [
    "director", "admin", "accountant", "registrar",
    "teacher", "admissions", "attendance_agent",
  ] as SchoolRole[]) {
    const items = commandFor(role);
    const settingsPages = items.filter(
      (item) => item.kind === "page" && item.href.split("?")[0] === `/${SLUG}/settings`
    );
    assert.equal(settingsPages.length, 0, `${role} : page Paramètres doublée`);
    const parametres = searchCommandItems(items, "parametres");
    const hasSettings = ["director", "admin", "accountant", "registrar"].includes(role);
    assert.equal(
      parametres.filter((item) => item.label === "Paramètres").length,
      hasSettings ? 1 : 0,
      `${role} : Paramètres en double ou promis sans section`
    );
  }
});

test("commande : impayés finance seulement, compte/mot de passe, hint par rôle", () => {
  assert.equal(
    searchCommandItems(commandFor("accountant"), "impayes")[0]?.href,
    `/${SLUG}/accounting?vue=a-traiter`
  );
  for (const role of ["director", "admin", "registrar", "teacher"] as SchoolRole[]) {
    assert.equal(
      searchCommandItems(commandFor(role), "impayes").length,
      0,
      `${role} ne doit pas voir Impayés`
    );
  }
  for (const role of ["director", "teacher", "attendance_agent"] as SchoolRole[]) {
    const items = commandFor(role);
    assert.ok(
      searchCommandItems(items, "mot de passe").length > 0,
      `${role} : « mot de passe » introuvable`
    );
    assert.ok(
      searchCommandItems(items, "compte").length > 0,
      `${role} : « compte » introuvable`
    );
    assert.ok(
      searchCommandItems(items, "mon compte").length > 0,
      `${role} : « mon compte » introuvable (page dédupliquée)`
    );
  }
  const hint = (role: SchoolRole) =>
    commandFor(role).find((item) => item.id === "intention:parametres")?.hint;
  assert.match(hint("director") ?? "", /Établissement/);
  assert.match(hint("accountant") ?? "", /Licence/);
  assert.match(hint("registrar") ?? "", /Année scolaire/);
  assert.doesNotMatch(hint("teacher") ?? "", /Établissement|licence/i);
  assert.doesNotMatch(hint("attendance_agent") ?? "", /Établissement|licence/i);
});

test("démo : Équipe écran propre, domicile unique", () => {
  const demo = read("src/components/demo/DemoApp.tsx");
  assert.match(demo, /case "team":/);
  assert.doesNotMatch(demo, /"acces"/);
});

test("démo emploi du temps : PATCH édition/archivage et DELETE cours", () => {
  const state = createDemoState();
  const course = state.courses[0];
  const base = `/api/schools/${DEMO_SLUG}/courses/${course.id}`;

  const edited = handleDemoApi(state, "registrar", "PATCH", base, {
    nom: "Cours renommé",
    classe_id: course.classe_id,
    jour_semaine: course.jour_semaine,
    heure_debut: "09:00",
    heure_fin: "11:00",
    salle: "B2",
    teacher_id: course.teacher_id,
  });
  assert.equal(edited.status, 200);
  const editedCourse = (edited.json as { course: Record<string, unknown> }).course;
  assert.equal(editedCourse.nom, "Cours renommé");
  assert.equal(editedCourse.heure_debut, "09:00");

  // Rôle sans academic_write : refusé.
  assert.equal(
    handleDemoApi(state, "accountant", "PATCH", base, { nom: "X" }).status,
    403
  );

  const archived = handleDemoApi(state, "registrar", "PATCH", base, {
    archived: true,
  });
  assert.equal(archived.status, 200);
  const list = handleDemoApi(
    state, "registrar", "GET", `/api/schools/${DEMO_SLUG}/courses`
  );
  const listed = (list.json as { courses: { id: string }[] }).courses;
  assert.ok(!listed.some((item) => item.id === course.id));

  const other = state.courses.find((item) => item.id !== course.id)!;
  const removed = handleDemoApi(
    state, "director", "DELETE", `/api/schools/${DEMO_SLUG}/courses/${other.id}`
  );
  assert.equal(removed.status, 200);
  assert.ok(!state.courses.some((item) => item.id === other.id));
});

test("démo roster : enseignant scopé sans code_qr, agent sans code_qr", () => {
  const state = createDemoState();
  const teacherClasses = new Set(
    state.courses
      .filter((course) => course.teacher_id === DEMO_TEACHER_ID)
      .map((course) => String(course.classe_id))
  );
  const teacherList = handleDemoApi(
    state, "teacher", "GET",
    `/api/schools/${DEMO_SLUG}/students?page=1&perPage=100`
  );
  assert.equal(teacherList.status, 200);
  const teacherRows = (teacherList.json as { students: Record<string, unknown>[] }).students;
  assert.ok(teacherRows.length > 0);
  for (const row of teacherRows) {
    assert.ok(teacherClasses.has(String(row.classe_id)));
    assert.ok(!("code_qr" in row));
  }

  const agentList = handleDemoApi(
    state, "attendance_agent", "GET",
    `/api/schools/${DEMO_SLUG}/students?page=1&perPage=100`
  );
  assert.equal(agentList.status, 200);
  const agentRows = (agentList.json as { students: Record<string, unknown>[] }).students;
  assert.ok(agentRows.length > 0);
  for (const row of agentRows) assert.ok(!("code_qr" in row));

  assert.equal(
    handleDemoApi(state, "teacher", "GET",
      `/api/schools/${DEMO_SLUG}/students?archived=1`).status,
    403
  );
});

test("visuel : rayons tokenisés, cibles legacy 44, dates FR", () => {
  const globals = read("src/app/globals.css");
  assert.match(globals, /--vc-radius:\s*16px/);
  assert.match(globals, /--vc-radius-lg:\s*22px/);
  for (const file of [
    "src/components/dashboard/Dashboard.module.css",
    "src/components/dashboard/DashboardInsights.module.css",
  ]) {
    assert.doesNotMatch(read(file), /min-height:\s*(34|36|40)px/, file);
  }
  assert.equal(formatFrMonth("2027-01"), "janvier 2027");
  assert.equal(formatFrMonth("nimporte"), "—");
  assert.match(formatFrDate("2027-01-02"), /2 janv\. 2027/);

  const accounting = read("src/app/[slug]/accounting/page.tsx");
  assert.match(accounting, /formatFrDate\(row\.date\)/);
  assert.match(accounting, /paymentValidationLabel\(row\.statut\)/);
  assert.doesNotMatch(accounting, /<td>\{row\.date\}<\/td>/);
  assert.doesNotMatch(accounting, /<td>\{row\.statut\}/);

  const teachers = read("src/components/dashboard/TeachersManager.tsx");
  assert.match(teachers, /formatFrDate\(activity\.activity_date\)/);
  assert.match(teachers, /formatFrMonth\(month\)/);

  const parent = read("src/app/parent/lien/page.tsx");
  assert.match(parent, /attendanceStatusLabel\(row\.statut\)/);
  assert.doesNotMatch(parent, /matricule \?\? consultation\.student\.id/);
});

test("thème shells + déconnexion dashboard honnête", () => {
  assert.match(
    read("src/components/platform/PlatformShell.tsx"),
    /useThemePreference\(email\)/
  );
  assert.match(
    read("src/components/dashboard/Shell.tsx"),
    /useThemePreference\(email\)/
  );
  assert.match(
    read("src/app/dashboard/page.tsx"),
    /email=\{account\?\.user\.email \?\? null\}/
  );
  const shell = read("src/components/dashboard/Shell.tsx");
  assert.match(shell, /if \(!response\.ok\) throw new Error\("logout_failed"\)/);
  assert.match(shell, /logoutError/);
});

test("confirmation : échec propagé, modale reste ouverte, fermetures gardées", () => {
  const modal = read("src/components/ui/Modal.tsx");
  assert.match(modal, /catch \{[\s\S]*?setError\("L'action a échoué/);
  // Le succès seul ferme.
  assert.match(modal, /await request\.onConfirm\(\);\s*\n\s*setRequest\(null\);/);
  for (const file of [
    "src/components/dashboard/ManagementViews.tsx",
    "src/components/dashboard/TeachersManager.tsx",
    "src/components/schools/SettingsHub.tsx",
    "src/components/schools/TeacherPayrollWorkspace.tsx",
  ]) {
    assert.match(read(file), /throw (err|cause);/, file);
  }
  assert.match(
    read("src/components/schools/FeeManager.tsx"),
    /onClose=\{\(\) => \{ if \(!busy\) setShowForm\(false\); \}\}/
  );
  assert.match(
    read("src/components/schools/TeacherPayrollWorkspace.tsx"),
    /onClose=\{\(\) => \{ if \(!busy\) setScanOpen\(false\); \}\}/
  );
});
