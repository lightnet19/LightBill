import type { Customer, Package } from '@prisma/client';
import { formatPeriodIndonesian } from '@/lib/invoice-priority';
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  WASocket,
  delay,
  downloadContentFromMessage,
  type proto,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import path from 'path';
import fs from 'fs';
import { prisma } from './prisma';
import { performOcr } from './ocr';
import { randomUUID } from 'crypto';
import { saveReceiptImage, ReceiptError, MAX_RECEIPT_BYTES } from './receipt-storage';
import { getRouterClient } from './mikrotik';
import { errorMessage } from '@/lib/errors';
import { zonedParts } from '@/lib/time';
import { generatePppoePassword } from '@/lib/pppoe-generator';
import { findOrOpenConversation, resolvedConversation } from '@/lib/chat-conversation';
import { agentReply } from '@/lib/ai/whatsapp-agent';

// ─────────────────────────────────────────────
// ANTI-BAN CONFIGURATION
// ─────────────────────────────────────────────
export interface BlastConfig {
  // Delay between each message (ms) — randomised around this mean
  minDelayMs: number;       // default 8000  (8s)
  maxDelayMs: number;       // default 22000 (22s)
  // Batch size before a longer cooldown pause
  batchSize: number;        // default 5
  batchCooldownMs: number;  // default 120000 (2 min)
  // Hard daily limit to avoid account flag
  dailyLimit: number;       // default 200
  // Simulate typing indicator before each message
  typingSimulation: boolean;
  typingDurationMs: number; // how long to show "typing…"
}

export interface BlastQueueItem {
  phone: string;
  message: string;
  customerId?: string;
  customerName?: string;
}

export interface BlastJob {
  id: string;
  tenantId: string;
  staffId?: string;
  cohort: string;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
  status: 'queued' | 'running' | 'paused' | 'done' | 'error';
  startedAt: Date | null;
  finishedAt: Date | null;
  config: BlastConfig;
  queue: BlastQueueItem[];
  processedIndex: number;
  logs: string[];
  /** Incremented by every run; a loop stops when it is no longer current. */
  runId: number;
}

// ─────────────────────────────────────────────
// GLOBAL SINGLETON STATE
// ─────────────────────────────────────────────
interface GlobalWhatsAppState {
  sock: WASocket | null;
  status: 'disconnected' | 'initializing' | 'pairing' | 'connected';
  qrCode: string | null;
  logs: string[];
  uptime: Date | null;
  botEnabled: boolean;
  gatewayMode: 'cloud' | 'local';
  apiUrl: string;
  apiKey: string;
  phoneNumber: string;
  // Anti-ban state
  blastJob: BlastJob | null;
  dailySentCount: number;
  dailyCountResetDate: string; // YYYY-MM-DD
  defaultBlastConfig: BlastConfig;
  /** Gateway settings were read from the database (see loadWhatsAppSettings). */
  settingsLoaded: boolean;
  /** Set while staff disconnect the engine on purpose, so it does not reconnect by itself. */
  manualStop: boolean;
}

const globalObject = global as typeof globalThis & { whatsappEngine?: GlobalWhatsAppState };

