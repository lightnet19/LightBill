/**
 * Startup validation of security-relevant environment variables.
 * Called from src/instrumentation.ts when the server starts (not during
 * `next build`). In production a missing or weak secret stops the server
 * instead of silently falling back to a value that is public in the repo.
 */

const PLACEHOLDER = /ganti-dengan|change-me|changeme|your-|example|lightbill-super-secret|light\.bill-default/i;

interface Problem { name: string; message: string }

function checkSecret(name: string, value: string | undefined, minLength: number, required: boolean, problems: Problem[]) {
  if (!value) {
    if (required) problems.push({ name, message: 'belum di-set' });
    return;
  }
  if (value.length < minLength) problems.push({ name, message: `minimal ${minLength} karakter` });
  if (PLACEHOLDER.test(value)) problems.push({ name, message: 'masih berisi nilai contoh dari dokumentasi' });
}

export function environmentProblems(env: NodeJS.ProcessEnv = process.env): Problem[] {
  const problems: Problem[] = [];
  const jwtName = env.JWT_SECRET ? 'JWT_SECRET' : 'NEXTAUTH_SECRET';
  checkSecret(jwtName, env.JWT_SECRET || env.NEXTAUTH_SECRET, 32, true, problems);
  checkSecret('ENCRYPTION_KEY', env.ENCRYPTION_KEY, 32, true, problems);
  checkSecret('CRON_SECRET', env.CRON_SECRET, 24, true, problems);
  checkSecret('AI_API_KEY', env.AI_API_KEY, 32, false, problems);
  checkSecret('RADIUS_API_SECRET', env.RADIUS_API_SECRET, 24, false, problems);
  checkSecret('SIMULATOR_SECRET', env.SIMULATOR_SECRET, 24, false, problems);
  if (!env.DATABASE_URL) problems.push({ name: 'DATABASE_URL', message: 'belum di-set' });
  return problems;
}

export function validateEnv(env: NodeJS.ProcessEnv = process.env): void {
  const problems = environmentProblems(env);
  if (problems.length === 0) return;
  const list = problems.map((p) => `  - ${p.name}: ${p.message}`).join('\n');
  const hint = 'Buat nilai acak dengan: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"';
  if (env.NODE_ENV === 'production') {
    throw new Error(`[Light.Bill] Konfigurasi environment tidak aman, server tidak dijalankan:\n${list}\n${hint}`);
  }
  console.warn(`[Light.Bill] Peringatan konfigurasi (diabaikan di luar produksi):\n${list}`);
}
