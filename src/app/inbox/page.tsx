// /inbox: list of emails (US-1, US-2). The heading renders at once; the list streams in behind a skeleton.
// The skeleton is a <Suspense> fallback here rather than loading.tsx, so it does not also wrap /inbox/[id]
// (which would stream that page and stop notFound() from returning HTTP 404).
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { InboxSkeleton } from '@/components/InboxSkeleton';
import { InboxContent } from './InboxContent';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Inbox · Email Reader' };

export default function InboxPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <h1 className="mb-4 text-2xl font-semibold">Inbox</h1>
      <Suspense fallback={<InboxSkeleton />}>
        <InboxContent />
      </Suspense>
    </main>
  );
}
