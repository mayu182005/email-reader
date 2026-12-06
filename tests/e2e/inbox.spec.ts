// End-to-end acceptance tests (system spec section 2, AC-1 to AC-5).
// Runs against `next start` with MAIL_PROVIDER=mock and the fixture in mocks/graph/messages.json.
import { expect, test } from '@playwright/test';

const rows = 'tbody [data-testid="email-row"]';

test.describe('/inbox', () => {
  test('AC-1: shows 6 rows sorted by received date, newest first', async ({ page }) => {
    await page.goto('/inbox');
    await expect(page.locator(rows)).toHaveCount(6);

    const times = await page.locator(`${rows} time`).evaluateAll((els) => els.map((e) => e.getAttribute('datetime') ?? ''));
    expect(times).toHaveLength(6);
    const ms = times.map((t) => Date.parse(t));
    expect(ms).toEqual([...ms].sort((a, b) => b - a));

    await expect(page.locator(rows).first()).toContainText('Action required: verify your account');
    await expect(page.locator(rows).last()).toContainText('(no subject)');
  });

  test('AC-2: each row shows sender name (or address), subject and received time', async ({ page }) => {
    await page.goto('/inbox');
    const all = page.locator(rows);
    await expect(all).toHaveCount(6);

    for (const row of await all.all()) {
      const cells = row.locator('td');
      await expect(cells.nth(0)).not.toBeEmpty(); // sender
      await expect(cells.nth(1)).not.toBeEmpty(); // subject
      // Received time: relative after hydration ("2h ago", "just now") or a date for older mail ("20 Nov").
      await expect(row.locator('time')).toHaveText(/ago$|^just now$|^\d{1,2} [A-Z][a-z]{2}( \d{4})?$/);
    }

    const priya = all.filter({ hasText: 'Invoice #4821 for November' });
    await expect(priya.getByText('Priya Sharma')).toHaveAttribute('title', 'priya.sharma@contoso.com');

    // FR-7: no display name -> address; null subject -> "(no subject)".
    await expect(all.filter({ hasText: 'Your weekly report is ready' })).toContainText('no-reply@reports.fabrikam.com');
    await expect(all.filter({ hasText: 'Lena Fischer' })).toContainText('(no subject)');
  });

  test('AC-3: clicking a row opens /inbox/[id] with from address, subject and full body', async ({ page }) => {
    await page.goto('/inbox');
    await page.locator(rows).filter({ hasText: 'Invoice #4821 for November' }).getByText('Priya Sharma').click();

    await expect(page).toHaveURL(/\/inbox\/AAMkAGI2TG93AAA(%3D|=)$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Invoice #4821 for November');
    await expect(page.getByTestId('email-from')).toHaveText('Priya Sharma <priya.sharma@contoso.com>');
    await expect(page.getByTestId('email-body')).toContainText('Please find the invoice for November attached.');
  });

  test('AC-3: a text body keeps its line breaks, and a long body is shown in full', async ({ page }) => {
    await page.goto('/inbox/AAMkAGI2TG94AAA%3D');
    const body = page.getByTestId('email-body');
    await expect(body).toHaveJSProperty('tagName', 'PRE');
    expect(await body.innerText()).toContain('Are you free for lunch on Friday?\nThe new place on 5th opens at noon.');

    await page.goto('/inbox/AAMkAGI2TG98AAA%3D');
    await expect(page.getByTestId('email-body')).toContainText('12. Workstream 12');
    await expect(page.getByTestId('email-body')).toContainText('Arjun');
  });
});

test.describe('/inbox/[id]', () => {
  test('AC-4: an HTML body with <script> renders without running it', async ({ page }) => {
    const dialogs: string[] = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });

    await page.goto('/inbox/AAMkAGI2TG97AAA%3D');
    const body = page.getByTestId('email-body');
    await expect(body).toContainText('Please verify your account by clicking the link below.');

    // Give any onerror handler (broken <img src="x">) a chance to fire.
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => (window as { __xss?: unknown }).__xss)).toBeUndefined();
    expect(dialogs).toEqual([]);

    await expect(body.locator('script, iframe, [onerror], a[href^="javascript:"]')).toHaveCount(0);
    await expect(body.getByRole('link', { name: 'Help centre' })).toHaveAttribute('target', '_blank');
    await expect(body.getByRole('link', { name: 'Help centre' })).toHaveAttribute('rel', 'noopener noreferrer');
  });

  test('AC-5: an unknown id shows a "Message not found" page', async ({ page }) => {
    const response = await page.goto('/inbox/unknown-id');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Message not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to inbox' }).click();
    await expect(page).toHaveURL(/\/inbox$/);
  });
});
