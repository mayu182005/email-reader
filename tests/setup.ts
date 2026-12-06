import { afterEach } from 'vitest';

// Unmount React trees between tests (only matters in jsdom tests).
afterEach(async () => {
  if (typeof document !== 'undefined') {
    const { cleanup } = await import('@testing-library/react');
    cleanup();
  }
});
