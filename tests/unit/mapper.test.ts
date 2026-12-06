import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import fixture from '../../mocks/graph/messages.json';
import type { GraphMessage } from '@/lib/mail/graph-types';
import {
  NO_SUBJECT,
  UNKNOWN_SENDER_ADDRESS,
  parseGraphMessage,
  parseGraphMessages,
  toEmail,
  toSummary,
} from '@/lib/mail/mapper';
import type { Email, EmailSummary, MailProvider } from '@/lib/mail/types';

const base: GraphMessage = {
  id: 'AAMkAGI2TG93AAA=',
  subject: 'Invoice #4821 for November',
  from: { emailAddress: { name: 'Priya Sharma', address: 'priya.sharma@contoso.com' } },
  body: { contentType: 'html', content: '<p>Hi,</p>' },
  bodyPreview: 'Hi,',
  receivedDateTime: '2026-12-01T09:15:00Z',
};

describe('domain model (FR-1, FR-3)', () => {
  it('FR-3: Email has id, fromAddress, fromName, subject, body, bodyType, receivedAt', () => {
    expectTypeOf<keyof Email>().toEqualTypeOf<
      'id' | 'fromAddress' | 'fromName' | 'subject' | 'body' | 'bodyType' | 'receivedAt'
    >();
  });

  it('FR-3: EmailSummary has no body', () => {
    expectTypeOf<keyof EmailSummary>().toEqualTypeOf<
      'id' | 'fromAddress' | 'fromName' | 'subject' | 'preview' | 'receivedAt'
    >();
  });

  it('FR-1: MailProvider exposes listMessages and getMessage returning domain types', () => {
    expectTypeOf<MailProvider['listMessages']>().returns.resolves.toEqualTypeOf<EmailSummary[]>();
    expectTypeOf<MailProvider['getMessage']>().returns.resolves.toEqualTypeOf<Email | null>();
  });
});

describe('mapper: toEmail and toSummary (FR-3)', () => {
  it('FR-3: maps a full Graph message to a flat Email', () => {
    expect(toEmail(base)).toEqual({
      id: 'AAMkAGI2TG93AAA=',
      fromAddress: 'priya.sharma@contoso.com',
      fromName: 'Priya Sharma',
      subject: 'Invoice #4821 for November',
      body: '<p>Hi,</p>',
      bodyType: 'html',
      receivedAt: '2026-12-01T09:15:00Z',
    });
  });

  it('FR-3: maps a full Graph message to a summary with preview and no body', () => {
    expect(toSummary(base)).toEqual({
      id: 'AAMkAGI2TG93AAA=',
      fromAddress: 'priya.sharma@contoso.com',
      fromName: 'Priya Sharma',
      subject: 'Invoice #4821 for November',
      preview: 'Hi,',
      receivedAt: '2026-12-01T09:15:00Z',
    });
  });

  it('FR-3: keeps a text body and its line breaks unchanged', () => {
    const e = toEmail({ ...base, body: { contentType: 'text', content: 'Hey,\n\nLunch?\n- Tom' } });
    expect(e.bodyType).toBe('text');
    expect(e.body).toBe('Hey,\n\nLunch?\n- Tom');
  });

  it('FR-3: a missing body becomes "" with type text', () => {
    expect(toEmail({ ...base, body: undefined })).toMatchObject({ body: '', bodyType: 'text' });
  });

  it('FR-3: a missing bodyPreview becomes an empty preview', () => {
    expect(toSummary({ ...base, bodyPreview: undefined }).preview).toBe('');
  });

  it('FR-3: uses "unknown@unknown" as fromAddress when from is missing', () => {
    const noFrom: GraphMessage = { ...base, from: undefined };
    expect(toEmail(noFrom)).toMatchObject({ fromAddress: UNKNOWN_SENDER_ADDRESS, fromName: UNKNOWN_SENDER_ADDRESS });
    expect(toSummary(noFrom).fromAddress).toBe('unknown@unknown');
  });
});

describe('mapper: fallbacks (FR-7)', () => {
  it.each([
    ['null', null],
    ['empty', ''],
    ['whitespace only', '   '],
  ])('FR-7: shows (no subject) when subject is %s', (_label, subject) => {
    expect(toSummary({ ...base, subject }).subject).toBe(NO_SUBJECT);
    expect(toEmail({ ...base, subject }).subject).toBe('(no subject)');
  });

  it('FR-7: trims the subject', () => {
    expect(toSummary({ ...base, subject: '  Hello  ' }).subject).toBe('Hello');
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['whitespace only', '  '],
  ])('FR-7: falls back to the address when the sender name is %s', (_label, name) => {
    const m = { ...base, from: { emailAddress: { address: 'no-reply@fabrikam.com', ...(name === undefined ? {} : { name }) } } };
    expect(toSummary(m).fromName).toBe('no-reply@fabrikam.com');
    expect(toEmail(m).fromName).toBe('no-reply@fabrikam.com');
  });
});

describe('mapper: validation before mapping (FR-3)', () => {
  it('FR-3: returns a valid record typed', () => {
    const log = vi.fn();
    expect(parseGraphMessage(base, log)).toEqual(base);
    expect(log).not.toHaveBeenCalled();
  });

  it('FR-3: logs and skips an invalid record instead of throwing', () => {
    const log = vi.fn();
    const bad = { id: 'bad-1', subject: 'x', receivedDateTime: 'yesterday' };
    expect(() => parseGraphMessages([base, bad], log)).not.toThrow();
    expect(parseGraphMessages([base, bad], log)).toEqual([base]);
    expect(log).toHaveBeenCalledWith(
      'Skipping invalid Graph message',
      expect.objectContaining({ id: 'bad-1', issues: [expect.stringContaining('receivedDateTime')] }),
    );
  });

  it('FR-3: does not log message content for an invalid record', () => {
    const log = vi.fn();
    parseGraphMessage({ id: 'bad-2', subject: 'Secret subject', body: { contentType: 'rtf', content: 'secret body' } }, log);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain('secret body');
    expect(logged).not.toContain('Secret subject');
  });

  it.each([null, 42, 'text', []])('FR-3: skips a non-object record (%j)', (raw) => {
    const log = vi.fn();
    expect(parseGraphMessage(raw, log)).toBeNull();
    expect(log).toHaveBeenCalledOnce();
  });

  it('FR-3: maps every fixture record without skipping any', () => {
    const log = vi.fn();
    const parsed = parseGraphMessages(fixture.value, log);
    expect(log).not.toHaveBeenCalled();
    expect(parsed.map(toSummary)).toHaveLength(fixture.value.length);
  });
});
