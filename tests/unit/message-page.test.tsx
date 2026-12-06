// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailBody } from '@/components/EmailBody';
import { GraphHttpError, MailError } from '@/lib/mail/errors';
import type { Email, MailProvider } from '@/lib/mail/types';

class NotFoundSignal extends Error {}
const notFound = vi.fn(() => {
  throw new NotFoundSignal('NEXT_NOT_FOUND');
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), notFound: () => notFound() }));

const provider: MailProvider = { listMessages: vi.fn(), getMessage: vi.fn() };
vi.mock('@/lib/mail/provider-factory', () => ({ getMailProvider: () => provider }));

const { default: MessagePage } = await import('@/app/inbox/[id]/page');
const { default: MessageNotFound } = await import('@/app/inbox/[id]/not-found');

const page = (id: string) => MessagePage({ params: Promise.resolve({ id }) });

const htmlEmail: Email = {
  id: 'AAMkAGI2TG97AAA=',
  fromAddress: 'helpdesk@fabrikam.com',
  fromName: 'IT Helpdesk',
  subject: 'Action required: verify your account',
  body: '<p>Please verify.</p><script>window.__xss = true</script><img src="x" onerror="window.__xss = true"><a href="https://example.com/help">Help</a>',
  bodyType: 'html',
  receivedAt: '2026-12-04T11:20:00Z',
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  delete (window as { __xss?: boolean }).__xss;
});
afterEach(() => {
  vi.restoreAllMocks();
  notFound.mockClear();
  vi.mocked(provider.getMessage).mockReset();
});

describe('/inbox/[id] page (US-3, AC-3)', () => {
  it('AC-3: shows from name and address, subject, full date and body', async () => {
    vi.mocked(provider.getMessage).mockResolvedValue(htmlEmail);
    render(await page('AAMkAGI2TG97AAA='));
    expect(provider.getMessage).toHaveBeenCalledWith('AAMkAGI2TG97AAA=');
    expect(screen.getByRole('heading', { level: 1, name: 'Action required: verify your account' })).toBeTruthy();
    expect(screen.getByTestId('email-from').textContent).toBe('IT Helpdesk <helpdesk@fabrikam.com>');
    expect(screen.getByText('4 Dec 2026, 11:20 UTC').getAttribute('dateTime')).toBe('2026-12-04T11:20:00Z');
    expect(screen.getByTestId('email-body').textContent).toContain('Please verify.');
  });

  it('AC-3: decodes the URL-encoded id before asking the provider', async () => {
    vi.mocked(provider.getMessage).mockResolvedValue(htmlEmail);
    render(await page('AAMkAGI2TG97AAA%3D'));
    expect(provider.getMessage).toHaveBeenCalledWith('AAMkAGI2TG97AAA=');
  });

  it('AC-5: a malformed id encoding shows the not-found page', async () => {
    await expect(page('%E0%A4%A')).rejects.toBeInstanceOf(NotFoundSignal);
    expect(provider.getMessage).not.toHaveBeenCalled();
  });

  it('FR-7: shows the address once when the sender has no name', async () => {
    vi.mocked(provider.getMessage).mockResolvedValue({
      ...htmlEmail,
      fromName: 'no-reply@fabrikam.com',
      fromAddress: 'no-reply@fabrikam.com',
    });
    render(await page('x'));
    expect(screen.getByTestId('email-from').textContent).toBe('<no-reply@fabrikam.com>');
  });

  it('US-3: has a link back to the inbox', async () => {
    vi.mocked(provider.getMessage).mockResolvedValue(htmlEmail);
    render(await page('x'));
    expect(screen.getByRole('link', { name: '← Inbox' }).getAttribute('href')).toBe('/inbox');
  });

  it('AC-4: renders the HTML body sanitized, without running its script', async () => {
    vi.mocked(provider.getMessage).mockResolvedValue(htmlEmail);
    render(await page('x'));
    const body = screen.getByTestId('email-body');
    expect(body.innerHTML).not.toMatch(/<script|onerror/i);
    expect(screen.getByRole('link', { name: 'Help' }).getAttribute('rel')).toBe('noopener noreferrer');
    expect((window as { __xss?: boolean }).__xss).toBeUndefined();
  });

  it('AC-5: unknown id shows the not-found page', async () => {
    vi.mocked(provider.getMessage).mockResolvedValue(null);
    await expect(page('unknown-id')).rejects.toBeInstanceOf(NotFoundSignal);
    expect(notFound).toHaveBeenCalledOnce();
  });

  it('AC-5: a Graph 404 also shows the not-found page, without logging an error', async () => {
    vi.mocked(provider.getMessage).mockRejectedValue(
      new GraphHttpError(404, { error: { code: 'ErrorItemNotFound', message: 'x' } }),
    );
    await expect(page('gone')).rejects.toBeInstanceOf(NotFoundSignal);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('AC-5: the not-found page says "Message not found" and links back', () => {
    render(<MessageNotFound />);
    expect(screen.getByRole('heading', { name: 'Message not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to inbox' }).getAttribute('href')).toBe('/inbox');
  });

  it.each([
    [new GraphHttpError(500, { error: { code: 'generalException', message: 'x' } }), 'Mailbox service unavailable'],
    [new GraphHttpError(429, { error: { code: 'TooManyRequests', message: 'x' } }, 1), 'Too many requests, try again shortly'],
    [new MailError('UNAUTHORIZED'), "Couldn't connect to the mailbox"],
  ])('US-3: shows an error banner with Retry when loading fails (%s)', async (err, message) => {
    vi.mocked(provider.getMessage).mockRejectedValue(err);
    render(await page('x'));
    expect(screen.getByRole('alert').textContent).toContain(message);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(notFound).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });
});

describe('EmailBody (FR-6)', () => {
  it('FR-6: renders a text body as plain text with line breaks kept', () => {
    render(<EmailBody body={'Hey,\n\nLunch?\n<b>not bold</b>'} bodyType="text" />);
    const pre = screen.getByTestId('email-body');
    expect(pre.tagName).toBe('PRE');
    expect(pre.className).toContain('whitespace-pre-wrap');
    expect(pre.textContent).toBe('Hey,\n\nLunch?\n<b>not bold</b>');
    expect(pre.querySelector('b')).toBeNull();
  });

  it('FR-6: renders an HTML body in a contained container', () => {
    render(<EmailBody body="<p>Hello <b>there</b></p>" bodyType="html" />);
    const div = screen.getByTestId('email-body');
    expect(div.tagName).toBe('DIV');
    expect(div.className).toContain('[contain:content]');
    expect(div.querySelector('b')?.textContent).toBe('there');
  });
});
