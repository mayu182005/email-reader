// Real Microsoft Graph provider: stub for now (system spec section 8, "Switching to real Microsoft Graph later").
import type { Email, EmailSummary, MailProvider } from '../types';

export class GraphMailProvider implements MailProvider {
  async listMessages(): Promise<EmailSummary[]> {
    throw new Error('Graph provider not implemented yet');
  }

  async getMessage(): Promise<Email | null> {
    throw new Error('Graph provider not implemented yet');
  }
}
