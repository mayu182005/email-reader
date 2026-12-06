'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

/** Error banner with Retry (system spec section 6). Retry re-renders the current page on the server. */
export function ErrorBanner({ message }: { message: string }) {
  const router = useRouter();
  const [retrying, startTransition] = useTransition();

  return (
    <div role="alert" className="flex items-center justify-between gap-4 rounded border border-red-300 bg-red-50 px-4 py-3 text-red-800">
      <span>{message}</span>
      <button
        type="button"
        onClick={() => startTransition(() => router.refresh())}
        disabled={retrying}
        className="rounded border border-red-400 px-3 py-1 text-sm font-medium hover:bg-red-100 disabled:opacity-60"
      >
        {retrying ? 'Retrying…' : 'Retry'}
      </button>
    </div>
  );
}
