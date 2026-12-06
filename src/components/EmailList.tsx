import type { EmailSummary } from '@/lib/mail/types';
import { EmailListItem } from './EmailListItem';

/** The inbox table (US-1). Rows are shown in the order given (the provider returns newest first). */
export function EmailList({ emails }: { emails: EmailSummary[] }) {
  if (emails.length === 0) {
    return <p className="py-12 text-center text-gray-500">Your inbox is empty</p>;
  }

  return (
    <table className="w-full table-fixed border-collapse text-left">
      <thead className="border-b border-gray-300 text-sm text-gray-600">
        <tr>
          <th scope="col" className="w-1/4 px-3 py-2 font-medium">From</th>
          <th scope="col" className="px-3 py-2 font-medium">Subject</th>
          <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">Preview</th>
          <th scope="col" className="w-28 px-3 py-2 text-right font-medium">Received</th>
        </tr>
      </thead>
      <tbody>
        {emails.map((email) => (
          <EmailListItem key={email.id} email={email} />
        ))}
      </tbody>
    </table>
  );
}
