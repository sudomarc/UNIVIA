import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_GLOBAL_STORAGE_KEY,
  THEME_INIT_SCRIPT,
  isThemePreference,
  parseThemeCookie,
  resolveTheme,
  serializeThemeCookie,
  themeStorageKey,
} from "../src/lib/theme.ts";
import {
  getSchoolNavigation,
  getSchoolUtilityNavigation,
  getSchoolWorkspaces,
  workspaceForPathname,
} from "../src/lib/school-navigation.ts";
import {
  buildCommandItems,
  moveCommandSelection,
  searchCommandItems,
} from "../src/lib/command-palette.ts";
import { isFrozenModuleNavigationHref } from "../src/lib/frozen-modules.ts";
import type { SchoolRole } from "../src/lib/school-permissions.ts";

const SLUG = "etablissement-test";
const ROLES: readonly SchoolRole[] = [
  "director",
  "admin",
  "accountant",
  "registrar",
  "teacher",
  "admissions",
  "attendance_agent",
];

/* ---------------- Thèmes ---------------- */

test("thème : résolution Clair/Sombre/Éditorial/Système", () => {
  assert.equal(resolveTheme("clair", true), "clair");
  assert.equal(resolveTheme("sombre", false), "sombre");
  assert.equal(resolveTheme("editorial", true), "editorial");
  assert.equal(resolveTheme("systeme", true), "sombre");
  assert.equal(resolveTheme("systeme", false), "clair");
  // Défaut Clair : rien ne change pour qui n'a pas choisi.
  assert.equal(DEFAULT_THEME_PREFERENCE, "clair");
  assert.equal(isThemePreference("sombre"), true);
  assert.equal(isThemePreference("dark"), false);
  assert.equal(isThemePreference(null), false);
  assert.equal(isThemePreference("clair;evil"), false);
});

test("thème : clé localStorage par utilisateur, sans e-mail en clair", () => {
  const a = themeStorageKey("Directeur@Ecole.example");
  const b = themeStorageKey("comptable@ecole.example");
  assert.notEqual(a, b);
  assert.equal(a, themeStorageKey(" directeur@ecole.example "));
  assert.ok(!a.toLowerCase().includes("directeur"));
  assert.ok(!a.includes("@"));
  assert.equal(themeStorageKey(null), THEME_GLOBAL_STORAGE_KEY);
  assert.equal(themeStorageKey(""), THEME_GLOBAL_STORAGE_KEY);
  assert.equal(themeStorageKey(undefined), THEME_GLOBAL_STORAGE_KEY);
});

test("thème : cookie anti-flash en liste blanche stricte", () => {
  assert.equal(parseThemeCookie("univia-theme=sombre; autre=1"), "sombre");
  assert.equal(parseThemeCookie("autre=1; univia-theme=editorial"), "editorial");
  assert.equal(parseThemeCookie("univia-theme=dark"), null);
  assert.equal(parseThemeCookie("univia-theme="), null);
  assert.equal(parseThemeCookie(""), null);
  assert.match(serializeThemeCookie("sombre", true), /SameSite=Lax; Secure$/);
  assert.doesNotMatch(serializeThemeCookie("clair", false), /Secure/);
  // Le script anti-flash ne peut poser que les 4 choix connus.
  for (const value of ["clair", "sombre", "editorial", "systeme"]) {
    assert.ok(THEME_INIT_SCRIPT.includes(`"${value}"`), value);
  }
  assert.match(THEME_INIT_SCRIPT, /data-theme/);
  assert.match(THEME_INIT_SCRIPT, /prefers-color-scheme: dark/);
});

