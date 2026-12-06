// Runs once when the Next.js server starts. Validates the environment so a bad setting
// stops `next start` / `next dev` at once with a clear message (change 001, AC-8).
// Next.js only logs an error thrown here and keeps serving 500s, so we exit explicitly.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { ConfigError, parseConfig } = await import('./lib/config-schema');
  try {
    parseConfig(process.env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(`\n${err.message}\n\nFix the environment variables above and start the server again.\n`);
    process.exit(1);
  }
}
