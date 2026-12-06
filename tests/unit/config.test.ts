import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '@/lib/config';

describe('config (FR-8)', () => {
  it('FR-8: defaults to the mock provider with no failure and no latency', () => {
    expect(parseConfig({})).toEqual({
      MAIL_PROVIDER: 'mock',
      MOCK_GRAPH_FAILURE: 'none',
      MOCK_GRAPH_LATENCY_MS: 0,
    });
  });

  it('FR-8: accepts MAIL_PROVIDER=mock and MAIL_PROVIDER=graph', () => {
    expect(parseConfig({ MAIL_PROVIDER: 'mock' }).MAIL_PROVIDER).toBe('mock');
    expect(parseConfig({ MAIL_PROVIDER: 'graph' }).MAIL_PROVIDER).toBe('graph');
  });

  it('FR-8: rejects an unknown MAIL_PROVIDER with a message naming the variable', () => {
    expect(() => parseConfig({ MAIL_PROVIDER: 'imap' })).toThrow(ConfigError);
    expect(() => parseConfig({ MAIL_PROVIDER: 'imap' })).toThrow(/MAIL_PROVIDER/);
  });

  it('FR-8: treats an empty value as unset and applies the default', () => {
    expect(parseConfig({ MAIL_PROVIDER: '', MOCK_GRAPH_FAILURE: '', MOCK_GRAPH_LATENCY_MS: '' })).toEqual({
      MAIL_PROVIDER: 'mock',
      MOCK_GRAPH_FAILURE: 'none',
      MOCK_GRAPH_LATENCY_MS: 0,
    });
  });

  it.each(['none', 'throttle', 'unauthorized', 'server'] as const)(
    'FR-8: accepts MOCK_GRAPH_FAILURE=%s',
    (value) => {
      expect(parseConfig({ MOCK_GRAPH_FAILURE: value }).MOCK_GRAPH_FAILURE).toBe(value);
    },
  );

  it('FR-8: rejects an unknown MOCK_GRAPH_FAILURE', () => {
    expect(() => parseConfig({ MOCK_GRAPH_FAILURE: 'timeout' })).toThrow(/MOCK_GRAPH_FAILURE/);
  });

  it('FR-8: parses MOCK_GRAPH_LATENCY_MS as an integer', () => {
    expect(parseConfig({ MOCK_GRAPH_LATENCY_MS: '150' }).MOCK_GRAPH_LATENCY_MS).toBe(150);
  });

  it.each(['-1', '1.5', 'abc'])('FR-8: rejects MOCK_GRAPH_LATENCY_MS=%s', (value) => {
    expect(() => parseConfig({ MOCK_GRAPH_LATENCY_MS: value })).toThrow(/MOCK_GRAPH_LATENCY_MS/);
  });

  it('FR-8: reports every invalid variable in one error', () => {
    expect(() => parseConfig({ MAIL_PROVIDER: 'x', MOCK_GRAPH_FAILURE: 'y' })).toThrow(
      /MAIL_PROVIDER[\s\S]*MOCK_GRAPH_FAILURE/,
    );
  });

  it('FR-8: ignores unrelated environment variables', () => {
    expect(parseConfig({ PATH: '/usr/bin', POLL_INTERVAL_SECONDS: '30' })).not.toHaveProperty('PATH');
  });
});
