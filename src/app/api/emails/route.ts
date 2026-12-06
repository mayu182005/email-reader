// GET /api/emails: email summaries, newest first (FR-4, FR-9). System spec section 6.
// `since` (change 001, FR-10): ISO 8601 UTC, inclusive; used by the polling dashboard.
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { toErrorResponse } from '@/lib/mail/errors';
import { getMailProvider } from '@/lib/mail/provider-factory';

const query = z.object({
  top: z.coerce.number().int().min(1).max(50).default(25),
  since: z.iso.datetime().optional(),
});

export async function GET(req: Request) {
  const parsed = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid top or since' } }, { status: 400 });
  }
  try {
    const items = await getMailProvider().listMessages(parsed.data);
    return NextResponse.json({ items });
  } catch (err) {
    return toErrorResponse(err);
  }
}
