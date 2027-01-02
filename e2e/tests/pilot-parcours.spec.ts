import { expect, test } from '@playwright/test';

/**
 * Parcours pilote synthétique mocké (#420, volet automatisé).
 *
 * Login fictif (Demo 1, aucun compte Auth) → carte QR fictive →
 * pointage local simulant le scan → présence dans le registre →
 * vue direction. Données 100 % fictives, aucune requête Supabase.
 *
 * Ce test complète et ne remplace PAS l'UAT Android réel de Patrick
 * (#420) : caméra, carte imprimée, hors-ligne et resynchronisation
 * restent à prouver sur un vrai téléphone.
 *
 * Lancement (commande séparée, hors `npm test`) :
 *   npx playwright install chromium   # une fois, télécharge le navigateur
 *   npm run test:e2e
 * Sans navigateur installé, le harnais léger
 * tests/e2e-pilot-mocked.test.ts couvre la même logique métier.
 */
test('parcours pilote mocké : login fictif, carte QR, pointage, présence, vue direction', async ({
  page,
}) => {
  const supabaseRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('.supabase.co')) supabaseRequests.push(request.url());
  });

  // 1. Login fictif : la page de connexion expose Demo 1 sans identifiants.
  await page.goto('/login');
  await page.getByRole('link', { name: /Explorer Demo 1/ }).click();
  await expect(page).toHaveURL(/\/demo\/etablissement-1$/);
  await expect(page.getByRole('heading', { name: "Aujourd'hui" })).toBeVisible();
  await expect(page.getByText(/données fictives/).first()).toBeVisible();

  // 2. Carte QR fictive d'un élève synthétique (espace Présence).
  await page.getByRole('button', { name: 'Espace Présence' }).click();
  await page.getByRole('link', { name: 'QR', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cartes QR' })).toBeVisible();
  // La carte QR vit dans la fiche élève (menu … de la ligne).
  await page.getByRole('button', { name: /Actions pour Mamadou Diallo/ }).click();
  await page.getByRole('menuitem', { name: /Ouvrir la fiche/ }).click();
  await expect(page.getByAltText(/Code QR de Mamadou Diallo/).first()).toBeVisible();
  await page.keyboard.press('Escape');

  // 3. Pointage local (scan simulé, aucune présence serveur écrite).
  await page.getByRole('link', { name: 'Présences', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Présences', level: 1 })).toBeVisible();
  const markPresent = page.getByRole('button', { name: 'Marquer présent' }).first();
  if ((await markPresent.count()) > 0) {
    await markPresent.click();
    await expect(
      page.getByText(/Présence mise à jour/)
    ).toBeVisible();
  }
  await expect(page.getByText('Présent', { exact: true }).first()).toBeVisible();

  // 4. Vue direction : retour à Aujourd'hui (les compteurs vivent
  // dans Rapports depuis la refonte, la file d'actions reste ici).
  await page.getByRole('button', { name: 'Espace Pilotage' }).click();
  await expect(page.getByRole('heading', { name: "Aujourd'hui" })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'À traiter' })).toBeVisible();

  expect(supabaseRequests).toEqual([]);
});
