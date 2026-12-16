import { expect, test } from '@playwright/test';

test('Demo 1 clearly separates the synthetic workspace from real UNIVIA data', async ({ page }) => {
  const supabaseRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('.supabase.co')) supabaseRequests.push(request.url());
  });

  await page.goto('/demo/etablissement-1');

  await expect(page.getByRole('heading', { name: 'Vue générale' })).toBeVisible();
  await expect(page.getByText('Environnement fictif — Demo 1')).toBeVisible();
  await expect(page.getByText('Aucun compte Auth', { exact: false })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Élèves inscrits' })).toHaveCount(0);
  await expect(page.getByText('12', { exact: true })).toBeVisible();
  expect(supabaseRequests).toEqual([]);
});

test('an administrator can add a synthetic student and the change survives reload', async ({ page }) => {
  await page.goto('/demo/etablissement-1');
  await page.getByRole('button', { name: 'Élèves', exact: true }).click();
  await page.getByRole('button', { name: 'Ajouter un élève' }).click();

  await page.getByLabel('Prénom').fill('Awa');
  await page.getByLabel('Nom', { exact: true }).fill('Test Demo');
  await page.getByLabel('Classe').selectOption('demo1-class-l1-gestion');
  await page.getByRole('button', { name: 'Créer le dossier local' }).click();

  await expect(page.getByRole('row').filter({ hasText: 'Awa Test Demo' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Élèves', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Awa Test Demo' })).toBeVisible();
});

test('a director can create a simulated team profile without provisioning Auth', async ({ page }) => {
  await page.goto('/demo/etablissement-1');
  await page.getByRole('button', { name: 'Équipe & profils' }).click();
  await page.getByRole('button', { name: 'Créer un profil' }).click();
  await page.getByLabel('Nom complet').fill('Awa Test');
  await page.getByLabel('Rôle').selectOption('registrar');
  await page.getByRole('button', { name: 'Créer le profil local' }).click();

  await expect(page.getByRole('row').filter({ hasText: 'awa.test@demo1.univia.test' })).toBeVisible();
  await expect(page.getByText('Aucun mot de passe n’est attribué.', { exact: false })).toBeVisible();
});

test('demo QR cards are generated for synthetic students and can be printed', async ({ page }) => {
  await page.goto('/demo/etablissement-1');
  await page.getByRole('button', { name: 'Cartes QR' }).click();
  await expect(page.getByRole('heading', { name: 'Cartes QR' })).toBeVisible();
  await expect(page.getByAltText(/QR de démonstration/)).toHaveCount(12);
  await expect(page.getByText('non valide pour le contrôle réel', { exact: false }).first()).toBeVisible();
});

test('the reset action restores the original local fixture set', async ({ page }) => {
  await page.goto('/demo/etablissement-1');
  await page.getByRole('button', { name: 'Élèves', exact: true }).click();
  await page.getByRole('button', { name: 'Ajouter un élève' }).click();
  await page.getByLabel('Prénom').fill('Temporaire');
  await page.getByLabel('Nom', { exact: true }).fill('À supprimer');
  await page.getByLabel('Classe').selectOption('demo1-class-l1-gestion');
  await page.getByRole('button', { name: 'Créer le dossier local' }).click();
  await page.getByRole('button', { name: 'Réinitialiser', exact: true }).click();
  await page.getByRole('button', { name: 'Élèves', exact: true }).click();
  await expect(page.getByRole('row')).toHaveCount(13);
  await expect(page.getByText('Temporaire À supprimer')).toHaveCount(0);
});

test('the login page exposes Demo 1 without requiring credentials', async ({ page }) => {
  await page.goto('/login');
  const demoLink = page.getByRole('link', { name: /Explorer Demo 1/ });
  await expect(demoLink).toHaveAttribute('href', '/demo');
  await demoLink.click();
  await expect(page).toHaveURL(/\/demo\/etablissement-1$/);
  await expect(page.getByRole('heading', { name: 'Vue générale' })).toBeVisible();
});

test('the teacher profile can view but cannot create classes or courses', async ({ page }) => {
  await page.goto('/demo/etablissement-1');
  await page.getByLabel('Profil simulé').selectOption('teacher');
  await page.getByRole('button', { name: 'Classes & cours' }).click();
  await expect(page.getByRole('button', { name: 'Ajouter une classe' })).toHaveCount(0);
  await page.getByRole('tab', { name: /Cours/ }).click();
  await expect(page.getByRole('button', { name: 'Ajouter un cours' })).toHaveCount(0);
});
