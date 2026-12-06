import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '@/lib/config';

describe('config (FR-8)', () => {
  it('FR-8: defaults to the mock provider with no failure and no latency', () => {
    expect(parseConfig({})).toEqual({
      MAIL_PROVIDER: 'mock',
      MOCK_GRAPH_FAILURE: 'none',
      MOCK_GRAPH_LATENCY_MS: 0,
      POLL_INTERVAL_SECONDS: 30,
      POLL_MAX_BACKOFF_SECONDS: 300,
      MOCK_NEW_MAIL_EVERY_SECONDS: 20,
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
    expect(parseConfig({ MAIL_PROVIDER: '', MOCK_GRAPH_FAILURE: '', MOCK_GRAPH_LATENCY_MS: '' })).toMatchObject({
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

describe('polling settings (change 001: FR-10, FR-14, FR-16, AC-8)', () => {
  it('FR-10: POLL_INTERVAL_SECONDS defaults to 30', () => {
    expect(parseConfig({}).POLL_INTERVAL_SECONDS).toBe(30);
  });

  it.each(['5', '30', '3600'])('FR-10: accepts POLL_INTERVAL_SECONDS=%s', (v) => {
    expect(parseConfig({ POLL_INTERVAL_SECONDS: v }).POLL_INTERVAL_SECONDS).toBe(Number(v));
  });

  it('AC-8: POLL_INTERVAL_SECONDS=2 fails validation with a clear message', () => {
    expect(() => parseConfig({ POLL_INTERVAL_SECONDS: '2' })).toThrow(ConfigError);
    expect(() => parseConfig({ POLL_INTERVAL_SECONDS: '2' })).toThrow(/>=5[\s\S]*POLL_INTERVAL_SECONDS/);
  });

  it.each(['4', '3601', '7.5', 'fast'])('FR-10: rejects POLL_INTERVAL_SECONDS=%s', (v) => {
    expect(() => parseConfig({ POLL_INTERVAL_SECONDS: v })).toThrow(/POLL_INTERVAL_SECONDS/);
  });

  it('FR-14: POLL_MAX_BACKOFF_SECONDS defaults to 300 and allows 60-3600', () => {
    expect(parseConfig({}).POLL_MAX_BACKOFF_SECONDS).toBe(300);
    expect(parseConfig({ POLL_MAX_BACKOFF_SECONDS: '60' }).POLL_MAX_BACKOFF_SECONDS).toBe(60);
    expect(parseConfig({ POLL_MAX_BACKOFF_SECONDS: '3600' }).POLL_MAX_BACKOFF_SECONDS).toBe(3600);
  });

  it.each(['59', '3601'])('FR-14: rejects POLL_MAX_BACKOFF_SECONDS=%s', (v) => {
    expect(() => parseConfig({ POLL_MAX_BACKOFF_SECONDS: v })).toThrow(/POLL_MAX_BACKOFF_SECONDS/);
  });

  it('FR-16: MOCK_NEW_MAIL_EVERY_SECONDS defaults to 20; 0 turns arrivals off', () => {
    expect(parseConfig({}).MOCK_NEW_MAIL_EVERY_SECONDS).toBe(20);
    expect(parseConfig({ MOCK_NEW_MAIL_EVERY_SECONDS: '0' }).MOCK_NEW_MAIL_EVERY_SECONDS).toBe(0);
  });

  it.each(['-1', '1.5'])('FR-16: rejects MOCK_NEW_MAIL_EVERY_SECONDS=%s', (v) => {
    expect(() => parseConfig({ MOCK_NEW_MAIL_EVERY_SECONDS: v })).toThrow(/MOCK_NEW_MAIL_EVERY_SECONDS/);
  });
});
