// Zod schemas for the Graph DTOs in graph-types.ts (FR-2, NFR-2).
// Unknown Graph fields (e.g. `@odata.context`, `toRecipients`) are stripped, not rejected.
import { z } from 'zod';

export const graphEmailAddressSchema = z.object({
  name: z.string().optional(),
  address: z.string().min(1),
});

export const graphRecipientSchema = z.object({
  emailAddress: graphEmailAddressSchema,
});

export const graphItemBodySchema = z.object({
  contentType: z.enum(['html', 'text']),
  content: z.string(),
});

export const graphMessageSchema = z.object({
  id: z.string().min(1),
  subject: z.string().nullable(),
  from: graphRecipientSchema.optional(),
  body: graphItemBodySchema.optional(),
  bodyPreview: z.string().optional(),
  // Graph returns UTC with a `Z` suffix; requiring it keeps string sorting by date correct.
  receivedDateTime: z.iso.datetime(),
});

/** A Graph collection response (`{ value: [...], "@odata.nextLink": ... }`) of the given item schema. */
export function graphCollectionSchemaOf<T extends z.ZodType>(item: T) {
  return z.object({
    value: z.array(item),
    '@odata.nextLink': z.string().nullable().optional(),
  });
}

export const graphCollectionSchema = graphCollectionSchemaOf(graphMessageSchema);
