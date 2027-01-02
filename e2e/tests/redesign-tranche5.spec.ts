import { expect, test } from '@playwright/test';

/**
 * Refonte disposition 2, tranche 5 (polish) : reprise « où tu
 * étais » + actions épinglées dans Pilotage et la commande,
 * Comptabilité en sous-vues (un sujet à la fois, rien de perdu),
 * lien d'évitement — démo synthétique, aucun appel réel.
 */

test('pilotage : reprise du dernier écran + actions épinglées du rôle', async ({ page }) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname.includes('.supabase.co')) apiRequests.push(request.url());
  });

  // Visiter un écran, puis revenir à Aujourd'hui : Pilotage propose
  // de reprendre là où on était, avec les actions du poste.
  await page.goto('/demo/etablissement-1#director/attendance');
  await expect(page.getByRole('heading', { name: 'Présences', level: 1 })).toBeVisible();
  await page.goto('/demo/etablissement-1#director/dashboard');

  const panel = page.getByLabel('Espace Pilotage');
  await expect(panel.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect(panel.getByRole('link', { name: /Où tu étais/ })).toBeVisible();
  await expect(
    panel.getByRole('heading', { name: 'Actions épinglées' })
  ).toBeVisible();

  // La commande vide met la reprise et les épinglées en tête.
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: /commande/i });
  await expect(dialog.getByText('Reprendre : Présences')).toBeVisible();
  await expect(dialog.getByText('Action épinglée').first()).toBeVisible();
  await page.keyboard.press('Escape');

  // Reprendre ramène bien sur l'écran quitté.
  await panel.getByRole('link', { name: /Où tu étais/ }).click();
  await expect(page.getByRole('heading', { name: 'Présences', level: 1 })).toBeVisible();

  expect(apiRequests).toEqual([]);
});

test('comptabilité : sous-vues, un sujet à la fois, rien de perdu', async ({ page }) => {
  await page.goto('/demo/etablissement-1#accountant/accounting');
  await expect(page.getByRole('heading', { name: 'Comptabilité', level: 1 })).toBeVisible();

  const tabs = page.getByRole('tablist', { name: 'Vues de la comptabilité' });
  for (const label of ['Synthèse', 'Opérations', 'Rapport', 'Frais et aides']) {
    await expect(tabs.getByRole('tab', { name: label })).toBeVisible();
  }
  await expect(tabs.getByRole('tab', { name: /À traiter/ })).toBeVisible();

  // Synthèse d'abord : les chiffres, pas les formulaires.
  await expect(page.getByLabel('Synthèse financière')).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Encaisser' })).toBeHidden();

  // Chaque sujet à son tour.
  await tabs.getByRole('tab', { name: 'Opérations' }).click();
  await expect(page.getByRole('button', { name: '+ Encaisser' })).toBeVisible();
  await expect(page.getByLabel('Synthèse financière')).toBeHidden();

  await tabs.getByRole('tab', { name: /À traiter/ }).click();
  await expect(page.getByRole('heading', { name: 'Validation', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Impayés à relancer' })).toBeVisible();

  await tabs.getByRole('tab', { name: 'Rapport' }).click();
  await expect(page.getByRole('heading', { name: 'Rapport filtré' })).toBeVisible();

  await tabs.getByRole('tab', { name: 'Frais et aides' }).click();
  await expect(page.getByRole('region', { name: 'Moyens de paiement' }).first()).toBeVisible();

  // Clavier : flèches dans le contrôle segmenté.
  await tabs.getByRole('tab', { name: 'Frais et aides' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.getByRole('tab', { name: 'Rapport' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByRole('heading', { name: 'Rapport filtré' })).toBeVisible();

  // 3 thèmes, disposition stable, mobile compris.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ['clair', 'sombre', 'editorial'] as const) {
    await page.evaluate((value) => {
      document.documentElement.setAttribute('data-theme', value);
    }, theme);
    await expect(tabs.getByRole('tab', { name: 'Synthèse' })).toBeVisible();
  }
});

test('accessibilité : lien d’évitement vers le contenu', async ({ page }) => {
  await page.goto('/demo/etablissement-1#director/dashboard');
  // La barre de sélection de rôle de la démo précède le shell :
  // on focalise le lien directement, il doit devenir visible.
  const skip = page.getByRole('link', { name: 'Aller au contenu' });
  await skip.focus();
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#univia-main')).toBeFocused();
});
