import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="text-2xl font-semibold">Email Reader</h1>
      <p className="mt-2">
        <Link href="/inbox" className="text-blue-700 underline">
          Open the inbox
        </Link>
      </p>
    </main>
  );
}
