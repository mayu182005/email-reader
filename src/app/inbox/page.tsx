// /inbox: list of emails (US-1, US-2). Server Component; reads mail through MailProvider (FR-1).
import type { Metadata } from 'next';
import { EmailList } from '@/components/EmailList';
import { ErrorBanner } from '@/components/ErrorBanner';
import { logMailError, toMailError } from '@/lib/mail/errors';
import { getMailProvider } from '@/lib/mail/provider-factory';
import type { EmailSummary } from '@/lib/mail/types';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Inbox · Email Reader' };

const INBOX_PAGE_SIZE = 25; // FR-9 default

export default async function InboxPage() {
  let emails: EmailSummary[] | null = null;
  let errorMessage: string | null = null;

  try {
    emails = await getMailProvider().listMessages({ top: INBOX_PAGE_SIZE });
  } catch (err) {
    const mailError = toMailError(err);
    logMailError(mailError);
    errorMessage = mailError.message;
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <h1 className="mb-4 text-2xl font-semibold">Inbox</h1>
      {errorMessage !== null ? <ErrorBanner message={errorMessage} /> : <EmailList emails={emails ?? []} />}
    </main>
  );
}
