import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.resetModules();
  vi.doUnmock('@/lib/config');
});

async function loadFactoryWith(MAIL_PROVIDER: 'mock' | 'graph') {
  vi.resetModules();
  vi.doMock('@/lib/config', () => ({
    config: {
      MAIL_PROVIDER,
      MOCK_GRAPH_FAILURE: 'none',
      MOCK_GRAPH_LATENCY_MS: 0,
      POLL_INTERVAL_SECONDS: 30,
      POLL_MAX_BACKOFF_SECONDS: 300,
      MOCK_NEW_MAIL_EVERY_SECONDS: 0,
    },
  }));
  const { getMailProvider } = await import('@/lib/mail/provider-factory');
  const { MockMailProvider } = await import('@/lib/mail/providers/mock-provider');
  return { getMailProvider, MockMailProvider };
}

describe('provider factory (FR-1, FR-8)', () => {
  it('FR-8: MAIL_PROVIDER=mock returns the MockMailProvider', async () => {
    const { getMailProvider, MockMailProvider } = await loadFactoryWith('mock');
    expect(getMailProvider()).toBeInstanceOf(MockMailProvider);
  });

  it('FR-1: the returned provider serves mail through the MailProvider interface', async () => {
    const { getMailProvider } = await loadFactoryWith('mock');
    const items = await getMailProvider().listMessages({ top: 2 });
    expect(items).toHaveLength(2);
  });

  it('FR-8: MAIL_PROVIDER=graph is not implemented yet', async () => {
    const { getMailProvider } = await loadFactoryWith('graph');
    expect(() => getMailProvider()).toThrow('Graph provider not implemented yet');
  });
});
