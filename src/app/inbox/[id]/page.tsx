// /inbox/[id]: one email with its full body (US-3, FR-6). Server Component; reads mail through MailProvider (FR-1).
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EmailBody } from '@/components/EmailBody';
import { ErrorBanner } from '@/components/ErrorBanner';
import { logMailError, toMailError } from '@/lib/mail/errors';
import { getMailProvider } from '@/lib/mail/provider-factory';
import type { Email } from '@/lib/mail/types';
import { formatAbsoluteUtc } from '@/lib/time';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Message · Email Reader' };

type Props = { params: Promise<{ id: string }> };

/** Next.js 15 passes page params still URL-encoded (route handlers get them decoded). Graph ids often contain `=`. */
function decodeId(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null; // malformed encoding, e.g. a stray "%"
  }
}

export default async function MessagePage({ params }: Props) {
  const id = decodeId((await params).id);
  if (id === null) notFound();

  let email: Email | null = null;
  let errorMessage: string | null = null;
  let missing = false;
  try {
    email = await getMailProvider().getMessage(id);
    missing = email === null;
  } catch (err) {
    const mailError = toMailError(err);
    if (mailError.code === 'NOT_FOUND') {
      missing = true;
    } else {
      logMailError(mailError);
      errorMessage = mailError.message;
    }
  }
  if (missing) notFound(); // outside try: notFound() works by throwing

  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <Link href="/inbox" className="text-sm text-blue-700 underline">
        ← Inbox
      </Link>
      {email ? (
        <article className="mt-4">
          <header className="mb-6 border-b border-gray-200 pb-4">
            <h1 className="text-2xl font-semibold break-words">{email.subject}</h1>
            <p className="mt-2 break-words" data-testid="email-from">
              {email.fromName !== email.fromAddress && <span className="font-medium">{email.fromName} </span>}
              <span className="text-gray-600">&lt;{email.fromAddress}&gt;</span>
            </p>
            <p className="mt-1 text-sm text-gray-500">
              <time dateTime={email.receivedAt}>{formatAbsoluteUtc(email.receivedAt)}</time>
            </p>
          </header>
          <EmailBody body={email.body} bodyType={email.bodyType} />
        </article>
      ) : (
        <div className="mt-4">
          <ErrorBanner message={errorMessage ?? ''} />
        </div>
      )}
    </main>
  );
}
