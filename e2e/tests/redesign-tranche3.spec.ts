import { expect, test } from '@playwright/test';

/**
 * Refonte disposition 2, tranche 3 : scolarité/comptabilité/finances,
 * classes, admissions, équipe — sur la démo (mêmes composants que
 * l'app, données 100 % synthétiques, aucun appel API réel).
 */

test('comptabilité : encaissement en feuille, confirmation avant, reçu après', async ({ page }) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname.includes('.supabase.co')) apiRequests.push(request.url());
  });

  await page.goto('/demo/etablissement-1#accountant/accounting');
  await expect(page.getByRole('heading', { name: 'Comptabilité', level: 1 })).toBeVisible();
  // Tranche 5 : un sujet à la fois, impayés dans « À traiter ».
  await page.getByRole('tab', { name: /À traiter/ }).click();
  await expect(page.getByRole('heading', { name: 'Impayés à relancer' })).toBeVisible();
  await page.getByRole('tab', { name: 'Opérations' }).click();

  // Rien versé : le règlement s'ouvre en feuille depuis le bouton +.
  await page.getByRole('button', { name: '+ Encaisser' }).click();
  const sheet = page.getByRole('dialog', { name: /Encaisser un règlement/ });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Étape 1 sur 2 · Saisie')).toBeVisible();

  await sheet.getByLabel("Nom ou matricule de l'étudiant").fill('Mamadou');
  await sheet.getByRole('button', { name: 'Rechercher', exact: true }).click();
  await sheet.getByRole('button', { name: /Mamadou Diallo/ }).click();

  await sheet.getByLabel('Montant reçu (GNF)').fill('50000');
  await sheet.getByRole('button', { name: "Vérifier avant d'encaisser" }).click();

  // Confirmation avant : récapitulatif, rien encore enregistré.
  await expect(sheet.getByText('Étape 2 sur 2 · Confirmation')).toBeVisible();
  await expect(sheet.getByText('Total des frais')).toBeVisible();
  await expect(sheet.getByText(/50\s?000 GNF/)).toBeVisible();

  await sheet.getByRole('button', { name: 'Enregistrer le règlement' }).click();

  // Reçu après : montant, élève, terminer.
  await expect(sheet.getByText(/50\s?000 GNF/)).toBeVisible();
  await expect(sheet.getByText(/Mamadou Diallo/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Terminer' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Règlement enregistré' }).first()).toBeVisible();

  expect(apiRequests).toEqual([]);
});

test('validation comptable : Valider ouvre une confirmation, pas un appel direct', async ({ page }) => {
  await page.goto('/demo/etablissement-1#accountant/accounting');
  await page.getByRole('tab', { name: /À traiter/ }).click();
  await expect(page.getByRole('heading', { name: 'Validation', level: 2 })).toBeVisible();

  await page.getByRole('button', { name: 'Valider', exact: true }).first().click();
  const confirm = page.getByRole('dialog', { name: /Valider ce paiement/ });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByText('Montant')).toBeVisible();
  await confirm.getByRole('button', { name: 'Annuler' }).click();
  await expect(confirm).toHaveCount(0);
});

test('scolarité, classes, admissions, équipe : écrans touchés, 3 thèmes, mobile', async ({ page }) => {
  // Scolarité (directeur) : files + à traiter.
  await page.goto('/demo/etablissement-1#director/scolarite');
  await expect(page.getByRole('heading', { name: 'Scolarité', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'À traiter' })).toBeVisible();

  // Classes : liste des classes + cours, bouton +.
  await page.goto('/demo/etablissement-1#director/classes');
  await expect(page.getByRole('heading', { name: 'Classes & cours', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Nouveau cours' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Classes', level: 3 })).toBeVisible();

  // Admissions : file d'abord, catalogue derrière le menu ….
  await page.goto('/demo/etablissement-1#director/admissions');
  await expect(page.getByRole('heading', { name: 'Admissions', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: "Plus d'actions" }).first().click();
  await page.getByRole('menuitem', { name: 'Catalogue public…' }).click();
  const catalogue = page.getByRole('dialog', { name: /Catalogue public/ });
  await expect(catalogue).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(catalogue).toHaveCount(0);

  // Équipe : bouton + Inviter.
  await page.goto('/demo/etablissement-1#director/team');
  await expect(page.getByRole('button', { name: '+ Inviter' }).first()).toBeVisible();

  // 3 thèmes sur la comptabilité (comptable), disposition stable.
  await page.goto('/demo/etablissement-1#accountant/accounting');
  await page.getByRole('tab', { name: 'Opérations' }).click();
  for (const theme of ['clair', 'sombre', 'editorial'] as const) {
    await page.evaluate((value) => {
      document.documentElement.setAttribute('data-theme', value);
    }, theme);
    await expect(page.getByRole('button', { name: '+ Encaisser' })).toBeVisible();
  }
  await page.getByRole('tab', { name: /À traiter/ }).click();
  await expect(page.getByRole('heading', { name: 'Impayés à relancer' })).toBeVisible();
  await page.getByRole('tab', { name: 'Opérations' }).click();

  // Mobile : feuille d'encaissement pleine largeur, commande en bas là.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '+ Encaisser' }).click();
  const sheet = page.getByRole('dialog', { name: /Encaisser un règlement/ });
  await expect(sheet).toBeVisible();
  const box = await sheet.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeLessThanOrEqual(391);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});
