import { describe, expect, it } from 'vitest';
import { formatAbsoluteUtc, formatRelative } from '@/lib/time';

const now = new Date('2026-12-06T12:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('received time (US-2)', () => {
  it.each([
    ['30 seconds', ago(30_000), 'just now'],
    ['a future time (clock skew)', ago(-5 * MIN), 'just now'],
    ['1 minute', ago(MIN), '1m ago'],
    ['59 minutes', ago(59 * MIN), '59m ago'],
    ['2 hours', ago(2 * HOUR), '2h ago'],
    ['23 hours 59 minutes', ago(DAY - MIN), '23h ago'],
    ['1 day', ago(DAY), '1d ago'],
    ['6 days', ago(6 * DAY), '6d ago'],
  ])('US-2: %s ago shows "%s"', (_label, iso, expected) => {
    expect(formatRelative(iso, now)).toBe(expected);
  });

  it('US-2: older than a week in the same year shows day and month', () => {
    expect(formatRelative('2026-11-20T12:00:00Z', now)).toBe('20 Nov');
  });

  it('US-2: a different year includes the year', () => {
    expect(formatRelative('2025-07-15T12:00:00Z', now)).toBe('15 Jul 2025');
  });

  it('US-2: full date is formatted in UTC', () => {
    expect(formatAbsoluteUtc('2026-12-01T09:15:00Z')).toBe('1 Dec 2026, 09:15 UTC');
  });
});
