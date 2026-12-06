// AC-7 (change 001): new mail appears through polling, without a page reload.
// Runs in the "polling" project against the server with MOCK_NEW_MAIL_EVERY_SECONDS=3 and POLL_INTERVAL_SECONDS=5.
import { expect, test } from '@playwright/test';

const rows = 'tbody [data-testid="email-row"]';

test('AC-7: a new message appears at the top with an "N new" badge and no page reload', async ({ page }) => {
  await page.goto('/inbox');
  await expect(page.getByLabel('Check every')).toHaveValue('5');
  await expect(page.getByTestId('last-checked')).toBeVisible();

  // Mark this page load; a reload would wipe the marker.
  await page.evaluate(() => ((window as { __loadMarker?: number }).__loadMarker = 1));
  const topBefore = await page.locator(`${rows} a`).first().getAttribute('href');
  const countBefore = await page.locator(rows).count();

  // Arrivals every 3 s and a poll every 5 s: the next poll (at most 5 s away) brings new mail.
  await expect(page.getByTestId('new-badge')).toHaveText(/^[1-9]\d* new$/, { timeout: 12_000 });

  const top = page.locator(rows).first();
  await expect(top).toHaveAttribute('data-new', 'true');
  const topHref = await top.locator('a').first().getAttribute('href');
  expect(topHref).toMatch(/^\/inbox\/mock-new-\d+$/);
  expect(topHref).not.toBe(topBefore);
  expect(await page.locator(rows).count()).toBeGreaterThan(countBefore);

  // Rows are still newest first after merging.
  const times = await page.locator(`${rows} time`).evaluateAll((els) => els.map((e) => Date.parse(e.getAttribute('datetime') ?? '')));
  expect(times).toEqual([...times].sort((a, b) => b - a));

  // No page reload happened.
  expect(await page.evaluate(() => (window as { __loadMarker?: number }).__loadMarker)).toBe(1);
});

test('FR-12: the badge and highlight clear about 10 s after the last arrival', async ({ page }) => {
  // Polls every 5 s keep bringing mail, so slow the interval down to see the highlight expire.
  await page.goto('/inbox');
  await expect(page.getByTestId('new-badge')).toBeVisible({ timeout: 12_000 });
  await page.getByLabel('Check every').selectOption('300');
  await expect(page.getByTestId('new-badge')).toBeHidden({ timeout: 12_000 });
  expect(await page.locator(`${rows}[data-new="true"]`).count()).toBe(0);
});

test('FR-16: a newly arrived message opens on its detail page', async ({ page }) => {
  await page.goto('/inbox');
  await expect(page.getByTestId('new-badge')).toBeVisible({ timeout: 12_000 });
  const top = page.locator(rows).first();
  const subject = (await top.locator('td').nth(1).innerText()).replace(/^New:\s*/, '');
  await top.locator('td').nth(1).locator('a').click();
  await expect(page).toHaveURL(/\/inbox\/mock-new-\d+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(subject);
  await expect(page.getByTestId('email-body')).not.toBeEmpty();
});
