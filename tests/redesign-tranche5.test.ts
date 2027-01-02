import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseResume,
  pinnedActions,
  resumeItemForPathname,
  resumeStorageKey,
  serializeResume,
  RESUME_MAX_AGE_MS,
} from "../src/lib/resume.ts";
import {
  ACCOUNTING_VIEWS,
  isAccountingViewId,
} from "../src/lib/accounting-views.ts";
import { getSchoolNavigation } from "../src/lib/school-navigation.ts";
import type { SchoolRole } from "../src/lib/school-permissions.ts";

/**
 * Refonte disposition 2, tranche 5 (polish) : reprise « où tu
 * étais » par utilisateur, actions épinglées par rôle, Comptabilité
 * en sous-vues, contrastes des 3 thèmes, animations transform/
 * opacity, cibles 44px.
 */

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const ROLES: SchoolRole[] = [
  "director", "admin", "accountant", "registrar",
  "teacher", "admissions", "attendance_agent",
];

test("reprise : clé par compte + établissement, jamais l'e-mail en clair", () => {
  const key = resumeStorageKey("Directeur@Ecole.example", "ecole-1");
  assert.ok(key);
  assert.ok(!key.includes("Directeur"));
  assert.ok(!key.includes("@"));
  assert.notEqual(key, resumeStorageKey("autre@ecole.example", "ecole-1"));
  assert.notEqual(key, resumeStorageKey("directeur@ecole.example", "ecole-2"));
  // Sans compte connu : aucune reprise (appareil partagé).
  assert.equal(resumeStorageKey(null, "ecole-1"), null);
  assert.equal(resumeStorageKey("", "ecole-1"), null);
});

test("reprise : relecture validée contre la navigation du rôle", () => {
  const items = getSchoolNavigation("ecole-1", "accountant", true);
  const now = 1_800_000_000_000;
  const entry = {
    href: "/ecole-1/accounting",
    label: "Libellé falsifié",
    workspace: "Finances",
    at: now - 60_000,
  };
  const parsed = parseResume(serializeResume(entry), items, now);
  // Le libellé vient de la navigation, pas du stockage.
  assert.equal(parsed?.label, "Comptabilité");
  assert.equal(parsed?.workspace, "Finances");

  // Hors rôle, autre établissement, query, dashboard, malformé : rien.
  for (const href of [
    "/ecole-1/qr",
    "/autre-ecole/accounting",
    "/ecole-1/accounting?eleve=123",
    "/ecole-1/dashboard",
    "https://exemple.invalid/accounting",
  ]) {
    assert.equal(
      parseResume(serializeResume({ ...entry, href }), items, now),
      null,
      href
    );
  }
  assert.equal(parseResume("pas du json", items, now), null);
  assert.equal(parseResume(null, items, now), null);
  // Trop vieille ou datée dans le futur : rien.
  assert.equal(
    parseResume(
      serializeResume({ ...entry, at: now - RESUME_MAX_AGE_MS - 1 }),
      items,
      now
    ),
    null
  );
  assert.equal(
    parseResume(serializeResume({ ...entry, at: now + 60_000 }), items, now),
    null
  );
});

test("reprise : seul un écran de navigation hors Aujourd'hui s'enregistre", () => {
  const items = getSchoolNavigation("ecole-1", "director", true);
  assert.equal(
    resumeItemForPathname("/ecole-1/attendance", items)?.label,
    "Présences"
  );
  assert.equal(resumeItemForPathname("/ecole-1/dashboard", items), null);
  assert.equal(resumeItemForPathname("/ecole-1/grades", items), null);
});

test("actions épinglées : jamais hors navigation du rôle, pilote compris", () => {
  for (const role of ROLES) {
    for (const pilotMode of [true, false]) {
      const items = getSchoolNavigation("ecole-1", role, pilotMode);
      const hrefs = new Set(items.map((item) => item.href.split("?")[0]));
      const pinned = pinnedActions(role, items);
      assert.ok(pinned.length > 0, `${role} pilote=${pilotMode}`);
      for (const item of pinned) {
        // Intentions profondes : le chemin de base est dans la nav.
        assert.ok(hrefs.has(item.href.split("?")[0]), `${role} ${item.href}`);
        assert.ok(!item.href.endsWith("/dashboard"), `${role} ${item.href}`);
      }
      assert.equal(new Set(pinned.map((item) => item.href)).size, pinned.length);
    }
  }
  // Le comptable ne voit ni scanner ni notes épinglés.
  const accountant = pinnedActions(
    "accountant",
    getSchoolNavigation("ecole-1", "accountant", true)
  ).map((item) => item.href);
  assert.deepEqual(accountant, [
    "/ecole-1/accounting?vue=operations",
    "/ecole-1/accounting?vue=a-traiter",
    "/ecole-1/reports",
  ]);
  // Agent de pointage : Présences d'abord, son pointage y vit.
  const agent = pinnedActions(
    "attendance_agent",
    getSchoolNavigation("ecole-1", "attendance_agent", true)
  );
  assert.ok(agent[0].href.endsWith("/attendance"));
});

