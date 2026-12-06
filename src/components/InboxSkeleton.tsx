// Loading skeleton for the inbox list (system spec section 6).
export function InboxSkeleton() {
  return (
    <div aria-busy="true">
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
    </div>
  );
}
