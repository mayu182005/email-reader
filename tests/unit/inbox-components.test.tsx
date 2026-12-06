// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmailList } from '@/components/EmailList';
import { ErrorBanner } from '@/components/ErrorBanner';
import { RelativeTime } from '@/components/RelativeTime';
import type { EmailSummary } from '@/lib/mail/types';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const emails: EmailSummary[] = [
  {
    id: 'AAMkAGI2TG97AAA=',
    fromAddress: 'helpdesk@fabrikam.com',
    fromName: 'IT Helpdesk',
    subject: 'Action required: verify your account',
    preview: 'Please verify your account.',
    receivedAt: '2026-12-04T11:20:00Z',
  },
  {
    id: 'AAMkAGI2TG96AAA=',
    fromAddress: 'no-reply@reports.fabrikam.com',
    fromName: 'no-reply@reports.fabrikam.com',
    subject: '(no subject)',
    preview: '',
    receivedAt: '2026-12-02T06:30:00Z',
  },
];

afterEach(() => {
  vi.useRealTimers();
  refresh.mockReset();
});

describe('EmailList (US-1, US-2)', () => {
  it('US-1: shows one row per email, in the order given', () => {
    render(<EmailList emails={emails} />);
    const rows = screen.getAllByTestId('email-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('Action required: verify your account')).toBeTruthy();
    expect(within(rows[1]!).getByText('(no subject)')).toBeTruthy();
  });

  it('US-2: each row shows sender name, subject, preview and received time', () => {
    render(<EmailList emails={emails} />);
    const row = screen.getAllByTestId('email-row')[0]!;
    expect(within(row).getByText('IT Helpdesk')).toBeTruthy();
    expect(within(row).getByText('Action required: verify your account')).toBeTruthy();
    expect(within(row).getByText('Please verify your account.')).toBeTruthy();
    expect(row.querySelector('time')?.getAttribute('dateTime')).toBe('2026-12-04T11:20:00Z');
  });

  it('US-2: shows the sender address on hover', () => {
    render(<EmailList emails={emails} />);
    expect(screen.getByText('IT Helpdesk').getAttribute('title')).toBe('helpdesk@fabrikam.com');
  });

  it('FR-7: shows the address when the sender has no name', () => {
    render(<EmailList emails={emails} />);
    const row = screen.getAllByTestId('email-row')[1]!;
    expect(within(row).getByText('no-reply@reports.fabrikam.com')).toBeTruthy();
  });

  it('US-1: each row links to the message, with the id URL-encoded', () => {
    render(<EmailList emails={emails} />);
    const row = screen.getAllByTestId('email-row')[0]!;
    const hrefs = within(row).getAllByRole('link', { hidden: true }).map((a) => a.getAttribute('href'));
    expect(new Set(hrefs)).toEqual(new Set(['/inbox/AAMkAGI2TG97AAA%3D']));
  });

  it('US-1: only one link per row is in the tab order', () => {
    render(<EmailList emails={emails} />);
    const row = screen.getAllByTestId('email-row')[0]!;
    const focusable = within(row).getAllByRole('link').filter((a) => a.getAttribute('tabindex') !== '-1');
    expect(focusable.map((a) => a.textContent)).toEqual(['Action required: verify your account']);
  });

  it('US-1: shows "Your inbox is empty" when there are no emails', () => {
    render(<EmailList emails={[]} />);
    expect(screen.getByText('Your inbox is empty')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('RelativeTime (US-2)', () => {
  it('US-2: shows the relative time in the browser, full date on hover', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-04T13:20:00Z'));
    render(<RelativeTime iso="2026-12-04T11:20:00Z" />);
    const time = screen.getByText('2h ago');
    expect(time.getAttribute('title')).toBe('4 Dec 2026, 11:20 UTC');
  });

  it('US-2: updates every minute', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-04T11:20:30Z'));
    render(<RelativeTime iso="2026-12-04T11:20:00Z" />);
    expect(screen.getByText('just now')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText('1m ago')).toBeTruthy();
  });
});

describe('ErrorBanner', () => {
  it('US-1: shows the message as an alert with a Retry button that refreshes the page', async () => {
    render(<ErrorBanner message="Mailbox service unavailable" />);
    expect(screen.getByRole('alert').textContent).toContain('Mailbox service unavailable');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refresh).toHaveBeenCalledOnce();
  });
});
