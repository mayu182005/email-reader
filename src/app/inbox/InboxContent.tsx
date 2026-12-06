// Inbox list content (US-1, US-2): reads mail through MailProvider (FR-1) and renders the list,
// the empty state or an error banner. Async Server Component, streamed inside the page's <Suspense>.
import { EmailList } from '@/components/EmailList';
import { ErrorBanner } from '@/components/ErrorBanner';
import { logMailError, toMailError } from '@/lib/mail/errors';
import { getMailProvider } from '@/lib/mail/provider-factory';
import type { EmailSummary } from '@/lib/mail/types';

const INBOX_PAGE_SIZE = 25; // FR-9 default

export async function InboxContent() {
  let emails: EmailSummary[];
  try {
    emails = await getMailProvider().listMessages({ top: INBOX_PAGE_SIZE });
  } catch (err) {
    const mailError = toMailError(err);
    logMailError(mailError);
    return <ErrorBanner message={mailError.message} />;
  }
  return <EmailList emails={emails} />;
}
