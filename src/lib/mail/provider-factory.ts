// Picks the MailProvider from MAIL_PROVIDER (FR-1, FR-8). Server-only (NFR-5).
import 'server-only';
import { config } from '@/lib/config';
import { MockMailProvider } from './providers/mock-provider';
import type { MailProvider } from './types';

export function getMailProvider(): MailProvider {
  switch (config.MAIL_PROVIDER) {
    case 'mock':
      return new MockMailProvider();
    case 'graph':
      throw new Error('Graph provider not implemented yet');
  }
}
