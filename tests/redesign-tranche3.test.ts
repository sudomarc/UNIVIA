import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Refonte disposition 2, tranche 3 : scolarité/comptabilité/finances,
 * classes/emploi du temps, admissions, équipe/enseignants.
 * Assertions sur les sources (même style que les tranches 1-2) :
 * encaissement en feuille avec confirmation avant/après, rien versé,
 * tokens des 3 thèmes, états vide/chargement/erreur.
 */

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const HEX = /#[0-9a-fA-F]{3,8}\b/g;

test("comptabilité : encaissement en feuille, confirmation avant et reçu après", () => {
  const src = read("src/components/schools/AccountingWorkspace.tsx");
  // Boutons + en en-tête, plus de formulaire règlement versé sur l'écran.
  assert.match(src, /\+ Encaisser/);
  assert.match(src, /\+ Dépense/);
  assert.doesNotMatch(src, /financialGrid/);
  // Trois étapes dans la feuille.
  assert.match(src, /paymentStep === "saisie"/);
  assert.match(src, /paymentStep === "confirmation"/);
  assert.match(src, /paymentStep === "recu"/);
  assert.match(src, /Étape 1 sur 2 · Saisie/);
  assert.match(src, /Étape 2 sur 2 · Confirmation/);
  assert.match(src, /Vérifie avant d'enregistrer\. Rien n'est encore encaissé\./);
  // Récapitulatif avant : élève, frais, total, date, montant reçu.
  assert.match(src, /summaryList/);
  assert.match(src, /Total des frais/);
  assert.match(src, /Montant reçu/);
  // Reçu après : anneau succès, montant, encaisser un autre / terminer.
  assert.match(src, /successRing/);
  assert.match(src, /Encaisser un autre/);
  assert.match(src, /lastReceipt/);
  // Le doublon reste une confirmation explicite, jamais silencieux.
  assert.match(src, /Confirmer le règlement malgré le doublon/);
  assert.match(src, /confirm_duplicate: confirmDuplicate/);
  // Même API tenant qu'avant, aucune logique métier déplacée côté client.
  assert.match(src, /\/accounting`|`\/api\/schools\/\$\{encodeURIComponent\(slug\)\}\/accounting`/);
  assert.match(src, /lookup\?q=/);
  // Chargement squelette pendant la recherche d'élèves.
  assert.match(src, /skeletonList/);
  // Registre des dépenses conservé, lignes en cascade.
  assert.match(src, /Registre des dépenses/);
  assert.match(src, /u-cascade-row/);
});

test("validation comptable : confirmation avant validation unitaire aussi", () => {
  const src = read("src/components/schools/PaymentValidationQueue.tsx");
  assert.match(src, /Valider ce paiement \?/);
  assert.match(src, /Confirmer la validation/);
  assert.match(src, /summaryList/);
  // Le clic Valider ouvre la confirmation, il n'appelle plus l'API direct.
  assert.match(src, /onClick=\{\(\) => setValidating\(item\)\}/);
  // Rejet toujours avec motif obligatoire, masse toujours confirmée.
  assert.match(src, /Motif obligatoire pour rejeter/);
  assert.match(src, /Valider ces paiements \?/);
});

test("impayés : squelette, erreur avec réessai, cascade, ancienneté lisible", () => {
  const src = read("src/components/schools/OverdueBulkRelance.tsx");
  assert.match(src, /skeletonList/);
  assert.doesNotMatch(src, />Chargement…</);
  assert.match(src, /Réessayer/);
  assert.match(src, /u-cascade/);
  assert.match(src, /j de retard/);
  assert.match(src, /Aucun impayé/);
  // Confirmation avant relance et envoi simulé honnête conservés.
  assert.match(src, /Relancer ces impayés \?/);
  assert.match(src, /envoi simulé/i);
});

test("emploi du temps : feuilles, menu …, confirmation, zéro couleur en dur", () => {
  const src = read("src/components/schools/TimetableManager.tsx");
  assert.match(src, /\+ Créneau/);
  assert.match(src, /Gérer les salles…/);
  assert.match(src, /ActionMenu/);
  assert.match(src, /Supprimer ce créneau \?/);
  // Plus de confirm() natif ni de formulaires versés.
  assert.doesNotMatch(src, /\bconfirm\(/);
  assert.doesNotMatch(src, /style=\{\{ margin: 0/);
  assert.match(src, /EmptyState/);
  const css = read("src/components/schools/TimetableManager.module.css");
  assert.equal(css.match(HEX), null, "aucune couleur hex en dur");
  assert.match(css, /min-height: 44px/);
  assert.match(css, /var\(--univia-font-display\)/);
  assert.match(css, /prefers-reduced-motion/);
});

test("classes : liste des classes, compteurs animés, squelette, réessai", () => {
  const src = read("src/components/schools/AcademicStructureManager.tsx");
  assert.match(src, /\+ Nouveau cours/);
  assert.match(src, /\+ Nouvelle classe/);
  assert.match(src, /CountUp/);
  assert.match(src, /skeletonList/);
  assert.match(src, /Réessayer/);
  assert.match(src, /Aucune classe/);
  assert.match(src, /u-cascade/);
});

test("admissions : catalogue et workflows derrière le menu …, en feuille", () => {
  const src = read("src/components/schools/AdmissionsWorkspace.tsx");
  assert.match(src, /Catalogue public…/);
  assert.match(src, /Workflows d'admission…/);
  assert.match(src, /adminSheet === "catalogue"/);
  assert.match(src, /adminSheet === "workflows"/);
  // Garde rôle du workflow conservée dans la feuille.
  assert.match(src, /roleCanAccess\(role, "admissions_write"\)/);
  assert.match(src, /CountUp/);
  assert.match(src, /Réessayer/);
  assert.match(src, /Chargement du dossier/);
});

test("équipe/enseignants/finances : boutons +, cascade, états", () => {
  const team = read("src/components/schools/TeamManager.tsx");
  assert.match(team, /\+ Inviter/);
  assert.match(team, /skeletonList/);
  assert.match(team, /Réessayer/);
  const teacher = read("src/components/schools/TeacherWorkspace.tsx");
  assert.match(teacher, /\+ Nouvelle séance/);
  assert.match(teacher, /u-cascade-row/);
  for (const file of [
    "FeeManager",
    "InstallmentPlanManager",
    "PaymentMethodAdmin",
    "ScholarshipDocuments",
    "TeacherPayrollWorkspace",
    "TeachingSessions",
    "StudentCreditPanel",
    "ScolariteTreatment",
    "ProgressionCohort",
  ]) {
    const src = read(`src/components/schools/${file}.tsx`);
    assert.match(src, /u-cascade-row/, `${file} : lignes en cascade`);
  }
  assert.match(read("src/components/schools/FeeManager.tsx"), /\+ Nouvelle grille/);
  assert.match(read("src/components/schools/TeachingSessions.tsx"), /\+ Nouvelle séance/);
});

test("tokens : SchoolWorkspace ne garde que impression cartes et zone calme QR", () => {
  const css = read("src/components/schools/SchoolWorkspace.module.css");
  const hexes = css.match(HEX) ?? [];
  // #ccc + #173B68 (impression cartes QR), #fff (zone calme QR).
  // Les références d'issues (#550…) sont des commentaires, pas des couleurs.
  const colors = hexes.filter((hex) => !/^#\d{3}$/.test(hex));
  assert.deepEqual([...new Set(colors)].sort(), ["#173B68", "#ccc", "#fff"]);
  // Squelette en opacité uniquement, plus de background-position.
  assert.doesNotMatch(css, /background-position/);
  assert.match(css, /skeletonPulse/);
  // Titres de panneau serif en Éditorial.
  assert.match(css, /\.panelTitle \{[^}]*font-family: var\(--univia-font-display\)/s);
  // Confirmation avant/après partagée.
  assert.match(css, /\.summaryList/);
  assert.match(css, /\.receiptAmount/);
});
