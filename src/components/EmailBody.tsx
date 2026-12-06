// Renders an email body (FR-6). Server Component: HTML is sanitized on the server before it reaches the browser.
import { sanitizeEmailHtml } from '@/lib/sanitize';
import type { Email } from '@/lib/mail/types';

export function EmailBody({ body, bodyType }: Pick<Email, 'body' | 'bodyType'>) {
  if (bodyType === 'text') {
    return <pre className="whitespace-pre-wrap break-words font-sans" data-testid="email-body">{body}</pre>;
  }

  return (
    <div
      // Sandboxed container: `contain: content` keeps layout and painting (including position:fixed)
      // inside this box, and overflow keeps wide emails from breaking the page.
      className="email-html overflow-auto break-words [contain:content]"
      data-testid="email-body"
      dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(body) }}
    />
  );
}