/** Calendar day in the ISP's time zone (APP_TIMEZONE, default WIB). */
function todayKey(): string {
  const p = zonedParts(new Date());
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

const DEFAULT_BLAST_CONFIG: BlastConfig = {
  minDelayMs: 8000,
  maxDelayMs: 22000,
  batchSize: 5,
  batchCooldownMs: 120_000,
  dailyLimit: 200,
  typingSimulation: true,
  typingDurationMs: 2500,
};

if (!globalObject.whatsappEngine) {
  globalObject.whatsappEngine = {
    sock: null,
    status: 'disconnected',
    qrCode: null,
    logs: [
      '[SYSTEM] WhatsApp Gateway engine initialized.',
      '[SYSTEM] Anti-Ban Blast Queue system aktif.',
    ],
    uptime: null,
    botEnabled: true,
    gatewayMode: 'local',
    apiUrl: 'https://api.fonnte.com',
    apiKey: '',
    phoneNumber: '',
    blastJob: null,
    dailySentCount: 0,
    dailyCountResetDate: todayKey(),
    defaultBlastConfig: { ...DEFAULT_BLAST_CONFIG },
    settingsLoaded: false,
    manualStop: false,
  };
}

export const waEngine: GlobalWhatsAppState = globalObject.whatsappEngine;

// ─────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────
export function addEngineLog(message: string) {
  const time = new Date().toLocaleTimeString('id-ID');
  const line = `[${time}] ${message}`;
  waEngine.logs.push(line);
  if (waEngine.logs.length > 80) waEngine.logs.shift();
}

function addBlastLog(message: string) {
  if (!waEngine.blastJob) return;
  const time = new Date().toLocaleTimeString('id-ID');
  waEngine.blastJob.logs.push(`[${time}] ${message}`);
  if (waEngine.blastJob.logs.length > 200) waEngine.blastJob.logs.shift();
  addEngineLog(message); // mirror to engine log
}

function extractNumber(jid: string): string {
  return jid.split('@')[0];
}

/** Random integer between min and max (inclusive) */
function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** Random delay between minDelayMs and maxDelayMs */
async function humanDelay(min: number, max: number) {
  const ms = randInt(min, max);
  addBlastLog(`[ANTI-BAN] Jeda acak ${(ms / 1000).toFixed(1)}s sebelum pesan berikutnya...`);
  await delay(ms);
}

/** Reset daily counter if date has changed */
function checkDailyReset() {
  // The daily limit resets at local midnight, not at 07:00 WIB (UTC midnight).
  const today = todayKey();
  if (waEngine.dailyCountResetDate !== today) {
    waEngine.dailySentCount = 0;
    waEngine.dailyCountResetDate = today;
    addEngineLog('[ANTI-BAN] Penghitung harian direset (hari baru).');
  }
}

/** Format phone to WA JID */
function toJid(phone: string): string {
  let p = phone.replace(/[^0-9]/g, '');
  if (p.startsWith('0')) p = '62' + p.slice(1);
  return `${p}@s.whatsapp.net`;
}

// ─────────────────────────────────────────────
// BAILEYS ENGINE LIFECYCLE
// ─────────────────────────────────────────────
// ─────────────────────────────────────────────
// PERSISTED SETTINGS (Tenant.wa*)
// ─────────────────────────────────────────────
export interface WhatsAppSettings {
  gatewayMode?: 'local' | 'cloud';
  apiUrl?: string;
  apiKey?: string;
  phoneNumber?: string;
  botEnabled?: boolean;
}

function applySettings(t: {
  waGatewayMode: string; waApiUrl: string | null; waApiKey: string | null; waPhoneNumber: string | null;
  waBotEnabled: boolean; waBlastConfig: string | null;
}) {
  waEngine.gatewayMode = t.waGatewayMode === 'cloud' ? 'cloud' : 'local';
  waEngine.apiUrl = t.waApiUrl || 'https://api.fonnte.com';
  waEngine.apiKey = t.waApiKey || '';
  waEngine.phoneNumber = t.waPhoneNumber || '';
  waEngine.botEnabled = t.waBotEnabled;
  let blast: Partial<BlastConfig> = {};
  try { blast = t.waBlastConfig ? JSON.parse(t.waBlastConfig) : {}; } catch { /* keep defaults */ }
  waEngine.defaultBlastConfig = { ...DEFAULT_BLAST_CONFIG, ...(blastConfigError(blast) ? {} : blast) };
}

const SETTINGS_SELECT = {
  waGatewayMode: true, waApiUrl: true, waApiKey: true, waPhoneNumber: true, waBotEnabled: true, waBlastConfig: true,
} as const;

/**
 * Loads the gateway settings saved in the database into the engine. The
 * engine is one per installation (one WhatsApp number), so it uses the ISP
 * that configured WhatsApp, or the first ISP.
 */
export async function loadWhatsAppSettings(): Promise<void> {
  const configured = await prisma.tenant.findFirst({
    where: { OR: [{ waApiKey: { not: null } }, { waGatewayMode: 'cloud' }, { waPhoneNumber: { not: null } }, { waBlastConfig: { not: null } }] },
    orderBy: { createdAt: 'asc' },
    select: SETTINGS_SELECT,
  });
  const tenant = configured ?? await prisma.tenant.findFirst({ orderBy: { createdAt: 'asc' }, select: SETTINGS_SELECT });
  if (tenant) applySettings(tenant);
  waEngine.settingsLoaded = true;
}

/** Loads the saved settings once per process (lazy, for routes and senders). */
export async function ensureWhatsAppSettings(): Promise<void> {
  if (!waEngine.settingsLoaded) await loadWhatsAppSettings();
}

/** Saves gateway and/or anti-ban settings for an ISP and applies them. */
export async function saveWhatsAppSettings(
  tenantId: string,
  settings: WhatsAppSettings | undefined,
  blastConfig: Partial<BlastConfig> | undefined,
): Promise<void> {
  const data: Record<string, unknown> = {};
  if (settings) {
    if (settings.gatewayMode !== undefined) data.waGatewayMode = settings.gatewayMode === 'cloud' ? 'cloud' : 'local';
    if (settings.apiUrl !== undefined) data.waApiUrl = settings.apiUrl || null;
    if (settings.apiKey !== undefined) data.waApiKey = settings.apiKey || null;
    if (settings.phoneNumber !== undefined) data.waPhoneNumber = settings.phoneNumber || null;
    if (settings.botEnabled !== undefined) data.waBotEnabled = !!settings.botEnabled;
  }
  if (blastConfig) data.waBlastConfig = JSON.stringify({ ...waEngine.defaultBlastConfig, ...blastConfig });
  const tenant = await prisma.tenant.update({ where: { id: tenantId }, data, select: SETTINGS_SELECT });
  applySettings(tenant);
  waEngine.settingsLoaded = true;
}

/** Folder holding the Baileys login (multi-device auth state). */
/**
 * Where the saved login lives. WHATSAPP_SESSION_DIR keeps it outside the app
 * folder, so a new release folder or a different working directory does not
 * lose it and force another QR scan.
 */
export function whatsappSessionDir(): string {
  const configured = process.env.WHATSAPP_SESSION_DIR?.trim();
  return configured ? path.resolve(process.cwd(), configured) : path.join(process.cwd(), 'whatsapp_session');
}

/** True when a Baileys login was saved earlier (QR already scanned). */
export function hasSavedWhatsAppSession(dir = whatsappSessionDir()): boolean {
  return fs.existsSync(path.join(dir, 'creds.json'));
}

/**
 * Called once at server start: reconnect the local WhatsApp engine when a
 * login was saved, so notifications keep working after a restart without an
 * admin pressing "Start". Set WHATSAPP_AUTOSTART=false to disable.
 */
export async function autoStartWhatsAppEngine(
  opts: { dir?: string; start?: () => Promise<void> } = {},
): Promise<boolean> {
  if (process.env.WHATSAPP_AUTOSTART === 'false') return false;
  if (!hasSavedWhatsAppSession(opts.dir)) return false;
  // The ISP chose the cloud gateway: keep the local session asleep.
  if (waEngine.gatewayMode === 'cloud') return false;
  addEngineLog('[SYSTEM] Sesi WhatsApp tersimpan ditemukan. Menyambungkan ulang otomatis...');
  await (opts.start ?? startWhatsAppEngine)();
  return true;
}

export async function startWhatsAppEngine() {
  if (waEngine.sock || ['connected', 'initializing'].includes(waEngine.status)) {
    addEngineLog('[SYSTEM] Engine sudah berjalan.');
    return;
  }

  waEngine.manualStop = false;
  waEngine.status = 'initializing';
  addEngineLog('[ENGINE] Memulai embedded Baileys WhatsApp client (Multi-Device)...');

  try {
    const sessionDir = whatsappSessionDir();
    if (!fs.existsSync(sessionDir)) fs.mkdirSync(sessionDir, { recursive: true });

    // Baileys helper, not a React hook (the name only starts with "use").
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
    addEngineLog('[ENGINE] Credentials storage dimuat.');

    // Fetch latest WA Web version — Baileys' bundled default goes stale and
    // WhatsApp rejects it with CB:failure 405 (see GitHub issue #1).
    let waVersion: [number, number, number];
    try {
      const latest = await fetchLatestBaileysVersion();
      waVersion = latest.version;
      addEngineLog(`[ENGINE] Menggunakan versi WA Web ${waVersion.join('.')} (terbaru).`);
    } catch {
      waVersion = [2, 3000, 1043857760];
      addEngineLog('[ENGINE] Gagal fetch versi terbaru, pakai fallback [2,3000,1043857760].');
    }

    const sock = makeWASocket({
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      version: waVersion,
    });

    waEngine.sock = sock;
    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        waEngine.status = 'pairing';
        try {
          waEngine.qrCode = await QRCode.toDataURL(qr);
          addEngineLog('[ENGINE] QR Code siap dipindai. Buka WhatsApp > Tautkan Perangkat.');
        } catch { addEngineLog('[ERROR] Gagal membuat QR Code image.'); }
      }

      if (connection === 'open') {
        waEngine.status = 'connected';
        waEngine.qrCode = null;
        waEngine.uptime = new Date();
        const num = extractNumber(sock.user?.id || '');
        addEngineLog(`[ENGINE] ✅ Terhubung sebagai +${num}`);
        try {
          // The local engine serves the installation's ISP; there is no tenant
          // with the id 'default', so look the ISP up instead.
          const tenant = await prisma.tenant.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } });
          if (tenant) {
            await prisma.activityLog.create({
              data: { tenantId: tenant.id, action: 'whatsapp_local_connect', detail: `Engine terhubung sebagai +${num}` }
            });
          }
        } catch { /* ignore */ }
      }

      if (connection === 'close') {
        waEngine.sock = null;
        waEngine.qrCode = null;
        waEngine.uptime = null;
        const code = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        const loggedOut = code === DisconnectReason.loggedOut;
        const shouldReconnect = !loggedOut && !waEngine.manualStop;
        addEngineLog(`[ENGINE] Koneksi terputus (kode: ${code}). Reconnect: ${shouldReconnect}`);
        waEngine.status = 'disconnected';

        if (shouldReconnect) {
          setTimeout(startWhatsAppEngine, 3000);
        } else if (loggedOut) {
          // WhatsApp itself ended this login (device removed on the phone, or revoked by WhatsApp).
          try { fs.rmSync(whatsappSessionDir(), { recursive: true, force: true }); } catch { /* ignore */ }
          addEngineLog('[ENGINE] WhatsApp mengakhiri tautan perangkat ini (dikeluarkan dari ponsel atau dicabut WhatsApp). Sesi dihapus; pairing ulang diperlukan.');
        } else {
          addEngineLog('[ENGINE] Diputus sementara. Login tersimpan; tekan Sambungkan untuk memakainya lagi tanpa scan.');
        }
      }
    });

    // Listen for incoming messages
    sock.ev.on('messages.upsert', async (m) => {
      if (m.type !== 'notify') return;
      for (const msg of m.messages) {
        if (msg.key.fromMe || !msg.message) continue;
        const jid = msg.key.remoteJid;
        if (!jid?.endsWith('@s.whatsapp.net')) continue;
        
        const senderNum = extractNumber(jid);
        const imageMessage = msg.message.imageMessage;
        
        // Find if this number belongs to a customer
        const matchedCust = await prisma.customer.findFirst({
          where: { phone: { contains: senderNum.slice(-8) } },
          include: { package: true, tenant: true }
        });

        if (matchedCust) {
          // Get or create conversation in DB on whatsapp channel
          const conversation = await findOrOpenConversation(matchedCust.tenantId, matchedCust.id, 'whatsapp');

          if (imageMessage) {
            // Update conversation unread & time
            await prisma.chatConversation.update({
              where: { id: conversation.id },
              data: {
                lastMessageAt: new Date(),
                unreadByStaff: { increment: 1 }
              }
            });

            if (waEngine.botEnabled && conversation.subject !== 'livechat') {
              addEngineLog(`[BOT] Gambar masuk dari +${senderNum}, mendeteksi bukti transfer...`);
              handleImageMessage(sock, jid, senderNum, imageMessage, conversation.id, false).catch(err => {
                addEngineLog(`[BOT ERROR] Gagal memproses gambar dari +${senderNum}: ${errorMessage(err)}`);
              });
            } else {
              addEngineLog(`[LIVECHAT] Gambar masuk dari +${senderNum} (bot nonaktif/livechat bypass).`);
              handleImageMessage(sock, jid, senderNum, imageMessage, conversation.id, true).catch(err => {
                addEngineLog(`[BOT ERROR] Gagal menyimpan gambar dari +${senderNum}: ${errorMessage(err)}`);
              });
            }
            continue;
          }

          const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
          if (text.trim()) {
            // Save text message to DB
            await prisma.chatMessage.create({
              data: {
                conversationId: conversation.id,
                senderType: 'customer',
                senderId: matchedCust.id,
                senderName: matchedCust.name,
                content: text,
                contentType: 'text',
              }
            });

            // Update conversation unread & time
            await prisma.chatConversation.update({
              where: { id: conversation.id },
              data: {
                lastMessageAt: new Date(),
                unreadByStaff: { increment: 1 }
              }
            });

            // If subject is 'livechat', bypass bot replies completely
            if (conversation.subject === 'livechat') {
              if (text.trim().toLowerCase() === '!menu') {
                // Return to bot menu
                await prisma.chatConversation.update({
                  where: { id: conversation.id },
                  data: { subject: null, ...resolvedConversation }
                });
                await handleBotReply(sock, jid, senderNum, text, matchedCust, conversation.id);
              } else {
                addEngineLog(`[LIVECHAT] Pesan dari +${senderNum} masuk ke live chat (bot dibypass).`);
              }
            } else {
              if (waEngine.botEnabled) {
                addEngineLog(`[BOT] Pesan masuk dari +${senderNum}: "${text.slice(0, 50)}"`);
                await answerWithBot(sock, jid, senderNum, text, matchedCust, conversation.id);
              }
            }
          }
        } else {
          // Unregistered number
          const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
          if (imageMessage && waEngine.botEnabled) {
            handleImageMessage(sock, jid, senderNum, imageMessage).catch(() => {});
          } else if (text.trim() && waEngine.botEnabled) {
            await handleBotReply(sock, jid, senderNum, text);
          }
        }
      }
    });

  } catch (err) {
    waEngine.status = 'disconnected';
    addEngineLog(`[FATAL] Engine gagal start: ${errorMessage(err)}`);
  }
}

