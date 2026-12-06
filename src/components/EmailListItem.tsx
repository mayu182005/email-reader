import Link from 'next/link';
import type { EmailSummary } from '@/lib/mail/types';
import { RelativeTime } from './RelativeTime';

/** One inbox row: sender name (address on hover), subject, preview, received time (US-2). */
export function EmailListItem({ email }: { email: EmailSummary }) {
  const href = `/inbox/${encodeURIComponent(email.id)}`;
  // Every cell links to the message so the whole row is clickable; only the subject link is in the tab order.
  const cellLink = 'block px-3 py-2';

  return (
    <tr className="border-b border-gray-200 hover:bg-gray-50" data-testid="email-row">
      <td className="max-w-[12rem] truncate font-medium">
        <Link href={href} className={cellLink} tabIndex={-1} title={email.fromAddress}>
          {email.fromName}
        </Link>
      </td>
      <td className="max-w-[20rem] truncate">
        <Link href={href} className={`${cellLink} focus:outline-2 focus:outline-blue-600`}>
          {email.subject}
        </Link>
      </td>
      <td className="hidden max-w-[24rem] truncate text-gray-500 md:table-cell">
        <Link href={href} className={cellLink} tabIndex={-1}>
          {email.preview}
        </Link>
      </td>
      <td className="whitespace-nowrap text-right text-sm text-gray-500">
        <Link href={href} className={cellLink} tabIndex={-1}>
          <RelativeTime iso={email.receivedAt} />
        </Link>
      </td>
    </tr>
  );
}
