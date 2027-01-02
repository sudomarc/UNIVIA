import { expect, test } from '@playwright/test';

/**
 * Refonte disposition 2, tranche 4 : paramètres par rôle, abonnement
 * lecture seule, rapports, support, portails élève/parent lecture
 * seule, notifications, compte — démo synthétique, aucun appel réel.
 */

test('paramètres + abonnement lecture seule + compte : 3 thèmes', async ({ page }) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname.includes('.supabase.co')) apiRequests.push(request.url());
  });

  await page.goto('/demo/etablissement-1#director/settings');
  await expect(page.getByRole('heading', { name: 'Paramètres', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Rechercher un réglage')).toBeVisible();

  for (const theme of ['clair', 'sombre', 'editorial'] as const) {
    await page.evaluate((value) => {
      document.documentElement.setAttribute('data-theme', value);
    }, theme);
    await expect(page.getByLabel('Rechercher un réglage')).toBeVisible();
  }

  // Abonnement : lecture seule, aucune action d'écriture proposée.
  await page.goto('/demo/etablissement-1#director/subscription');
  await expect(page.getByText(/lecture seule/i).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /changer|modifier la formule|payer/i })).toHaveCount(0);

  // Mon compte : sélecteur de thème présent.
  await page.goto('/demo/etablissement-1#director/account');
  await expect(page.getByRole('heading', { name: 'Mon compte', level: 1 })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: /thème/i })).toBeVisible();

  expect(apiRequests).toEqual([]);
});

test('rapports, support, notifications : écrans touchés', async ({ page }) => {
  await page.goto('/demo/etablissement-1#director/reports');
  await expect(page.getByRole('heading', { name: 'Rapports', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tous les rapports' })).toBeVisible();

  await page.goto('/demo/etablissement-1#director/support');
  await expect(page.getByRole('heading', { name: 'Support', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: '+ Nouvelle demande' }).first().click();
  const sheet = page.getByRole('dialog', { name: /Nouvelle demande/ });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  await page.goto('/demo/etablissement-1#director/notifications');
  await expect(page.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Préférences/ })).toBeVisible();
});

test('portails élève et parent : consultation uniquement, mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/demo/etablissement-1#student/portal');
  await expect(page.getByText(/Consultation uniquement/)).toBeVisible();

  await page.goto('/demo/etablissement-1#guardian/portal');
  await expect(page.getByText(/Consultation uniquement/).first()).toBeVisible();

  // 3 thèmes sur le portail élève, disposition stable.
  await page.goto('/demo/etablissement-1#student/portal');
  for (const theme of ['clair', 'sombre', 'editorial'] as const) {
    await page.evaluate((value) => {
      document.documentElement.setAttribute('data-theme', value);
    }, theme);
    await expect(page.getByText(/Consultation uniquement/)).toBeVisible();
  }
});
