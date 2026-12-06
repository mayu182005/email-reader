// Loading skeleton for /inbox (system spec section 6).
export default function InboxLoading() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-6" aria-busy="true">
      <h1 className="mb-4 text-2xl font-semibold">Inbox</h1>
      <p className="sr-only">Loading inbox…</p>
      <ul className="space-y-3" data-testid="inbox-skeleton" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex animate-pulse gap-4">
            <div className="h-4 w-1/4 rounded bg-gray-200" />
            <div className="h-4 flex-1 rounded bg-gray-200" />
            <div className="h-4 w-20 rounded bg-gray-200" />
          </li>
        ))}
      </ul>
    </main>
  );
}