export async function stopWhatsAppEngine() {
  addEngineLog('[ENGINE] Menghentikan engine...');

  // Stop blast if running
  if (waEngine.blastJob && waEngine.blastJob.status === 'running') {
    waEngine.blastJob.status = 'paused';
    addBlastLog('[BLAST] Blast dihentikan karena engine dimatikan.');
  }

  if (waEngine.sock) {
    try { await waEngine.sock.logout(); } catch { /* ignore */ }
    waEngine.sock = null;
  }
  waEngine.status = 'disconnected';
  waEngine.qrCode = null;
  waEngine.uptime = null;

  try { fs.rmSync(whatsappSessionDir(), { recursive: true, force: true }); } catch { /* ignore */ }
  addEngineLog('[ENGINE] Session cleared. Engine berhenti.');
}

/**
 * Closes the connection but keeps the saved login, so the next start
 * reconnects without a QR scan. Unlike stopWhatsAppEngine it does not log the
 * device out of WhatsApp and does not delete the session folder.
 */
export async function disconnectWhatsAppEngine() {
  addEngineLog('[ENGINE] Memutus koneksi sementara (login tetap tersimpan)...');
  waEngine.manualStop = true;

  if (waEngine.blastJob && waEngine.blastJob.status === 'running') {
    waEngine.blastJob.status = 'paused';
    addBlastLog('[BLAST] Blast dijeda karena koneksi diputus.');
  }

  const sock = waEngine.sock;
  waEngine.sock = null;
  if (sock) {
    try { sock.end(undefined); } catch { /* ignore */ }
  }
  waEngine.status = 'disconnected';
  waEngine.qrCode = null;
  waEngine.uptime = null;
}

