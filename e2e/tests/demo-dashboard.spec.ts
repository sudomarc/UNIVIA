import { expect, test } from '@playwright/test';

test('the director demo dashboard renders with local synthetic data', async ({ page }) => {
  const response = await page.goto('/demo/dashboard-directeur');

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Vue générale' })).toBeVisible();
  await expect(
    page.getByText('Profil simulé : Administrateur d’établissement')
  ).toBeVisible();
  await expect(
    page.getByRole('navigation', {
      name: 'Navigation — Administrateur d’établissement',
    })
  ).toBeVisible();
});
