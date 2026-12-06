// Domain model used by API routes and UI (system spec section 4, FR-1, FR-3).
// UI code depends on these types and `MailProvider` only, never on Graph DTOs.

export interface EmailSummary {
  id: string;
  fromAddress: string;
  fromName: string; // falls back to fromAddress
  subject: string; // falls back to "(no subject)"
  preview: string;
  receivedAt: string; // ISO 8601
}

export interface Email extends Omit<EmailSummary, 'preview'> {
  body: string;
  bodyType: 'html' | 'text';
}

export interface ListOptions {
  top?: number;
}

export interface MailProvider {
  listMessages(opts?: ListOptions): Promise<EmailSummary[]>;
  getMessage(id: string): Promise<Email | null>;
}
