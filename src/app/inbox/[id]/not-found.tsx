// Shown for an unknown message id (FR-5, AC-5).
import Link from 'next/link';

export default function MessageNotFound() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 text-center">
      <h1 className="text-2xl font-semibold">Message not found</h1>
      <p className="mt-2 text-gray-600">It may have been moved or deleted.</p>
      <p className="mt-4">
        <Link href="/inbox" className="text-blue-700 underline">
          Back to inbox
        </Link>
      </p>
    </main>
  );
}