// ─────────────────────────────────────────────
// ANTI-BAN BLAST QUEUE ENGINE
// ─────────────────────────────────────────────

/** Create and enqueue a new blast job — does NOT start sending immediately */
export class BlastBusyError extends Error {}

/**
 * Anti-ban settings an admin may choose. Values outside these bounds (e.g.
 * no delay, or thousands of messages a day) get WhatsApp numbers banned.
 * Returns an error message, or null when the (partial) config is acceptable.
 */
export function blastConfigError(cfg: unknown): string | null {
  if (cfg === undefined || cfg === null) return null;
  if (typeof cfg !== 'object') return 'Konfigurasi blast tidak valid.';
  const c = { ...waEngine.defaultBlastConfig, ...(cfg as Partial<BlastConfig>) };
  const int = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
  if (!int(c.minDelayMs, 3_000, 600_000)) return 'Jeda minimum harus 3–600 detik.';
  if (!int(c.maxDelayMs, c.minDelayMs, 900_000)) return 'Jeda maksimum harus ≥ jeda minimum dan ≤ 900 detik.';
  if (!int(c.batchSize, 1, 50)) return 'Ukuran batch harus 1–50 pesan.';
  if (!int(c.batchCooldownMs, 30_000, 3_600_000)) return 'Cooldown batch harus 30 detik–60 menit.';
  if (!int(c.dailyLimit, 1, 1_000)) return 'Batas harian harus 1–1000 pesan.';
  if (typeof c.typingSimulation !== 'boolean') return 'Simulasi mengetik harus true/false.';
  if (!int(c.typingDurationMs, 0, 15_000)) return 'Durasi mengetik harus 0–15 detik.';
  return null;
}

/** True while a blast is sending or paused mid-way (it still owns the queue). */
export function hasActiveBlast(): boolean {
  const s = waEngine.blastJob?.status;
  return s === 'running' || s === 'paused' || s === 'queued';
}

export function createBlastJob(params: {
  tenantId: string;
  staffId?: string;
  cohort: string;
  queue: BlastQueueItem[];
  config?: Partial<BlastConfig>;
}): BlastJob {
  // Replacing a running job would leave its loop sending in the background.
  if (hasActiveBlast()) {
    throw new BlastBusyError('Masih ada blast yang berjalan atau dijeda. Selesaikan atau hapus dulu.');
  }
  const job: BlastJob = {
    id: `blast_${Date.now()}`,
    tenantId: params.tenantId,
    staffId: params.staffId,
    cohort: params.cohort,
    totalTargets: params.queue.length,
    sentCount: 0,
    failedCount: 0,
    status: 'queued',
    startedAt: null,
    finishedAt: null,
    config: { ...waEngine.defaultBlastConfig, ...params.config },
    queue: params.queue,
    processedIndex: 0,
    logs: [],
    runId: 0,
  };

  waEngine.blastJob = job;
  addBlastLog(`[BLAST] Job baru dibuat: ${job.id} — ${job.totalTargets} target, cohort [${job.cohort}]`);
  addBlastLog(`[BLAST] Konfigurasi: delay ${job.config.minDelayMs/1000}s–${job.config.maxDelayMs/1000}s, batch ${job.config.batchSize} pesan, cooldown ${job.config.batchCooldownMs/60000}mnt, limit harian ${job.config.dailyLimit}.`);
  return job;
}

/** Start executing the current blast job with full anti-ban logic */
export async function runBlastJob() {
  // Only wait when settings are not loaded yet: a resumed job must flip to
  // "running" right away, before an older loop wakes up.
  if (!waEngine.settingsLoaded) await loadWhatsAppSettings();
  const job = waEngine.blastJob;
  if (!job || job.status === 'done') {
    addEngineLog('[BLAST] Tidak ada job aktif untuk dijalankan.');
    return;
  }
  if (job.status === 'running') {
    addEngineLog('[BLAST] Job sudah berjalan.');
    return;
  }

  job.status = 'running';
  job.startedAt = job.startedAt || new Date();
  // A resumed job may still have an older loop asleep in a delay; this run
  // takes over and the old loop stops when it wakes.
  const runId = ++job.runId;
  const current = () => waEngine.blastJob === job && job.runId === runId && job.status === 'running';
  addBlastLog(`[BLAST] ▶ Memulai pengiriman. Target: ${job.totalTargets} kontak.`);

  checkDailyReset();

  let inBatchCount = 0;

  while (job.processedIndex < job.queue.length) {
    // Check pause/stop/clear signal, or a newer run of the same job
    if (!current()) {
      if (waEngine.blastJob === job && job.runId === runId) addBlastLog('[BLAST] ⏸ Job dijeda/dihentikan secara manual.');
      return;
    }

    // Check daily limit
    if (waEngine.dailySentCount >= job.config.dailyLimit) {
      job.status = 'paused';
      addBlastLog(`[ANTI-BAN] ⚠ Batas harian ${job.config.dailyLimit} pesan tercapai! Blast dijeda otomatis hingga besok.`);
      break;
    }

    const item = job.queue[job.processedIndex];
    job.processedIndex++;
    inBatchCount++;

    const sent = await sendSingleMessageSafe(item, job.config);
    if (sent) {
      job.sentCount++;
      waEngine.dailySentCount++;
      addBlastLog(`[BLAST] ✅ [${job.sentCount}/${job.totalTargets}] Terkirim ke ${item.customerName || item.phone}`);
    } else {
      job.failedCount++;
      addBlastLog(`[BLAST] ❌ Gagal kirim ke ${item.customerName || item.phone}`);
    }

    // Batch cooldown: after every `batchSize` messages, take a long break
    if (inBatchCount >= job.config.batchSize && job.processedIndex < job.queue.length) {
      inBatchCount = 0;
      const cooldownMin = (job.config.batchCooldownMs / 60000).toFixed(1);
      addBlastLog(`[ANTI-BAN] 🛑 Batch selesai. Cooldown ${cooldownMin} menit untuk menghindari deteksi spam...`);
      await delay(job.config.batchCooldownMs);
      if (!current()) return;
      addBlastLog(`[ANTI-BAN] ✅ Cooldown selesai. Melanjutkan pengiriman...`);
      checkDailyReset();
    } else if (job.processedIndex < job.queue.length) {
      // Human-like random delay between messages
      await humanDelay(job.config.minDelayMs, job.config.maxDelayMs);
    }
  }

  if (current()) {
    job.status = 'done';
    job.finishedAt = new Date();
    addBlastLog(`[BLAST] 🎉 Selesai! Terkirim: ${job.sentCount}, Gagal: ${job.failedCount}, Total: ${job.totalTargets}.`);

    // Log summary to ActivityLog
    try {
      await prisma.activityLog.create({
        data: {
          tenantId: job.tenantId,
          staffId: job.staffId,
          action: 'whatsapp_send',
          detail: `Blast selesai. Cohort [${job.cohort}]: ${job.sentCount}/${job.totalTargets} terkirim, ${job.failedCount} gagal.`,
        }
      });
    } catch { /* ignore */ }
  }
}

