/**
 * Runs once when the server starts (not during `next build`).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { validateEnv } = await import('./lib/env');
    try {
      validateEnv();
    } catch (err) {
      // Next.js only logs a failing instrumentation hook and keeps the process
      // alive, answering every request with 500. Exit instead so process
      // managers (PM2, systemd, Docker) report the misconfiguration.
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    }

    // Reconnect the local WhatsApp (Baileys) session saved by an earlier QR
    // scan. Not fatal: the dashboard can still start it manually.
    try {
      const { autoStartWhatsAppEngine, loadWhatsAppSettings } = await import('./lib/whatsapp-engine');
      await loadWhatsAppSettings();
      await autoStartWhatsAppEngine();
    } catch (err) {
      console.error('[WhatsApp] Gagal menyambungkan ulang otomatis:', err instanceof Error ? err.message : err);
    }
  }
}
