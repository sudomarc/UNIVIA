import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

/**
 * Refonte disposition 2, tranche 4 : paramètres par rôle, abonnement
 * lecture seule, rapports, support, portails élève/parent lecture
 * seule, notifications, compte. Audit tokens : zéro couleur en dur
 * sur tout src/components/schools + portails, hors exceptions
 * justifiées (impression cartes QR, zone calme scanner, aperçu
 * physique des thèmes).
 */

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const HEX = /#[0-9a-fA-F]{3,8}\b/g;
const RGB = /rgba?\(/g;

/** Couleurs réelles (les références d'issues #123 en commentaire exclues). */
function hardcodedColors(css: string): string[] {
  const withoutComments = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
  return [
    ...(withoutComments.match(HEX) ?? []),
    ...(withoutComments.match(RGB) ?? []),
  ];
}

test("audit tokens : zéro couleur en dur dans schools + portails, hors exceptions", () => {
  const dir = new URL("../src/components/schools/", import.meta.url);
  const allowed: Record<string, string[]> = {
    // Carte QR imprimée : couleurs physiques constantes, aperçu = impression.
    "QrCardsWorkspace.module.css": [
      "#fff", "#173b68", "#fff", "#f0f0f3", "#515154",
      "#1d1d1f", "#515154", "#edf1f5", "#6e6e73",
    ],
    // Impression cartes QR + zone calme QR du panneau élève.
    "SchoolWorkspace.module.css": ["#ccc", "#173B68", "#fff"],
  };
  for (const file of readdirSync(dir)) {
    if (!/\.(css|tsx)$/.test(file)) continue;
    const colors = hardcodedColors(read(`src/components/schools/${file}`));
    assert.deepEqual(
      [...colors].sort(),
      [...(allowed[file] ?? [])].sort(),
      `${file} : couleurs en dur inattendues ${colors.join(", ")}`
    );
  }
  // Portails hors schools : lien parent, candidature.
  for (const file of [
    "src/app/parent/lien/lien.module.css",
    "src/app/candidature/candidate-auth.module.css",
    "src/components/demo/DemoApp.module.css",
  ]) {
    assert.deepEqual(hardcodedColors(read(file)), [], file);
  }
  // Seule exception UI : pastilles d'aperçu physique des thèmes.
  const swatches = hardcodedColors(read("src/components/ui/ThemeSelector.module.css"));
  assert.equal(swatches.length, 8);
});

test("audit tokens étendu : plateforme, candidat, dashboard legacy, marque, tarifs, setup", () => {
  // Exceptions justifiées, physiques ou identité de marque :
  // - zone calme QR blanche (lisibilité du code dans tous les thèmes) ;
  // - couleurs du QR généré au setup (modules sombres sur fond clair) ;
  // - tuile/coche du logo (identité, le texte suit currentColor).
  const allowed: Record<string, string[]> = {
    "src/components/dashboard/Management.module.css": ["#fff"],
    "src/app/setup/setup.module.css": ["#fff"],
    "src/app/setup/SetupClient.tsx": ["#102b49", "#ffffff"],
    "src/components/brand/UniviaLogo.tsx": [
      "#ffffff", "#173b68", "#173b68", "#ffffff", "#d9a441", "#ffffff",
    ],
  };
  const dirs = [
    "src/components/platform",
    "src/components/admissions",
    "src/components/dashboard",
    "src/components/brand",
    "src/app/tarifs",
    "src/app/setup",
  ];
  for (const dir of dirs) {
    for (const file of readdirSync(new URL(`../${dir}/`, import.meta.url))) {
      if (!/\.(css|tsx)$/.test(file)) continue;
      const path = `${dir}/${file}`;
      const colors = hardcodedColors(read(path));
      assert.deepEqual(
        [...colors].sort(),
        [...(allowed[path] ?? [])].sort(),
        `${path} : couleurs en dur inattendues ${colors.join(", ")}`
      );
    }
  }
  // Le texte du logo horizontal suit le thème, le setup est en light.
  assert.match(read("src/components/brand/UniviaLogo.tsx"), /"currentColor"/);
  const setup = read("src/app/setup/SetupClient.tsx");
  assert.equal(setup.match(/UniviaLogo variant="light"/g)?.length, 2);
});

test("paramètres : sections par rôle, cascade, transition, tons tokenisés", () => {
  const hub = read("src/components/schools/SettingsHub.tsx");
  assert.match(hub, /u-cascade/);
  assert.match(hub, /u-motion-screen/);
  assert.match(hub, /ThemeSelector/);
  // Licence et formule en lecture seule, rôles bornés (en-tête du fichier).
  assert.match(hub, /Licence et formule en lecture seule/);
  const css = read("src/components/schools/SettingsHub.module.css");
  assert.match(css, /var\(--univia-tone-navy\)/);
  assert.match(css, /var\(--univia-on-primary\)/);
  assert.doesNotMatch(css, /background-position/);
  const globals = read("src/app/globals.css");
  for (const tone of ["navy", "blue", "teal", "gold", "slate", "red", "gray", "indigo", "green"]) {
    // Définie en Clair et redéfinie en Sombre.
    const count = globals.match(new RegExp(`--univia-tone-${tone}:`, "g")) ?? [];
    assert.equal(count.length, 2, `tone ${tone} clair + sombre`);
  }
});

test("abonnement : lecture seule stricte, cascade, compteurs, réessai", () => {
  const src = read("src/components/schools/SubscriptionWorkspace.tsx");
  assert.match(src, /Formule en lecture seule/);
  // Aucune action d'écriture : seul « Actualiser » dans le menu ….
  assert.match(src, /label: "Actualiser"/);
  assert.doesNotMatch(src, /method: "(POST|PATCH|PUT|DELETE)"/);
  assert.match(src, /u-cascade-row/);
  assert.match(src, /CountUp/);
  assert.match(src, /Réessayer/);
  assert.match(src, /Aucun abonnement/);
});

test("rapports et support : compteurs, cascade, états, bouton +", () => {
  const reports = read("src/components/schools/ReportsWorkspace.tsx");
  assert.match(reports, /CountUp/);
  assert.match(reports, /u-cascade-row/);
  assert.match(reports, /Réessayer/);
  assert.match(reports, /Aucun rapport mensuel/);
  const support = read("src/components/schools/SupportWorkspace.tsx");
  assert.match(support, /\+ Nouvelle demande/);
  assert.match(support, /skeletonList/);
  assert.match(support, /Réessayer/);
  assert.match(support, /u-cascade-row/);
});

test("notifications et compte : cascade, réessai, thème gardé", () => {
  const notifs = read("src/components/schools/NotificationCenter.tsx");
  assert.match(notifs, /u-cascade-row/);
  assert.match(notifs, /Réessayer/);
  assert.match(notifs, /Rien ici/);
  const account = read("src/components/schools/AccountWorkspace.tsx");
  assert.match(account, /ThemeSelector/);
  assert.match(account, /u-motion-screen/);
  // Paramètres ouvert à tous les rôles staff, texte exact par rôle.
  assert.match(account, /settingsHint/);
  assert.doesNotMatch(account, /canOpenSettings/);
});

test("portails élève/parent : consultation uniquement, squelettes, cascade", () => {
  const student = read("src/components/schools/StudentPortal.tsx");
  assert.match(student, /Consultation uniquement/);
  assert.match(student, /skeletonLine/);
  assert.match(student, /u-cascade/);
  assert.match(student, /CountUp/);
  // Aucune écriture depuis le portail élève (téléchargement seul).
  assert.doesNotMatch(student, /method: "(POST|PATCH|PUT|DELETE)"/);
  const parent = read("src/components/schools/ParentSpace.tsx");
  assert.match(parent, /Consultation uniquement/);
  assert.match(parent, /skeletonLine/);
  assert.match(parent, /u-cascade/);
  assert.doesNotMatch(parent, /method: "(POST|PATCH|PUT|DELETE)"/);
  for (const file of ["GuardianResults", "GuardianMonthlyReports"]) {
    const src = read(`src/components/schools/${file}.tsx`);
    assert.match(src, /skeletonLine/, file);
    assert.doesNotMatch(src, />Chargement/, file);
  }
});
