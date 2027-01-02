import { expect, test } from '@playwright/test';

test('la démo rend la même application (shell + dashboard direction), sans appel API réel', async ({ page }) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/') || url.hostname.includes('.supabase.co')) {
      apiRequests.push(request.url());
    }
  });

  await page.goto('/demo/etablissement-1');

  await expect(page.getByText('Démo UNIVIA')).toBeVisible();
  await expect(page.getByRole('heading', { name: "Aujourd'hui", level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'À traiter' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Comptabilité/ })).toHaveCount(0);
  expect(apiRequests).toEqual([]);
});

test('la vue Admissions de démo ne charge pas les workflows d’un tenant réel', async ({ page }) => {
  const workflowRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.includes('/admissions/workflows')) {
      workflowRequests.push(request.url());
    }
  });

  await page.goto('/demo/etablissement-1');
  // Disposition 2 : Admissions vit dans l'espace Élèves & académique.
  await page.getByRole('button', { name: 'Espace Élèves & académique' }).click();
  await page.getByRole('link', { name: 'Admissions', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Admissions', exact: true, level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Workflows Admissions' })).toHaveCount(0);
  expect(workflowRequests).toEqual([]);
});

test('chaque rôle ne voit que sa navigation, comme dans l\'app', async ({ page }) => {
  await page.goto('/demo/etablissement-1');

  await page.getByRole('button', { name: 'Comptabilité', exact: true }).click();
  await expect(page.getByRole('heading', { name: "Aujourd'hui", level: 1 })).toBeVisible();
  // Disposition 2 : espace Finances à une entrée = navigation directe.
  await page.getByRole('button', { name: 'Espace Finances' }).click();
  await expect(page.getByRole('heading', { name: 'Comptabilité', exact: true, level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /Classes & cours/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Équipe/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Scolarité', exact: true }).click();
  await page.getByRole('button', { name: 'Espace Élèves & académique' }).click();
  await expect(page.getByRole('link', { name: /Classes & cours/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Comptabilité/ })).toHaveCount(0);
});

test('impact croisé : l\'étudiant déclare un paiement, la comptabilité approuve, le portail le voit', async ({ page }) => {
  await page.goto('/demo/etablissement-1');

  await page.getByRole('button', { name: 'Étudiant', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mamadou Diallo' })).toBeVisible();
  const totalBefore = await page.locator('section[aria-label="Mes paiements"] p').first().textContent();

  await page.getByRole('button', { name: 'Nouvelle demande' }).click();
  await page.getByLabel('Type de demande').selectOption('payment_declaration');
  await page.getByLabel('Titre').fill('Paiement déclaré — e2e');
  await page.getByLabel('Détails').fill('Virement déclaré depuis la démo e2e.');
  await page.getByLabel('Montant (GNF)').fill('400000');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByText('Demande envoyée à Comptabilité')).toBeVisible();

  await page.getByRole('button', { name: 'Comptabilité', exact: true }).click();
  await expect(page.getByText('Paiement déclaré — e2e')).toBeVisible();
  await page.getByRole('button', { name: 'Actions pour Paiement déclaré — e2e' }).click();
  await page.getByRole('menuitem', { name: 'Approuver', exact: true }).click();
  await expect(page.getByText('Approuvée : Paiement déclaré — e2e')).toBeVisible();

  await page.getByRole('button', { name: 'Étudiant', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mamadou Diallo' })).toBeVisible();
  const totalAfter = await page.locator('section[aria-label="Mes paiements"] p').first().textContent();
  expect(totalAfter).not.toEqual(totalBefore);
});

test('le candidat voit le portail candidature et ses dossiers fictifs', async ({ page }) => {
  await page.goto('/demo/etablissement-1');
  await page.getByRole('button', { name: 'Candidat', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Candidature', exact: true })).toBeVisible();
  await expect(page.getByText('CAND-DEMO-001').first()).toBeVisible();
});
