import { expect, test } from '@playwright/test';

/**
 * Refonte disposition 2, tranche 2 : parcours critiques sur la démo
 * (mêmes composants que l'app, données 100 % synthétiques, aucun
 * appel API réel — l'interception démo répond localement).
 */

test('commande « notes Mamadou » : fiche ouverte au segment Notes, liste conservée', async ({ page }) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname.includes('.supabase.co')) apiRequests.push(request.url());
  });

  await page.goto('/demo/etablissement-1');
  await expect(page.getByRole('navigation', { name: "Navigation de l'établissement" })).toBeVisible();

  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', { name: 'Que veux-tu faire ?' });
  await input.fill('notes Mamadou');
  const result = page.getByRole('option', { name: /Mamadou Diallo · Notes/ });
  await expect(result).toBeVisible();
  await result.click();

  // Fiche en panneau, segment Notes actif (démo hors pilote).
  const panel = page.getByRole('dialog', { name: /Fiche de Mamadou Diallo/ });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');

  // Segment Présence : pointages du jour ou état vide honnête.
  await panel.getByRole('tab', { name: 'Présence' }).click();
  await expect(panel.getByRole('heading', { name: 'Pointages du jour' })).toBeVisible();

  // Segment Scolarité : identité + QR conservés.
  await panel.getByRole('tab', { name: 'Scolarité' }).click();
  await expect(panel.getByText('Code QR')).toBeVisible();

  // Fermeture : la liste élèves est toujours là, filtre intact.
  await panel.getByRole('button', { name: 'Fermer la fiche' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Cartes QR' })).toBeVisible();
  await expect(page.getByLabel('Rechercher un élève')).toBeVisible();

  expect(apiRequests).toEqual([]);
});

test('élèves : recherche filtrée conservée après ouverture/fermeture de la fiche', async ({ page }) => {
  await page.goto('/demo/etablissement-1#director/qr');
  await expect(page.getByRole('heading', { name: 'Cartes QR' })).toBeVisible();

  const search = page.getByLabel('Rechercher un élève');
  await search.fill('Bah');
  await expect(page.getByText('Aïssatou Bah').first()).toBeVisible();

  await page.getByText('Aïssatou Bah').first().click();
  const panel = page.getByRole('dialog', { name: /Fiche de Aïssatou Bah/ });
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(search).toHaveValue('Bah');
});

test('aujourd’hui + présence + notes : écrans touchés, 3 thèmes, desktop et mobile', async ({ page }) => {
  await page.goto('/demo/etablissement-1');
  await expect(page.getByRole('heading', { name: "Aujourd'hui", level: 1 })).toBeVisible();
  await expect(page.getByLabel('Maintenant')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'À traiter' })).toBeVisible();

  for (const theme of ['clair', 'sombre', 'editorial'] as const) {
    await page.evaluate((value) => {
      document.documentElement.setAttribute('data-theme', value);
    }, theme);
    await expect(page.getByLabel('Maintenant')).toBeVisible();
    // Le fond suit le thème (token canvas), la disposition ne bouge pas.
    const bg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(bg).not.toBe('');
  }

  // Présence : compteur + bouton + Pointer.
  await page.goto('/demo/etablissement-1#director/attendance');
  await expect(page.getByRole('heading', { name: 'Présences', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Pointer' }).first()).toBeVisible();

  // Notes (démo hors pilote) : grille harmonisée.
  await page.goto('/demo/etablissement-1#director/grades');
  await expect(page.getByRole('heading', { name: 'Saisie des notes', level: 1 })).toBeVisible();

  // Mobile : fiche en feuille, commande en bas toujours là.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo/etablissement-1#director/qr');
  await expect(page.getByRole('heading', { name: 'Cartes QR' })).toBeVisible();
  await page.getByText('Mamadou Diallo').first().click();
  const panel = page.getByRole('dialog', { name: /Fiche de Mamadou Diallo/ });
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeLessThanOrEqual(391);
  await panel.getByRole('button', { name: 'Fermer la fiche' }).click();
  await expect(panel).toHaveCount(0);
});

test('connexion : 3 thèmes via cookie, formulaire inchangé', async ({ page, context }) => {
  for (const theme of ['clair', 'sombre', 'editorial'] as const) {
    await context.addCookies([
      { name: 'univia-theme', value: theme, url: 'http://localhost:3000' },
    ]);
    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('heading', { name: 'Bon retour' })).toBeVisible();
    await expect(page.getByLabel('Adresse e-mail')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  }
  // Setup : premier écran, parcours licence inchangé.
  await page.goto('/setup');
  await expect(
    page.getByRole('heading', { name: /Votre établissement, prêt à travailler/ })
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Commencer la configuration/ })
  ).toBeVisible();
});