test("thème : tokens des 3 thèmes dans globals.css, disposition intacte", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  assert.match(css, /html\[data-theme="sombre"\]/);
  assert.match(css, /html\[data-theme="editorial"\]/);
  // Identité gardée : bleu nuit + or en Clair, or en accent Sombre.
  assert.match(css, /--univia-navy: #173b68;/);
  assert.match(css, /--univia-accent: #d9a441;/);
  // Aucun thème ne touche aux cibles tactiles ni aux espacements.
  const dark = css.slice(css.indexOf('html[data-theme="sombre"]'));
  const darkBlock = dark.slice(0, dark.indexOf("\n}\n"));
  assert.doesNotMatch(darkBlock, /--vc-touch|--vc-space/);
  // Primitives d'animation + reduced-motion.
  for (const name of ["u-motion-screen", "u-motion-panel", "u-motion-sheet", "u-motion-menu", "u-motion-toast", "u-cascade", "u-pressable"]) {
    assert.ok(css.includes(`.${name}`), name);
  }
  assert.match(css, /prefers-reduced-motion: reduce/);
  // Layout : script anti-flash, pas de cookies() serveur (site statique).
  const layout = readFileSync("src/app/layout.tsx", "utf8");
  assert.match(layout, /THEME_INIT_SCRIPT/);
  assert.match(layout, /suppressHydrationWarning/);
  assert.doesNotMatch(layout, /cookies\(\)/);
});

/* ---------------- Espaces de travail ---------------- */

test("espaces : rien perdu, rien ajouté, tous rôles et modes pilote", () => {
  for (const role of ROLES) {
    for (const pilotMode of [true, false]) {
      const navigation = getSchoolNavigation(SLUG, role, pilotMode);
      const workspaces = getSchoolWorkspaces(SLUG, role, pilotMode);
      const inWorkspaces = workspaces.flatMap((w) => w.items.map((i) => i.href));
      assert.deepEqual(
        [...inWorkspaces].sort(),
        navigation.map((i) => i.href).sort(),
        `${role} pilot=${pilotMode}`
      );
      assert.equal(new Set(inWorkspaces).size, inWorkspaces.length);
      assert.ok(inWorkspaces.every((href) => !isFrozenModuleNavigationHref(href)));
      // Admissions n'a pas de Pilotage : /dashboard le redirige vers
      // /admissions, son premier espace est l'académique.
      assert.equal(
        workspaces[0].id,
        role === "admissions" ? "academique" : "pilotage",
        `${role} : premier espace`
      );
    }
  }
});

test("espaces : libellés disposition 2, QR dans Présence, aucun doublon", () => {
  const director = getSchoolWorkspaces(SLUG, "director", true);
  assert.deepEqual(
    director.map((w) => w.label),
    ["Pilotage", "Élèves & académique", "Présence", "Finances", "Administration", "Rapports", "Assistance"]
  );
  const presence = director.find((w) => w.id === "presence");
  assert.deepEqual(
    presence?.items.map((i) => i.href).sort(),
    [`/${SLUG}/attendance`, `/${SLUG}/qr`]
  );
  const all = director.flatMap((w) => w.items.map((i) => i.href));
  assert.equal(all.filter((href) => href.endsWith("/dashboard")).length, 1);
  assert.ok(!all.some((href) => href.endsWith("/library")));
  assert.equal(
    workspaceForPathname(director, `/${SLUG}/attendance`)?.id,
    "presence"
  );
  // Paramètres retrouve l'espace Administration (entrée Équipe).
  assert.equal(workspaceForPathname(director, `/${SLUG}/settings`)?.id, "administration");
  assert.equal(workspaceForPathname(director, `/${SLUG}/admissions`)?.id, "academique");
  assert.equal(workspaceForPathname(director, `/${SLUG}/teachers/payroll`)?.id, "finances");

  const accountant = getSchoolWorkspaces(SLUG, "accountant", true);
  assert.deepEqual(
    accountant.map((w) => w.id),
    ["pilotage", "finances", "rapports", "assistance"]
  );
});

/* ---------------- Barre de commande ---------------- */

function commandFor(role: SchoolRole, pilotMode = true) {
  const navigation = getSchoolNavigation(SLUG, role, pilotMode);
  const utility = getSchoolUtilityNavigation(SLUG, role);
  const seen = new Set(navigation.map((i) => i.href));
  const extras = [
    ...utility,
    { href: `/${SLUG}/notifications`, label: "Notifications" },
  ].filter((i) => !seen.has(i.href));
  return buildCommandItems([...navigation, ...extras], role);
}

test("commande : intentions réelles vers les routes du rôle", () => {
  const director = commandFor("director");
  const find = (items: ReturnType<typeof commandFor>, query: string) =>
    searchCommandItems(items, query)[0];

  assert.equal(find(director, "présence")?.href, `/${SLUG}/attendance`);
  assert.equal(find(director, "scanner")?.href, `/${SLUG}/attendance`);
  // Impayés = finance seulement : pas de cible honnête pour la
  // direction (Rapports n'est qu'un agrégat), intention absente.
  assert.equal(searchCommandItems(director, "impayés").length, 0);
  assert.equal(find(director, "thème")?.href, `/${SLUG}/account`);
  assert.equal(find(director, "equipe")?.href, `/${SLUG}/settings?section=acces`);

  const accountant = commandFor("accountant");
  assert.equal(find(accountant, "impayes")?.href, `/${SLUG}/accounting?vue=a-traiter`);
  assert.equal(find(accountant, "encaisser")?.href, `/${SLUG}/accounting?vue=operations`);
  // Le comptable n'a ni présence ni notes : aucune intention inventée.
  assert.equal(searchCommandItems(accountant, "scanner").length, 0);
  assert.equal(searchCommandItems(accountant, "notes").length, 0);

  // En pilote les notes sont gelées : aucune promesse Notes, même
  // pour l'enseignant ; hors pilote, la grille de saisie répond.
  const teacher = commandFor("teacher");
  assert.equal(searchCommandItems(teacher, "notes").length, 0);
  assert.equal(find(commandFor("teacher", false), "notes")?.href, `/${SLUG}/grades`);

  const registrar = commandFor("registrar");
  // En pilote, la fiche élève vit sur QR (Scolarité gelée).
  assert.equal(find(registrar, "élèves")?.href, `/${SLUG}/qr`);
  assert.equal(find(commandFor("registrar", false), "élèves")?.href, `/${SLUG}/scolarite`);
  assert.equal(find(registrar, "cartes qr")?.href, `/${SLUG}/qr`);

  // Agent de pointage : le pointage vit sur Présences, plus sur
  // Aujourd'hui ; libellé honnête, mot-clé scanner conservé.
  const agent = commandFor("attendance_agent");
  assert.equal(find(agent, "scanner")?.href, `/${SLUG}/attendance`);
  assert.equal(find(agent, "scanner")?.label, "Pointer une présence");
  assert.equal(searchCommandItems(agent, "rapports").length, 0);
});

test("commande : aucune cible hors navigation du rôle, aucun module gelé", () => {
  for (const role of ROLES) {
    for (const pilotMode of [true, false]) {
      const allowed = new Set([
        ...getSchoolNavigation(SLUG, role, pilotMode).map((i) => i.href),
        ...getSchoolUtilityNavigation(SLUG, role).map((i) => i.href),
        `/${SLUG}/notifications`,
      ]);
      for (const item of commandFor(role, pilotMode)) {
        // Liens profonds (?vue=, ?section=) : le chemin de base doit
        // être dans la navigation du rôle.
        assert.ok(allowed.has(item.href.split("?")[0]), `${role} -> ${item.href}`);
        assert.ok(!isFrozenModuleNavigationHref(item.href));
      }
    }
  }
});

test("commande : recherche accents/casse, multi-mots, requête vide, clavier", () => {
  const items = commandFor("director");
  assert.ok(searchCommandItems(items, "PRESENCE").length > 0);
  assert.equal(searchCommandItems(items, "impayes").length, 0);
  assert.equal(searchCommandItems(items, "notes introuvable").length, 0);
  const empty = searchCommandItems(items, "");
  assert.ok(empty.length > 0 && empty[0].kind === "intention");
  assert.ok(searchCommandItems(items, "a", 3).length <= 3);

  assert.equal(moveCommandSelection(0, 1, 5), 1);
  assert.equal(moveCommandSelection(4, 1, 5), 0);
  assert.equal(moveCommandSelection(0, -1, 5), 4);
  assert.equal(moveCommandSelection(-1, 1, 5), 0);
  assert.equal(moveCommandSelection(-1, -1, 5), 4);
  assert.equal(moveCommandSelection(0, 1, 0), -1);
});

test("shell : menu unique, commande permanente, clavier, thème du compte", () => {
  const shell = readFileSync("src/components/schools/SchoolShell.tsx", "utf8");
  assert.match(shell, /aria-label="Navigation de l'établissement"/);
  assert.match(shell, /Que veux-tu faire \?/);
  assert.match(shell, /event\.key\.toLowerCase\(\) === "k"/);
  assert.match(shell, /ArrowDown/);
  assert.match(shell, /aria-activedescendant/);
  assert.match(shell, /useThemePreference\(email\)/);
  assert.match(shell, /getSchoolWorkspaces\(slug, role, pilotMode/);
  assert.match(shell, /buildCommandItems\(\[\.\.\.navigation, \.\.\.extras\], role\)/);
  // Sélecteur présent dans Mon compte et Paramètres.
  assert.match(readFileSync("src/components/schools/AccountWorkspace.tsx", "utf8"), /ThemeSelector/);
  assert.match(readFileSync("src/components/schools/SettingsHub.tsx", "utf8"), /ThemeSelector/);
});
