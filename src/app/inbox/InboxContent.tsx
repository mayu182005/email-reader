// Inbox list content (US-1, US-2): reads mail through MailProvider (FR-1) and renders the polling
// dashboard (change 001, US-5) or an error banner. Async Server Component, streamed inside the page's <Suspense>.
import { ErrorBanner } from '@/components/ErrorBanner';
import { InboxDashboard } from '@/components/InboxDashboard';
import { config } from '@/lib/config';
import { logMailError, toMailError } from '@/lib/mail/errors';
import { getMailProvider } from '@/lib/mail/provider-factory';
import type { EmailSummary } from '@/lib/mail/types';

const INBOX_PAGE_SIZE = 25; // FR-9 default

export async function InboxContent() {
  let initialEmails: EmailSummary[];
  try {
    initialEmails = await getMailProvider().listMessages({ top: INBOX_PAGE_SIZE });
  } catch (err) {
    const mailError = toMailError(err);
    logMailError(mailError);
    return <ErrorBanner message={mailError.message} />; // no polling until Retry succeeds
  }
  return (
    <InboxDashboard
      initialEmails={initialEmails}
      defaultIntervalSeconds={config.POLL_INTERVAL_SECONDS}
      maxBackoffSeconds={config.POLL_MAX_BACKOFF_SECONDS}
    />
  );
}
