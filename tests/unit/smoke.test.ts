import { describe, expect, it } from 'vitest';

describe('T1: scaffold', () => {
  it('T1: runs unit tests with Vitest', () => {
    expect(1 + 1).toBe(2);
  });

  it('T1: resolves the server-only stub', async () => {
    await expect(import('server-only')).resolves.toBeDefined();
  });
});
