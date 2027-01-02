import { expect, test } from '@playwright/test';

/**
 * Refonte disposition 2, tranche 1 : shell (menu latéral unique + barre de
 * commande), intentions clavier et thèmes, prouvés sur la démo —
 * même SchoolShell que l'app, données 100 % synthétiques, aucun
 * appel API réel.
 */

test('commande centrale : Ctrl-K, intention « présence », clavier complet', async ({ page }) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/') || url.hostname.includes('.supabase.co')) {
      apiRequests.push(request.url());
    }
  });

  await page.goto('/demo/etablissement-1');
  await expect(page.getByRole('navigation', { name: "Navigation de l'établissement" })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Présences', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Aujourd’hui', exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Que veux-tu faire/ }).first()
  ).toBeVisible();

  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', { name: 'Que veux-tu faire ?' });
  await expect(input).toBeFocused();
  await input.fill('présence');
  await expect(page.getByRole('option', { name: /Voir les présences/ })).toBeVisible();

  // Flèches + Entrée : navigation sans souris.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Présences', exact: true, level: 1 })
  ).toBeVisible();

  // Échap ferme la commande.
  await page.keyboard.press('Control+k');
  await expect(input).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(input).toHaveCount(0);

  expect(apiRequests).toEqual([]);
});

test('thèmes : choix dans Mon compte, appliqué et persisté après rechargement', async ({ page }) => {
  await page.goto('/demo/etablissement-1');
  await expect(page.getByRole('navigation', { name: "Navigation de l'établissement" })).toBeVisible();

  await page.getByRole('button', { name: /Que veux-tu faire/ }).first().click();
  await page.getByRole('combobox', { name: 'Que veux-tu faire ?' }).fill('thème');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Mon compte', exact: true, level: 1 })
  ).toBeVisible();

  const html = page.locator('html');
  await page.getByRole('radio', { name: 'Sombre' }).click();
  await expect(html).toHaveAttribute('data-theme', 'sombre');
  await expect(html).toHaveAttribute('data-theme-preference', 'sombre');

  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'sombre');

  // La disposition ne bouge pas d'un thème à l'autre.
  await page.getByRole('radio', { name: 'Éditorial' }).click();
  await expect(html).toHaveAttribute('data-theme', 'editorial');
  await expect(page.getByRole('navigation', { name: "Navigation de l'établissement" })).toBeVisible();

  await page.getByRole('radio', { name: 'Clair' }).click();
  await expect(html).toHaveAttribute('data-theme', 'clair');
});

test('mobile : menu unique en tiroir, commande en bas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo/etablissement-1');

  const commandBar = page.locator('button:visible', { hasText: 'Que veux-tu faire ?' });
  await expect(commandBar).toBeVisible();

  // Menu unique en tiroir : toutes les entrées, retour dashboard inclus.
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await expect(page.getByRole('link', { name: 'Aujourd’hui', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Notes', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Saisie des notes', level: 1 })
  ).toBeVisible();

  // Commande au tap.
  await commandBar.click();
  await expect(page.getByRole('combobox', { name: 'Que veux-tu faire ?' })).toBeVisible();
  await page.keyboard.press('Escape');
});
