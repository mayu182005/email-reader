import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import fixture from '../../mocks/graph/messages.json';
import newMailTemplates from '../../mocks/graph/new-mail-templates.json';
import type { GraphCollection, GraphMessage } from '@/lib/mail/graph-types';
import { graphCollectionSchema, graphMessageSchema } from '@/lib/mail/schemas';

const valid: GraphMessage = {
  id: 'AAMkAGI2TG93AAA=',
  subject: 'Hello',
  from: { emailAddress: { name: 'Priya Sharma', address: 'priya.sharma@contoso.com' } },
  body: { contentType: 'html', content: '<p>Hi</p>' },
  bodyPreview: 'Hi',
  receivedDateTime: '2026-12-01T09:15:00Z',
};

describe('Graph DTO schemas (FR-2)', () => {
  it('FR-2: schema types match the Graph DTO interfaces', () => {
    expectTypeOf<z.infer<typeof graphMessageSchema>>().toEqualTypeOf<GraphMessage>();
    expectTypeOf<z.infer<typeof graphCollectionSchema>>().toEqualTypeOf<GraphCollection<GraphMessage>>();
  });

  it('FR-2: accepts a full Graph message', () => {
    expect(graphMessageSchema.parse(valid)).toEqual(valid);
  });

  it('FR-2: accepts a message with null subject and no from, body or bodyPreview', () => {
    const minimal = { id: 'x', subject: null, receivedDateTime: '2026-12-01T09:15:00Z' };
    expect(graphMessageSchema.parse(minimal)).toEqual(minimal);
  });

  it('FR-2: accepts a sender without a display name', () => {
    const m = { ...valid, from: { emailAddress: { address: 'no-reply@fabrikam.com' } } };
    expect(graphMessageSchema.parse(m).from?.emailAddress.name).toBeUndefined();
  });

  it('FR-2: strips Graph fields we do not read', () => {
    const parsed = graphMessageSchema.parse({ ...valid, isRead: false, toRecipients: [] });
    expect(parsed).not.toHaveProperty('isRead');
    expect(parsed).not.toHaveProperty('toRecipients');
  });

  it.each([
    ['missing id', { ...valid, id: undefined }],
    ['empty id', { ...valid, id: '' }],
    ['missing subject (must be string or null)', { ...valid, subject: undefined }],
    ['numeric subject', { ...valid, subject: 42 }],
    ['from without address', { ...valid, from: { emailAddress: { name: 'No Address' } } }],
    ['unknown body contentType', { ...valid, body: { contentType: 'rtf', content: 'x' } }],
    ['body without content', { ...valid, body: { contentType: 'text' } }],
    ['missing receivedDateTime', { ...valid, receivedDateTime: undefined }],
    ['non-ISO receivedDateTime', { ...valid, receivedDateTime: '01/12/2026 09:15' }],
    ['receivedDateTime with offset instead of Z', { ...valid, receivedDateTime: '2026-12-01T10:15:00+01:00' }],
  ])('FR-2: rejects a message with %s', (_label, bad) => {
    expect(graphMessageSchema.safeParse(bad).success).toBe(false);
  });

  it('FR-2: rejects a collection without a value array', () => {
    expect(graphCollectionSchema.safeParse({ '@odata.nextLink': null }).success).toBe(false);
    expect(graphCollectionSchema.safeParse({ value: {} }).success).toBe(false);
  });

  it('FR-2: accepts a null or absent @odata.nextLink', () => {
    expect(graphCollectionSchema.safeParse({ value: [], '@odata.nextLink': null }).success).toBe(true);
    expect(graphCollectionSchema.safeParse({ value: [] }).success).toBe(true);
  });
});

describe('Graph fixture contract (FR-2, NFR-4)', () => {
  const messages = fixture.value;

  it('FR-2: the fixture is a valid Graph message collection', () => {
    const result = graphCollectionSchema.safeParse(fixture);
    expect(result.success, result.success ? '' : result.error.message).toBe(true);
  });

  it.each(messages.map((m) => [m.id, m] as const))('FR-2: fixture record %s matches the Graph DTO schema', (_id, m) => {
    const result = graphMessageSchema.safeParse(m);
    expect(result.success, result.success ? '' : result.error.message).toBe(true);
  });

  it('NFR-4: fixture ids are unique', () => {
    expect(new Set(messages.map((m) => m.id)).size).toBe(messages.length);
  });

  it('NFR-4: has at least 6 messages covering the cases in section 7', () => {
    const parsed = graphCollectionSchema.parse(fixture).value;
    expect(parsed.length).toBeGreaterThanOrEqual(6);
    expect(parsed.some((m) => m.body?.contentType === 'html')).toBe(true);
    expect(parsed.some((m) => m.body?.contentType === 'text')).toBe(true);
    expect(parsed.some((m) => m.subject === null)).toBe(true);
    expect(parsed.some((m) => m.from && !m.from.emailAddress.name)).toBe(true);
    expect(parsed.some((m) => m.body?.content.includes('<script>'))).toBe(true);
    expect(parsed.some((m) => (m.body?.content.length ?? 0) > 2000)).toBe(true);
  });
});

describe('new-mail template fixture contract (change 001, FR-16)', () => {
  it('FR-16: every template is a valid Graph message', () => {
    const result = graphCollectionSchema.safeParse(newMailTemplates);
    expect(result.success, result.success ? '' : result.error.message).toBe(true);
    expect(newMailTemplates.value.length).toBeGreaterThanOrEqual(4);
  });
});
