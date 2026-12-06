import { expect, test } from '@playwright/test';

test('T1: home page loads', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Email Reader' })).toBeVisible();
});
