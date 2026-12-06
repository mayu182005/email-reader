import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { register } from '@/instrumentation';

let exit: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubEnv('NEXT_RUNTIME', 'nodejs');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('startup validation (change 001, AC-8)', () => {
  it('AC-8: POLL_INTERVAL_SECONDS=2 stops the server with a clear message', async () => {
    vi.stubEnv('POLL_INTERVAL_SECONDS', '2');
    await register();
    expect(exit).toHaveBeenCalledWith(1);
    const message = String(error.mock.calls[0]?.[0]);
    expect(message).toContain('Invalid environment configuration');
    expect(message).toContain('POLL_INTERVAL_SECONDS');
  });

  it('AC-8: valid settings start normally', async () => {
    vi.stubEnv('POLL_INTERVAL_SECONDS', '30');
    await register();
    expect(exit).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('AC-8: does nothing outside the Node.js runtime', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    vi.stubEnv('POLL_INTERVAL_SECONDS', '2');
    await register();
    expect(exit).not.toHaveBeenCalled();
  });
});