/** Send a single message with typing simulation and safe error handling */
async function sendSingleMessageSafe(
  item: BlastQueueItem,
  config: BlastConfig
): Promise<boolean> {
  if (waEngine.gatewayMode === 'cloud') {
    return sendViaCloud(item);
  }

  if (waEngine.status !== 'connected' || !waEngine.sock) {
    addEngineLog(`[WARNING] Engine tidak terhubung. Pesan ke ${item.phone} dilewati.`);
    return false;
  }

  try {
    const jid = toJid(item.phone);

    // Typing simulation — makes the account behave like a human
    if (config.typingSimulation) {
      await waEngine.sock.sendPresenceUpdate('composing', jid);
      await delay(config.typingDurationMs);
      await waEngine.sock.sendPresenceUpdate('paused', jid);
    }

    await waEngine.sock.sendMessage(jid, { text: item.message });
    return true;
  } catch (err) {
    addEngineLog(`[ERROR] Kirim ke ${item.phone}: ${errorMessage(err)}`);
    return false;
  }
}

/**
 * Cloud gateway (Fonnte-compatible): POST {apiUrl}/send with the API key in
 * the Authorization header and `target`/`message` as form fields. Delivered
 * only when the provider answers `status: true`.
 */
async function sendViaCloud(item: BlastQueueItem): Promise<boolean> {
  if (!waEngine.apiKey) {
    addEngineLog(`[CLOUD] API key belum diisi. Pesan ke ${item.phone} tidak dikirim.`);
    return false;
  }
  const target = toJid(item.phone).split('@')[0];
  const base = (waEngine.apiUrl || 'https://api.fonnte.com').replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/send`, {
      method: 'POST',
      headers: { Authorization: waEngine.apiKey },
      body: new URLSearchParams({ target, message: item.message }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json().catch(() => null) as { status?: boolean; reason?: string; detail?: string } | null;
    if (res.ok && data?.status === true) {
      addEngineLog(`[CLOUD] Terkirim ke ${target}.`);
      return true;
    }
    addEngineLog(`[CLOUD] Gagal kirim ke ${target}: ${data?.reason || data?.detail || `HTTP ${res.status}`}`);
    return false;
  } catch (err) {
    addEngineLog(`[CLOUD] Gagal kirim ke ${target}: ${errorMessage(err)}`);
    return false;
  }
}

/** WhatsApp can deliver: the local engine is connected, or the cloud gateway has a key. */
export function isWhatsAppReady(): boolean {
  if (waEngine.gatewayMode === 'cloud') return !!waEngine.apiKey;
  return waEngine.status === 'connected' && !!waEngine.sock;
}

/** Direct send (for single auto-triggered messages like payment receipt) */
export async function sendWhatsAppMessage(phone: string, text: string): Promise<boolean> {
  await ensureWhatsAppSettings();
  return sendSingleMessageSafe({ phone, message: text }, waEngine.defaultBlastConfig);
}

/** Pause current running blast */
export function pauseBlastJob() {
  if (waEngine.blastJob?.status === 'running') {
    waEngine.blastJob.status = 'paused';
    addBlastLog('[BLAST] ⏸ Blast dijeda oleh admin.');
  }
}

/** Resume a paused blast */
export function resumeBlastJob() {
  if (waEngine.blastJob?.status === 'paused') {
    addBlastLog('[BLAST] ▶ Melanjutkan blast...');
    // Fire-and-forget; re-entry is guarded inside runBlastJob
    runBlastJob();
  }
}

// ─────────────────────────────────────────────
// AUTO-REPLY BOT LOGIC
// ─────────────────────────────────────────────
/**
 * Answers a registered customer's message: the AI agent when the ISP switched
 * it on; if it cannot (off, budget spent, AI service down) the number-menu bot.
 */
export async function answerWithBot(
  sock: WASocket,
  jid: string,
  senderNum: string,
  text: string,
  customer: Customer & { package: Package | null },
  conversationId: string,
): Promise<void> {
  const ai = await agentReply(customer, conversationId, text, addEngineLog);
  if (ai.handled) {
    await sendBotMessageWithPresence(sock, jid, ai.reply);
    if (ai.handedOff) addEngineLog(`[AI] Percakapan +${senderNum} diteruskan ke staf.`);
    return;
  }
  await handleBotReply(sock, jid, senderNum, text, customer, conversationId);
}

async function handleBotReply(
  sock: WASocket,
  senderJid: string,
  senderNum: string,
  incomingText: string,
  preMatchedCust?: (Customer & { package: Package | null }) | null,
  conversationId?: string
) {
  const msgText = incomingText.trim().toLowerCase();

  try {
    let matchedCust = preMatchedCust;
    if (!matchedCust) {
      matchedCust = await prisma.customer.findFirst({
        where: { phone: { contains: senderNum.slice(-8) } },
        include: { package: true }
      });
    }

    if (!matchedCust) {
      const reply = `🤖 *ASISTEN LIGHT.BILL*\n\nHalo Kak, nomor WhatsApp Anda (+${senderNum}) belum terdaftar di sistem Light.Bill.\n\nSilakan hubungi Admin untuk melakukan registrasi layanan internet. Terima kasih!`;
      await sendBotMessageWithPresence(sock, senderJid, reply);
      return;
    }

    const custName = matchedCust.name;
    const pppoeUser = matchedCust.pppoeUser ?? '-';
    let reply = '';

    try {
      await prisma.activityLog.create({
        data: { tenantId: matchedCust.tenantId, action: 'whatsapp_bot_received', detail: `+${senderNum}: "${incomingText}"` }
      });
    } catch { /* ignore */ }

    if (msgText === '1' || msgText.includes('!status') || msgText.includes('status') || msgText.includes('koneksi')) {
      const st = matchedCust.status === 'active' ? '🟢 AKTIF' : matchedCust.status === 'isolir' ? '🔴 ISOLIR' : '⚪ NONAKTIF';
      reply = `📡 *STATUS LAYANAN LIGHT.BILL*\n\nHalo Kak *${custName}*,\n\n• PPPoE Username: *${pppoeUser}*\n• Paket Layanan: *${matchedCust.package?.name ?? '-'}*\n• Kecepatan Paket: *${matchedCust.package?.speed ?? '-'} Mbps*\n• Status Internet: *${st}*\n• Redaman ONU: *${matchedCust.attenuation ?? '-'} dBm*\n\n${matchedCust.status === 'isolir' ? '⚠️ Layanan terisolir karena keterlambatan pembayaran. Silakan ketik *3* atau *!bayar* untuk info pembayaran.' : 'Koneksi Anda terpantau normal. Terima kasih atas kepercayaan Anda!'}`;

    } else if (msgText === '2' || msgText.includes('!tagihan') || msgText.includes('tagihan') || msgText.includes('invoice')) {
      const inv = await prisma.invoice.findFirst({
        where: { customerId: matchedCust.id },
        orderBy: { period: 'desc' }
      });
      if (inv) {
        const lunas = inv.status === 'lunas';
        reply = `📢 *INFO TAGIHAN LIGHT.BILL*\n\nHalo Kak *${custName}*,\n\n• ID Pelanggan: *${matchedCust.id}*\n• Periode Tagihan: *${formatPeriodIndonesian(inv.period)}*\n• Total Tagihan: *Rp ${inv.amount.toLocaleString('id-ID')}*\n• Status Pembayaran: *${lunas ? '✅ LUNAS' : '❌ BELUM BAYAR'}*\n• Tanggal Jatuh Tempo: *${inv.dueDate.toLocaleDateString('id-ID')}*\n\n${lunas ? 'Terima kasih banyak! Pembayaran Anda sudah kami terima dan layanan aktif.' : 'Silakan melakukan pembayaran dengan mengetik *3* atau *!bayar* untuk link pembayaran instan.'}`;
      } else {
        reply = `Halo Kak *${custName}*, saat ini belum ada tagihan terdaftar di sistem untuk akun Anda.`;
      }

    } else if (msgText === '3' || msgText.includes('!bayar') || msgText.includes('bayar') || msgText.includes('pembayaran')) {
      const inv = await prisma.invoice.findFirst({
        where: { customerId: matchedCust.id, status: 'terbit' },
        orderBy: { period: 'desc' }
      });

      if (!inv) {
        reply = `Halo Kak *${custName}*,\n\nSemua tagihan Anda telah *Lunas*! Tidak ada pembayaran tertunda saat ini.\nTerima kasih telah berlangganan.`;
      } else {
        const payUrl = inv.paymentUrl || (inv.paymentToken ? `https://checkout.xendit.co/web/invoices/${inv.paymentToken}` : null);
        
        reply = `💳 *METODE PEMBAYARAN INSTAN LIGHT.BILL*\n\nHalo Kak *${custName}*,\n\nBerikut tagihan aktif Anda:\n• Periode: *${formatPeriodIndonesian(inv.period)}*\n• Total: *Rp ${inv.amount.toLocaleString('id-ID')}*\n\n🔗 *Link Pembayaran Instan:* ${payUrl || 'Hubungi Admin untuk link bayar'}\n\n*PANDUAN PEMBAYARAN:*\n1. Klik link di atas.\n2. Pilih metode pembayaran: *QRIS* (Gopay, OVO, ShopeePay, Dana, dll) atau *Virtual Account* (Mandiri, BCA, BRI, BNI).\n3. Lakukan transfer sesuai instruksi.\n4. Setelah sukses transfer, sistem akan mengaktifkan koneksi Anda secara otomatis dalam 1 menit!\n\n_Catatan: Jika membayar via transfer manual bank non-VA, silakan kirim foto/screenshot bukti transfer ke nomor WhatsApp ini agar diverifikasi otomatis._`;
      }

    } else if (msgText === '4' || msgText.includes('!gangguan') || msgText.includes('gangguan') || msgText.includes('lapor')) {
      const ticket = await prisma.ticket.create({
        data: {
          tenantId: matchedCust.tenantId,
          customerId: matchedCust.id,
          subject: `Laporan Gangguan via WA Bot: "${incomingText.slice(0, 50)}"`,
          status: 'open',
          priority: 'normal',
          createdAt: new Date(),
          updatedAt: new Date(),
        }
      });
      reply = `🛠️ *LAPORAN GANGGUAN DITERIMA*\n\nHalo Kak *${custName}*,\n\nLaporan Anda telah berhasil kami daftarkan:\n• *Nomor Tiket:* #${ticket.id}\n• *Status:* 🟡 OPEN (Menunggu Antrean)\n\nTeknisi kami akan segera memeriksa jaringan di area Anda dan menghubungi Anda kembali.`;
      try {
        await prisma.activityLog.create({ data: { tenantId: matchedCust.tenantId, action: 'ticket_create', detail: `Tiket #${ticket.id} via WA Bot` } });
      } catch { /* ignore */ }

    } else if (msgText === '5' || msgText.includes('!chat') || msgText === 'chat') {
      if (conversationId) {
        await prisma.chatConversation.update({
          where: { id: conversationId },
          data: { subject: 'livechat' }
        });
      }
      reply = `💬 *ESKALASI KE LIVE CHAT CS/TEKNISI*\n\nHalo Kak *${custName}*,\n\nAnda telah terhubung ke *Live Chat Portal Pelanggan*.\n\nSilakan ketik pesan Anda langsung di bawah. Tim customer service, kasir, atau teknisi kami akan segera membaca dan membalas di sini.\n\n_Ketik *!menu* kapan saja untuk mengakhiri live chat dan kembali ke menu bot otomatis._`;

    } else if (msgText === '6' || msgText.includes('!restart') || msgText === 'restart') {
      reply = `🔄 *RESTART KONEKSI PPPOE*\n\nHalo Kak *${custName}*,\n\nSedang memproses restart koneksi PPPoE Anda...`;
      await sendBotMessageWithPresence(sock, senderJid, reply);
      
      let restartSuccess = false;
      if (matchedCust.pppoeUser) {
        try {
          const custWithRouter = await prisma.customer.findUnique({
            where: { id: matchedCust.id },
            include: { router: true }
          });
          
          if (custWithRouter && custWithRouter.router && custWithRouter.pppoeUser) {
            const client = getRouterClient(custWithRouter.router);
            await client.removePPPoEActiveConnection(custWithRouter.pppoeUser);
            restartSuccess = true;
          }
        } catch (err) {
          console.error('[BOT RESTART ERROR]', err);
        }
      }

      if (restartSuccess) {
        reply = `✅ *RESTART KONEKSI SUKSES*\n\nHalo Kak *${custName}*,\n\nSesi koneksi PPPoE *${pppoeUser}* berhasil di-restart di router MikroTik.\n\nONU/Modem Anda akan otomatis dial-in ulang dalam 10-30 detik. Silakan coba berselancar kembali.`;
      } else {
        reply = `❌ *RESTART KONEKSI GAGAL*\n\nHalo Kak *${custName}*,\n\nMohon maaf, kami gagal melakukan restart otomatis koneksi PPPoE Anda dari sistem.\n\nSilakan cabut kabel adaptor modem/ONU Anda selama 10 detik lalu pasang kembali untuk restart manual, atau ketik *5* untuk chat dengan CS/Teknisi kami.`;
      }

    } else if (msgText === '7' || msgText.includes('!voucher') || msgText === 'voucher') {
      try {
        const pkgs = await prisma.package.findMany({
          where: { type: 'hotspot', isActive: true },
          orderBy: { price: 'asc' }
        });
        
        if (pkgs.length === 0) {
          reply = `🎟️ *VOUCHER HOTSPOT*\n\nMohon maaf, saat ini belum ada paket voucher hotspot aktif yang terdaftar di sistem.`;
        } else {
          let listStr = '';
          pkgs.forEach((p, idx: number) => {
            listStr += `*[${idx + 1}]* ${p.name} — *Rp ${p.price.toLocaleString('id-ID')}* (${p.validDays} Hari)\n`;
          });
          
          reply = `🎟️ *BELI VOUCHER HOTSPOT LIGHT.BILL*\n\nSilakan pilih paket voucher hotspot di bawah ini:\n\n${listStr}\nKetik *!beli [nomor]* untuk membeli voucher via QRIS/VA otomatis secara instan.\n\n*Contoh:* \`!beli 2\``;
        }
      } catch (err) {
        reply = `Gagal memuat paket hotspot: ${errorMessage(err)}`;
      }

    } else if (msgText.startsWith('!beli ') || msgText.startsWith('beli ')) {
      const parts = msgText.split(' ');
      const idx = parseInt(parts[1]) - 1;
      
      try {
        const pkgs = await prisma.package.findMany({
          where: { type: 'hotspot', isActive: true },
          orderBy: { price: 'asc' }
        });
        
        if (isNaN(idx) || idx < 0 || idx >= pkgs.length) {
          reply = `❌ Nomor paket tidak valid. Ketik *!voucher* untuk melihat daftar paket hotspot yang tersedia.`;
        } else {
          const chosenPkg = pkgs[idx];
          const tenant = await prisma.tenant.findFirst();
          const router = await prisma.router.findFirst({ where: { tenantId: tenant?.id } });
          
          if (!tenant || !router) {
            reply = `❌ Konfigurasi ISP belum lengkap. Hubungi admin.`;
          } else {
            const cleanPhone = senderNum.replace(/\D/g, '');
            
            let customer = await prisma.customer.findFirst({
              where: { tenantId: tenant.id, pppoeUser: `hotspot-${cleanPhone}` }
            });
            if (!customer) {
              customer = await prisma.customer.create({
                data: {
                  tenantId: tenant.id,
                  routerId: router.id,
                  packageId: chosenPkg.id,
                  name: `Pelanggan Hotspot (${cleanPhone})`,
                  pppoeUser: `hotspot-${cleanPhone}`,
                  pppoePass: generatePppoePassword(),
                  status: 'active',
                  phone: cleanPhone
                }
              });
            }

            const currentMonth = new Date().toISOString().slice(0, 7);
            const uniqueOrderId = `HOT-${randomUUID()}`;

            const invoice = await prisma.invoice.create({
              data: {
                tenantId: tenant.id,
                customerId: customer.id,
                period: currentMonth,
                amount: chosenPkg.price,
                status: 'terbit',
                dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
                notes: `HOTSPOT_VOUCHER:${chosenPkg.id}:${cleanPhone}:${router.id}`
              }
            });

            let payUrl = '';
            
            if (tenant.paymentGateway === 'midtrans' && tenant.midtransServerKey) {
              const authHeader = Buffer.from(tenant.midtransServerKey + ':').toString('base64');
              const midtransUrl = tenant.midtransIsProduction
                ? 'https://app.midtrans.com/snap/v1/transactions'
                : 'https://app.sandbox.midtrans.com/snap/v1/transactions';

              const response = await fetch(midtransUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Accept': 'application/json',
                  'Authorization': `Basic ${authHeader}`
                },
                body: JSON.stringify({
                  transaction_details: { order_id: uniqueOrderId, gross_amount: invoice.amount },
                  customer_details: { first_name: customer.name, phone: cleanPhone },
                  item_details: [{ id: invoice.id, price: invoice.amount, quantity: 1, name: `Voucher Hotspot ${chosenPkg.name}` }]
                })
              });

              const data = await response.json();
              if (response.ok && data.redirect_url) {
                payUrl = data.redirect_url;
                await prisma.invoice.update({
                  where: { id: invoice.id },
                  data: { paymentUrl: payUrl, paymentToken: data.token, externalId: uniqueOrderId }
                });
              }
            } else if (tenant.paymentGateway === 'xendit' && tenant.xenditApiKey) {
              const authHeader = Buffer.from(tenant.xenditApiKey + ':').toString('base64');
              const response = await fetch('https://api.xendit.co/v2/invoices', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Basic ${authHeader}`
                },
                body: JSON.stringify({
                  external_id: uniqueOrderId,
                  amount: invoice.amount,
                  description: `Voucher Hotspot: ${chosenPkg.name}`,
                  customer: { given_names: customer.name, mobile_number: cleanPhone }
                })
              });

              const data = await response.json();
              if (response.ok && data.invoice_url) {
                payUrl = data.invoice_url;
                await prisma.invoice.update({
                  where: { id: invoice.id },
                  data: { paymentUrl: payUrl, paymentToken: data.id, externalId: uniqueOrderId }
                });
              }
            }

            if (payUrl) {
              reply = `🛒 *PEMBELIAN VOUCHER HOTSPOT*\n\n• *Paket:* ${chosenPkg.name}\n• *Harga:* Rp ${chosenPkg.price.toLocaleString('id-ID')}\n• *Durasi:* ${chosenPkg.validDays} Hari\n\nSilakan klik link pembayaran aman di bawah ini untuk membayar via QRIS/VA:\n\n🔗 *Link Bayar:* ${payUrl}\n\n_Setelah pembayaran Anda diverifikasi sukses oleh sistem, kode voucher hotspot Anda akan langsung dikirim otomatis ke nomor WhatsApp ini!_`;
            } else {
              reply = `❌ Gagal menghubungi gerbang pembayaran online. Pastikan konfigurasi gerbang pembayaran tenant aktif dan valid.`;
            }
          }
        }
      } catch (err) {
        reply = `❌ Terjadi kesalahan: ${errorMessage(err)}`;
      }

    } else {
      reply = `🤖 *ASISTEN LIGHT.BILL*\n\nHalo Kak *${custName}*,\n\nSilakan pilih menu dengan mengetik angka atau perintah di bawah:\n\n*[1]* Cek Status Koneksi Internet & PPPoE\n*[2]* Cek Info Tagihan Terakhir\n*[3]* Pembayaran Instan (QRIS/VA) & Panduan Bayar\n*[4]* Lapor Gangguan Layanan (Buka Tiket)\n*[5]* Mulai Live Chat dengan CS/Teknisi\n*[6]* Restart Koneksi PPPoE Saya (*!restart*)\n*[7]* Beli Voucher Hotspot (*!voucher*)\n\nKetik angka *[1-7]* atau perintah langsung (misal: *!restart*, *!bayar*, *!chat*).\n\n_Bot aktif 24 jam._`;
    }

    if (reply) {
      await sendBotMessageWithPresence(sock, senderJid, reply);
      addEngineLog(`[BOT] Balasan terkirim ke +${senderNum}`);

      try {
        await prisma.activityLog.create({
          data: { tenantId: matchedCust.tenantId, action: 'whatsapp_bot_replied', detail: `Bot → +${senderNum}: "${reply.slice(0, 50)}"` }
        });
      } catch { /* ignore */ }
    }

  } catch (err) {
    addEngineLog(`[BOT ERROR] Gagal membalas +${senderNum}: ${errorMessage(err)}`);
  }
}

async function sendBotMessageWithPresence(sock: WASocket, senderJid: string, reply: string) {
  const delayTime = Math.min(Math.max(reply.length * 20, 1000), 4000);
  await sock.sendPresenceUpdate('composing', senderJid);
  await delay(delayTime);
  await sock.sendPresenceUpdate('paused', senderJid);
  await sock.sendMessage(senderJid, { text: reply });
}

async function handleImageMessage(
  sock: WASocket,
  senderJid: string,
  senderNum: string,
  imageMessage: proto.Message.IImageMessage,
  conversationId?: string,
  bypassOcrAndVerification = false
) {
  try {
    // 1. Download media content
    const stream = await downloadContentFromMessage(imageMessage, 'image');
    const chunks: Buffer[] = [];
    let received = 0;
    for await (const chunk of stream) {
      received += chunk.length;
      if (received > MAX_RECEIPT_BYTES) break; // rejected below
      chunks.push(chunk as Buffer);
    }

    // 2. Validate, sanitize and store outside public/ (lib/receipt-storage.ts)
    let relativeUrl: string;
    let buffer: Buffer;
    try {
      if (received > MAX_RECEIPT_BYTES) throw new ReceiptError('Ukuran gambar harus di bawah 5 MB.');
      const saved = await saveReceiptImage(Buffer.concat(chunks));
      relativeUrl = saved.url;
      buffer = saved.jpeg;
    } catch (err) {
      addEngineLog(`[BOT] Gambar bukti bayar ditolak: ${errorMessage(err) || err}`);
      await sock.sendMessage(senderJid, { text: '⚠️ Gambar tidak dapat diproses. Kirim foto bukti transfer berformat JPG/PNG di bawah 5 MB.' });
      return;
    }
    addEngineLog(`[BOT] Gambar bukti bayar disimpan: ${relativeUrl}`);

    // 3. Query Customer first to retrieve Tenant specific OCR API Key
    const matchedCust = await prisma.customer.findFirst({
      where: { phone: { contains: senderNum.slice(-8) } },
      include: { tenant: true }
    });

    if (conversationId && matchedCust) {
      // Save image message to DB with actual relativeUrl
      await prisma.chatMessage.create({
        data: {
          conversationId: conversationId,
          senderType: 'customer',
          senderId: matchedCust.id,
          senderName: matchedCust.name,
          content: relativeUrl,
          contentType: 'image',
        }
      });
    }

    if (bypassOcrAndVerification) {
      return;
    }

    if (!matchedCust) {
      addEngineLog(`[BOT WARNING] Pengirim +${senderNum} mengirim gambar tetapi tidak terdaftar.`);
      const reply = `🤖 *ASISTEN LIGHT.BILL*\n\nHalo Kak, nomor WhatsApp Anda (+${senderNum}) belum terdaftar di sistem Light.Bill.\n\nSilakan hubungi Admin untuk mendaftarkan nomor WhatsApp Anda agar bukti transfer dapat diverifikasi secara otomatis. Terima kasih!`;
      
      await sock.sendPresenceUpdate('composing', senderJid);
      await delay(1500);
      await sock.sendPresenceUpdate('paused', senderJid);
      await sock.sendMessage(senderJid, { text: reply });
      return;
    }

    const tenantId = matchedCust.tenantId;
    const ocrApiKey = matchedCust.tenant.ocrSpaceApiKey;

    // 4. Perform OCR with tenant key
    addEngineLog(`[BOT] Menjalankan OCR pada bukti bayar...`);
    const { text: ocrText, amount: ocrAmount } = await performOcr(buffer, ocrApiKey);
    addEngineLog(`[BOT] OCR Selesai. Est. nominal: Rp ${ocrAmount?.toLocaleString('id-ID') || 'Tidak terdeteksi'}`);

    // 5. Query latest unpaid ('terbit') invoice
    const unpaidInvoice = await prisma.invoice.findFirst({
      where: {
        customerId: matchedCust.id,
        status: 'terbit'
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    // 6. Create ManualPaymentVerification in pending status
    const verification = await prisma.manualPaymentVerification.create({
      data: {
        tenantId: tenantId,
        customerId: matchedCust.id,
        invoiceId: unpaidInvoice?.id || null,
        imageUrl: relativeUrl,
        senderPhone: senderNum,
        extractedText: ocrText,
        amount: ocrAmount,
        status: 'pending'
      }
    });

    // Log Activity
    try {
      await prisma.activityLog.create({
        data: {
          tenantId: tenantId,
          action: 'manual_payment_pending',
          detail: `Bukti bayar manual dari +${senderNum} (${matchedCust.name}) masuk antrean pending. ID: ${verification.id}`
        }
      });
    } catch { /* ignore */ }

    // 7. Send WhatsApp reply
    const reply = `📑 *BUKTI PEMBAYARAN DITERIMA*\n\nHalo Kak *${matchedCust.name}*,\n\nTerima kasih! Bukti transfer Anda telah kami terima dan masuk ke dalam *antrean verifikasi manual*.\n\n• *Status:* 🟡 PENDING (Sedang Ditinjau)\n• *Est. Nominal:* Rp ${ocrAmount ? ocrAmount.toLocaleString('id-ID') : '-'}\n\n_Pemberitahuan peninjauan telah diteruskan ke Admin dan Kasir. Setelah diverifikasi sah, status tagihan Anda akan terupdate otomatis dan layanan diaktifkan. Mohon ditunggu._`;

    await sock.sendPresenceUpdate('composing', senderJid);
    await delay(2000);
    await sock.sendPresenceUpdate('paused', senderJid);
    await sock.sendMessage(senderJid, { text: reply });
    addEngineLog(`[BOT] Balasan bukti bayar terkirim ke +${senderNum}`);

  } catch (err) {
    addEngineLog(`[BOT ERROR] Gagal menangani pesan gambar dari +${senderNum}: ${errorMessage(err)}`);
  }
}
