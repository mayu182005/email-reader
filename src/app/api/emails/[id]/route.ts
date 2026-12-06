// GET /api/emails/[id]: one email with its body; unknown id -> 404 (FR-5). System spec section 6.
import { NextResponse } from 'next/server';
import { MailError, toErrorResponse } from '@/lib/mail/errors';
import { getMailProvider } from '@/lib/mail/provider-factory';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const item = await getMailProvider().getMessage(id);
    if (!item) throw new MailError('NOT_FOUND');
    return NextResponse.json({ item });
  } catch (err) {
    return toErrorResponse(err);
  }
}
