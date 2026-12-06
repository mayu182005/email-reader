// Mirrors Microsoft Graph v1.0 `message` (subset). See system spec section 4.
// Only the mapper and providers use these; UI code uses the domain types instead.

export interface GraphEmailAddress {
  name?: string;
  address: string;
}

export interface GraphRecipient {
  emailAddress: GraphEmailAddress;
}

export interface GraphItemBody {
  contentType: 'html' | 'text';
  content: string;
}

export interface GraphMessage {
  id: string;
  subject: string | null;
  from?: GraphRecipient;
  body?: GraphItemBody;
  bodyPreview?: string;
  receivedDateTime: string; // ISO 8601
}

export interface GraphCollection<T> {
  value: T[];
  '@odata.nextLink'?: string | null;
}

/** Graph error response body (system spec section 3). */
export interface GraphErrorBody {
  error: { code: string; message: string };
}