test("comptabilité : 5 sous-vues, un sujet à la fois, panneaux montés", () => {
  assert.deepEqual(
    ACCOUNTING_VIEWS.map((view) => view.id),
    ["synthese", "operations", "a-traiter", "rapport", "frais"]
  );
  assert.ok(isAccountingViewId("a-traiter"));
  assert.ok(!isAccountingViewId("tout"));
  assert.ok(!isAccountingViewId(null));

  const segments = read("src/components/schools/AccountingSegments.tsx");
  assert.match(segments, /role="tablist"/);
  assert.match(segments, /hidden=\{view !== item\.id\}/);
  assert.match(segments, /ArrowRight/);
  // Vraie page et démo regroupent les mêmes sections, rien de perdu.
  for (const path of [
    "src/app/[slug]/accounting/page.tsx",
    "src/components/demo/DemoApp.tsx",
  ]) {
    const source = read(path);
    assert.match(source, /AccountingSegments/, path);
    for (const view of ["synthese", "operations", "rapport", "frais"]) {
      assert.match(source, new RegExp(`${view}:`), `${path} ${view}`);
    }
    assert.match(source, /"a-traiter":/, path);
    for (const section of [
      "PaymentValidationQueue",
      "OverdueBulkRelance",
      "FeeObligationGeneration",
      "PaymentMethodAdmin",
      "InstallmentPlanManager",
      "ScholarshipDocuments",
      "AccountingWorkspace",
    ]) {
      assert.match(source, new RegExp(section), `${path} ${section}`);
    }
  }
});

/** Tokens d'un thème depuis globals.css (Éditorial hérite de Clair). */
function themeTokens(theme: "clair" | "sombre" | "editorial") {
  const css = read("src/app/globals.css");
  const block = (selector: string) => {
    const start = css.indexOf(selector);
    assert.ok(start >= 0, selector);
    const open = css.indexOf("{", start);
    const close = css.indexOf("\n}", open);
    return css.slice(open, close);
  };
  const tokens = new Map<string, string>();
  const apply = (text: string) => {
    for (const match of text.matchAll(
      /(--univia-[a-z-]+):\s*(#[0-9a-fA-F]{6}|rgba?\([^)]+\))\s*;/g
    )) {
      tokens.set(match[1], match[2]);
    }
  };
  apply(block(":root {"));
  if (theme !== "clair") apply(block(`html[data-theme="${theme}"]`));
  return tokens;
}

/** Compose un rgba sur la surface du thème, sinon renvoie le hex. */
function composite(value: string, surfaceHex: string): string {
  const rgba = value.match(
    /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\)/
  );
  if (!rgba) return value;
  const alpha = Number(rgba[4]);
  const mix = (fg: number, bg: number) =>
    Math.round(fg * alpha + bg * (1 - alpha))
      .toString(16)
      .padStart(2, "0");
  const bg = [1, 3, 5].map((index) =>
    parseInt(surfaceHex.slice(index, index + 2), 16)
  );
  return `#${mix(Number(rgba[1]), bg[0])}${mix(Number(rgba[2]), bg[1])}${mix(Number(rgba[3]), bg[2])}`;
}

function luminance(hex: string): number {
  const channel = (value: number) => {
    const srgb = value / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const r = channel(parseInt(hex.slice(1, 3), 16));
  const g = channel(parseInt(hex.slice(3, 5), 16));
  const b = channel(parseInt(hex.slice(5, 7), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("contrastes : texte lisible dans les 3 thèmes (WCAG AA 4.5)", () => {
  const pairs: [string, string][] = [
    ["--univia-ink", "--univia-surface"],
    ["--univia-ink", "--univia-canvas"],
    ["--univia-ink-soft", "--univia-surface"],
    ["--univia-ink-muted", "--univia-surface"],
    ["--univia-navy", "--univia-surface"],
    ["--univia-blue", "--univia-surface"],
    ["--univia-on-primary", "--univia-navy"],
    ["--univia-accent-ink", "--univia-surface"],
    ["--univia-success", "--univia-success-bg"],
    ["--univia-danger", "--univia-danger-bg"],
    ["--univia-warning", "--univia-warning-bg"],
  ];
  for (const theme of ["clair", "sombre", "editorial"] as const) {
    const tokens = themeTokens(theme);
    for (const [fg, bg] of pairs) {
      const fgValue = tokens.get(fg);
      const bgValue = tokens.get(bg);
      assert.ok(fgValue && bgValue, `${theme} ${fg}/${bg} token manquant`);
      const surface = tokens.get("--univia-surface") ?? "#ffffff";
      const ratio = contrast(
        composite(fgValue, surface),
        composite(bgValue, surface)
      );
      assert.ok(
        ratio >= 4.5,
        `${theme} ${fg} sur ${bg} : ${ratio.toFixed(2)} < 4.5`
      );
    }
  }
});

test("perf : barres en transform, aucune transition de largeur", () => {
  for (const path of [
    "src/components/dashboard/DashboardInsights.module.css",
    "src/components/dashboard/DirectorDashboardLive.module.css",
    "src/components/dashboard/RoleDashboardInsights.module.css",
    "src/components/schools/AccountingSegments.module.css",
    "src/components/schools/SchoolShell.module.css",
  ]) {
    const css = read(path);
    assert.ok(!/transition:[^;]*\b(width|height|top|left|margin|padding)\b/.test(css), path);
  }
  for (const path of [
    "src/components/dashboard/DashboardInsights.tsx",
    "src/components/dashboard/DirectorDashboardLive.tsx",
    "src/components/dashboard/RoleDashboardInsights.tsx",
  ]) {
    assert.ok(!read(path).includes("style={{ width:"), path);
  }
});

test("a11y : cibles 44px et lien d'évitement dans le shell", () => {
  const shell = read("src/components/schools/SchoolShell.tsx");
  assert.match(shell, /Aller au contenu/);
  assert.match(shell, /id="univia-main"/);
  const workspace = read("src/components/schools/SchoolWorkspace.module.css");
  assert.match(workspace, /\.notificationActions button \{ min-height: 44px;/);
  const segments = read(
    "src/components/schools/AccountingSegments.module.css"
  );
  assert.match(segments, /\.tab \{[^}]*min-height: 44px;/s);
  const settings = read("src/components/schools/SettingsHub.module.css");
  assert.match(settings, /\.toggle::after/);
});
