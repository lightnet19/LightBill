import { formatMoney } from '@/lib/money';
import { localeOf } from '@/lib/tenant-zone';
import type { Customer, Package } from '@prisma/client';
import { restartSession } from '@/lib/router-account';
import { outageReply, reportOutage, statusNote } from '@/lib/outage-ticket';
import { ispName } from '@/lib/isp-name';
import { speedLabel } from '@/lib/rate-limit-format';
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
import { getServerBaseUrl } from '@/lib/server-url';
import { createHotspotOrder } from '@/lib/payment/hotspot-order';
import { saveReceiptImage, ReceiptError, MAX_RECEIPT_BYTES } from './receipt-storage';
import { errorMessage } from '@/lib/errors';
import { appTimezone, zonedParts } from '@/lib/time';
import { findCustomerByPhone } from '@/lib/customer-by-phone';
import { billReply, oldestUnpaidInvoice, payReply } from '@/lib/bot-billing';
import { BOT_RESUMED, findOrOpenConversation, heldByStaff, resolvedConversation, whoAnswers } from '@/lib/chat-conversation';
import { buyerPhone, waNumber } from '@/lib/phone-format';
import { DEFAULT_COUNTRY, DEFAULT_CURRENCY } from '@/lib/countries';
import { agentReply } from '@/lib/ai/whatsapp-agent';
import { readIncoming, type IncomingImage } from '@/lib/whatsapp-incoming';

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
  /** Read just before sending: the text as of now, or null to leave this contact out. */
  refresh?: () => Promise<string | null>;
}

export interface BlastJob {
  id: string;
  tenantId: string;
  staffId?: string;
  cohort: string;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
  /** No longer a target by the time their turn came (e.g. already paid). */
  skippedCount: number;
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
  /** Each ISP has its own engine: number, login, gateway, queue, bot and log. */
  tenantId: string;
  /** The ISP's timezone, read with the settings. */
  timezone: string;
  country: string;
  currency: string;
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
  /** Incremented by every start, disconnect and log-out; a start or timer from before that gives up. */
  startRun: number;
}

const globalObject = global as typeof globalThis & { whatsappEngines?: Map<string, GlobalWhatsAppState> };

/** Calendar day in the ISP's time zone. */
function todayKey(tz: string): string {
  const p = zonedParts(new Date(), tz);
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

const engines = (globalObject.whatsappEngines ??= new Map<string, GlobalWhatsAppState>());

function newEngine(tenantId: string): GlobalWhatsAppState {
  return {
    tenantId,
    timezone: appTimezone(),
    country: DEFAULT_COUNTRY,
    currency: DEFAULT_CURRENCY,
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
    dailyCountResetDate: todayKey(appTimezone()),
    defaultBlastConfig: { ...DEFAULT_BLAST_CONFIG },
    settingsLoaded: false,
    startRun: 0,
  };
}

/** The WhatsApp engine of one ISP, created on first use. */
export function getWaEngine(tenantId: string): GlobalWhatsAppState {
  if (!tenantId) throw new Error('WhatsApp engine butuh tenantId.');
  let engine = engines.get(tenantId);
  if (!engine) engines.set(tenantId, (engine = newEngine(tenantId)));
  return engine;
}

// ─────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────
export function addEngineLog(tenantId: string, message: string) {
  const waEngine = getWaEngine(tenantId);
  const time = new Date().toLocaleTimeString('id-ID', { timeZone: waEngine.timezone });
  const line = `[${time}] ${message}`;
  waEngine.logs.push(line);
  if (waEngine.logs.length > 80) waEngine.logs.shift();
}

function addBlastLog(waEngine: GlobalWhatsAppState, message: string) {
  if (!waEngine.blastJob) return;
  const time = new Date().toLocaleTimeString('id-ID', { timeZone: waEngine.timezone });
  waEngine.blastJob.logs.push(`[${time}] ${message}`);
  if (waEngine.blastJob.logs.length > 200) waEngine.blastJob.logs.shift();
  addEngineLog(waEngine.tenantId, message); // mirror to engine log
}

function extractNumber(jid: string): string {
  return jid.split('@')[0].split(':')[0];
}

/**
 * The phone-number address of a direct message. WhatsApp increasingly delivers
 * them under an anonymous "...@lid" address; the number then comes along in
 * remoteJidAlt or is known from an earlier message. Null for groups, status
 * and channels. Replies still go to the original address.
 */
async function senderPhoneJid(tenantId: string, sock: WASocket, key: proto.IMessageKey & { remoteJidAlt?: string }): Promise<string | null> {
  const jid = key.remoteJid;
  if (jid?.endsWith('@s.whatsapp.net')) return jid;
  if (!jid?.endsWith('@lid')) return null;
  if (key.remoteJidAlt?.endsWith('@s.whatsapp.net')) return key.remoteJidAlt;
  const known = await sock.signalRepository?.lidMapping?.getPNForLID(jid).catch(() => null);
  if (!known) addEngineLog(tenantId, '[WARNING] Pesan masuk dilewati: WhatsApp tidak menyertakan nomor pengirimnya.');
  return known ?? null;
}

/** Random integer between min and max (inclusive) */
function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** Random delay between minDelayMs and maxDelayMs */
async function humanDelay(waEngine: GlobalWhatsAppState, min: number, max: number) {
  const ms = randInt(min, max);
  addBlastLog(waEngine, `[ANTI-BAN] Jeda acak ${(ms / 1000).toFixed(1)}s sebelum pesan berikutnya...`);
  await delay(ms);
}

/** Reset daily counter if date has changed */
function checkDailyReset(waEngine: GlobalWhatsAppState) {
  // The daily limit resets at local midnight, not at 07:00 WIB (UTC midnight).
  const today = todayKey(waEngine.timezone);
  if (waEngine.dailyCountResetDate !== today) {
    waEngine.dailySentCount = 0;
    waEngine.dailyCountResetDate = today;
    addEngineLog(waEngine.tenantId, '[ANTI-BAN] Penghitung harian direset (hari baru).');
  }
}

/** Messages the anti-ban daily limit still allows today. */
export function remainingDailyQuota(tenantId: string): number {
  const waEngine = getWaEngine(tenantId);
  checkDailyReset(waEngine);
  return Math.max(0, waEngine.defaultBlastConfig.dailyLimit - waEngine.dailySentCount);
}

/** Format phone to WA JID */
function toJid(phone: string, country: string): string {
  // Older records may hold two numbers ("0812... / 0813..."): the first one is used.
  const number = phone.split(/[,;/|]/).find((p) => /\d/.test(p)) ?? phone;
  return `${waNumber(number, country)}@s.whatsapp.net`;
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
  /** Minutes without a staff reply before the bot answers again; 0 = only once the chat is closed. */
  staffHoldMinutes?: number;
}

function applySettings(waEngine: GlobalWhatsAppState, t: {
  timezone: string | null; country: string; currency: string; language: string; waGatewayMode: string; waApiUrl: string | null; waApiKey: string | null; waPhoneNumber: string | null;
  waBotEnabled: boolean; waBlastConfig: string | null;
}) {
  Object.assign(waEngine, localeOf(t));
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
  timezone: true, country: true, currency: true, language: true, waGatewayMode: true, waApiUrl: true, waApiKey: true, waPhoneNumber: true, waBotEnabled: true, waBlastConfig: true,
} as const;

/** Loads the gateway settings an ISP saved into its engine. */
export async function loadWhatsAppSettings(tenantId: string): Promise<void> {
  const waEngine = getWaEngine(tenantId);
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: SETTINGS_SELECT });
  if (tenant) applySettings(waEngine, tenant);
  waEngine.settingsLoaded = true;
}

/** Loads the saved settings once per process (lazy, for routes and senders). */
export async function ensureWhatsAppSettings(tenantId: string): Promise<void> {
  if (!getWaEngine(tenantId).settingsLoaded) await loadWhatsAppSettings(tenantId);
}

/** Saves gateway and/or anti-ban settings for an ISP and applies them. */
export async function saveWhatsAppSettings(
  tenantId: string,
  settings: WhatsAppSettings | undefined,
  blastConfig: Partial<BlastConfig> | undefined,
): Promise<void> {
  const waEngine = getWaEngine(tenantId);
  const data: Record<string, unknown> = {};
  if (settings) {
    if (settings.gatewayMode !== undefined) data.waGatewayMode = settings.gatewayMode === 'cloud' ? 'cloud' : 'local';
    if (settings.apiUrl !== undefined) data.waApiUrl = settings.apiUrl || null;
    if (settings.apiKey !== undefined) data.waApiKey = settings.apiKey || null;
    if (settings.phoneNumber !== undefined) data.waPhoneNumber = settings.phoneNumber || null;
    if (settings.botEnabled !== undefined) data.waBotEnabled = !!settings.botEnabled;
    if (settings.staffHoldMinutes !== undefined) data.staffHoldMinutes = settings.staffHoldMinutes;
  }
  if (blastConfig) data.waBlastConfig = JSON.stringify({ ...waEngine.defaultBlastConfig, ...blastConfig });
  const tenant = await prisma.tenant.update({ where: { id: tenantId }, data, select: SETTINGS_SELECT });
  applySettings(waEngine, tenant);
  waEngine.settingsLoaded = true;
}

/**
 * Folder holding the Baileys logins, one subfolder per ISP. WHATSAPP_SESSION_DIR
 * keeps it outside the app folder, so a new release folder or a different
 * working directory does not lose them and force another QR scan.
 */
export function whatsappSessionRoot(): string {
  const configured = process.env.WHATSAPP_SESSION_DIR?.trim();
  return configured ? path.resolve(process.cwd(), configured) : path.join(process.cwd(), 'whatsapp_session');
}

/** One ISP's saved login (multi-device auth state). */
export function whatsappSessionDir(tenantId: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(tenantId)) throw new Error('tenantId tidak valid untuk folder sesi.');
  return path.join(whatsappSessionRoot(), tenantId);
}

/**
 * Who the single shared login of older versions belongs to:
 * WHATSAPP_GATEWAY_TENANT (a tenant slug), otherwise the ISP that configured
 * WhatsApp, or the first ISP.
 */
async function legacySessionOwnerId(): Promise<string | null> {
  const slug = process.env.WHATSAPP_GATEWAY_TENANT?.trim();
  if (slug) {
    // A typo must not hand the login to someone else.
    const named = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
    return named?.id ?? null;
  }
  const configured = await prisma.tenant.findFirst({
    where: { OR: [{ waApiKey: { not: null } }, { waGatewayMode: 'cloud' }, { waPhoneNumber: { not: null } }, { waBlastConfig: { not: null } }] },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  const owner = configured ?? await prisma.tenant.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } });
  return owner?.id ?? null;
}

/** Moves a login saved directly in the root folder into its ISP's subfolder, so no new QR scan is needed. */
export async function adoptLegacySession(): Promise<void> {
  const root = whatsappSessionRoot();
  if (!hasSavedWhatsAppSession(root)) return;
  const owner = await legacySessionOwnerId();
  if (!owner) return;
  const dir = whatsappSessionDir(owner);
  if (hasSavedWhatsAppSession(dir)) return;
  fs.mkdirSync(dir, { recursive: true });
  const files = fs.readdirSync(root, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name);
  // creds.json last: it marks the move as complete if the process stops halfway.
  files.sort((a, b) => Number(a === 'creds.json') - Number(b === 'creds.json'));
  for (const name of files) fs.renameSync(path.join(root, name), path.join(dir, name));
  addEngineLog(owner, '[SYSTEM] Login WhatsApp lama dipindahkan ke folder ISP ini.');
}

/** True when a Baileys login was saved earlier (QR already scanned). */
export function hasSavedWhatsAppSession(dir: string): boolean {
  return fs.existsSync(path.join(dir, 'creds.json'));
}

/**
 * Called once at server start: reconnect every ISP's local engine whose login
 * was saved, so notifications keep working after a restart without an admin
 * pressing "Start". Set WHATSAPP_AUTOSTART=false to disable.
 */
export async function autoStartWhatsAppEngines(
  opts: { start?: (tenantId: string) => Promise<void> } = {},
): Promise<string[]> {
  await adoptLegacySession();
  if (process.env.WHATSAPP_AUTOSTART === 'false') return [];
  const started: string[] = [];
  for (const { id } of await prisma.tenant.findMany({ select: { id: true }, orderBy: { createdAt: 'asc' } })) {
    if (!hasSavedWhatsAppSession(whatsappSessionDir(id))) continue;
    await loadWhatsAppSettings(id);
    // The ISP chose the cloud gateway: keep its local session asleep.
    if (getWaEngine(id).gatewayMode === 'cloud') continue;
    addEngineLog(id, '[SYSTEM] Sesi WhatsApp tersimpan ditemukan. Menyambungkan ulang otomatis...');
    await (opts.start ?? startWhatsAppEngine)(id);
    started.push(id);
  }
  return started;
}

export async function startWhatsAppEngine(tenantId: string) {
  const waEngine = getWaEngine(tenantId);
  if (waEngine.sock || ['connected', 'initializing'].includes(waEngine.status)) {
    addEngineLog(tenantId, '[SYSTEM] Engine sudah berjalan.');
    return;
  }

  const run = ++waEngine.startRun;
  waEngine.status = 'initializing';
  addEngineLog(tenantId, '[ENGINE] Memulai embedded Baileys WhatsApp client (Multi-Device)...');

  try {
    await adoptLegacySession();
    const sessionDir = whatsappSessionDir(tenantId);
    if (!fs.existsSync(sessionDir)) fs.mkdirSync(sessionDir, { recursive: true });

    // Baileys helper, not a React hook (the name only starts with "use").
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
    addEngineLog(tenantId, '[ENGINE] Credentials storage dimuat.');

    // Fetch latest WA Web version — Baileys' bundled default goes stale and
    // WhatsApp rejects it with CB:failure 405 (see GitHub issue #1).
    let waVersion: [number, number, number];
    try {
      const latest = await fetchLatestBaileysVersion();
      waVersion = latest.version;
      addEngineLog(tenantId, `[ENGINE] Menggunakan versi WA Web ${waVersion.join('.')} (terbaru).`);
    } catch {
      waVersion = [2, 3000, 1043857760];
      addEngineLog(tenantId, '[ENGINE] Gagal fetch versi terbaru, pakai fallback [2,3000,1043857760].');
    }

    // Staff disconnected or logged out while this was being prepared.
    if (waEngine.startRun !== run) return;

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
      // A connection that was already replaced or closed on purpose reports its
      // end late; it must not touch the one in use now.
      if (waEngine.sock !== sock) return;

      if (qr) {
        waEngine.status = 'pairing';
        try {
          waEngine.qrCode = await QRCode.toDataURL(qr);
          addEngineLog(tenantId, '[ENGINE] QR Code siap dipindai. Buka WhatsApp > Tautkan Perangkat.');
        } catch { addEngineLog(tenantId, '[ERROR] Gagal membuat QR Code image.'); }
      }

      if (connection === 'open') {
        waEngine.status = 'connected';
        waEngine.qrCode = null;
        waEngine.uptime = new Date();
        const num = extractNumber(sock.user?.id || '');
        addEngineLog(tenantId, `[ENGINE] ✅ Terhubung sebagai +${num}`);
        try {
          await prisma.activityLog.create({
            data: { tenantId, action: 'whatsapp_local_connect', detail: `Engine terhubung sebagai +${num}` }
          });
        } catch { /* ignore */ }
      }

      if (connection === 'close') {
        waEngine.sock = null;
        waEngine.qrCode = null;
        waEngine.uptime = null;
        const code = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        const loggedOut = code === DisconnectReason.loggedOut;
        // Taken over by another connection with the same login, or refused by
        // WhatsApp. Trying again would throw the other one off, which then does
        // the same to us, without end.
        const replaced = code === DisconnectReason.connectionReplaced;
        const refused = code === DisconnectReason.forbidden;
        const shouldReconnect = !loggedOut && !replaced && !refused;
        addEngineLog(tenantId, `[ENGINE] Koneksi terputus (kode: ${code}). Reconnect: ${shouldReconnect}`);
        waEngine.status = 'disconnected';

        if (shouldReconnect) {
          setTimeout(() => { if (waEngine.startRun === run) startWhatsAppEngine(tenantId); }, 3000);
        } else if (loggedOut) {
          // WhatsApp itself ended this login (device removed on the phone, or revoked by WhatsApp).
          try { fs.rmSync(whatsappSessionDir(tenantId), { recursive: true, force: true }); } catch { /* ignore */ }
          addEngineLog(tenantId, '[ENGINE] WhatsApp mengakhiri tautan perangkat ini (dikeluarkan dari ponsel atau dicabut WhatsApp). Sesi dihapus; pairing ulang diperlukan.');
        } else {
          const why = replaced
            ? 'Login WhatsApp ini sedang dipakai proses atau server Light.Bill lain, jadi koneksi di sini dihentikan. Matikan yang lain, lalu tekan Start.'
            : 'WhatsApp menolak nomor ini (kemungkinan diblokir). Periksa WhatsApp di ponsel, lalu tekan Start.';
          addEngineLog(tenantId, `[ENGINE] ${why}`);
          await prisma.activityLog.create({ data: { tenantId, action: 'whatsapp_local_stopped', detail: why } }).catch(() => {});
        }
      }
    });

    // Listen for incoming messages
    sock.ev.on('messages.upsert', async (m) => {
      if (m.type !== 'notify') return;
      for (const msg of m.messages) {
        // One message that fails must not take the rest of the batch with it.
        try {
        if (msg.key.fromMe || !msg.message) continue;
        const jid = msg.key.remoteJid;
        const phoneJid = await senderPhoneJid(tenantId, sock, msg.key);
        if (!jid || !phoneJid) continue;

        const senderNum = extractNumber(phoneJid);
        const { text, image, other } = readIncoming(msg.message);
        if (!text.trim() && !image && !other) continue;

        // Find if this number belongs to a customer
        // Only this ISP's customers: the number they wrote to is this ISP's.
        const matchedCust = await findCustomerByPhone(senderNum, tenantId);

        if (matchedCust) {
          // Get or create conversation in DB on whatsapp channel
          const conversation = await findOrOpenConversation(matchedCust.tenantId, matchedCust.id, 'whatsapp');

          const save = (content: string) => prisma.chatMessage.create({
            data: { conversationId: conversation.id, senderType: 'customer', senderId: matchedCust.id, senderName: matchedCust.name, content, contentType: 'text' },
          });
          if (other) await save(other.note);
          if (text.trim()) await save(text);
          await prisma.chatConversation.update({
            where: { id: conversation.id },
            // Staff answers follow the channel last used: a chat begun in the portal moves here.
            data: { lastMessageAt: new Date(), unreadByStaff: { increment: 1 }, channel: 'whatsapp' },
          });

          const wantsMenu = conversation.subject === 'livechat' && text.trim().toLowerCase() === '!menu';
          const answers = !waEngine.botEnabled ? 'staff' : wantsMenu ? 'bot' : await whoAnswers(conversation);
          if (answers === 'resumed') {
            await sendBotMessageWithPresence(sock, jid, BOT_RESUMED, conversation.id);
            addEngineLog(tenantId, `[BOT] Staf tidak membalas +${senderNum}; percakapan kembali ke bot.`);
          }

          if (image) {
            const botAnswers = answers !== 'staff';
            addEngineLog(tenantId, botAnswers
              ? `[BOT] Gambar masuk dari +${senderNum}, mendeteksi bukti transfer...`
              : `[LIVECHAT] Gambar masuk dari +${senderNum} (bot nonaktif/ditangani staf).`);
            handleImageMessage(tenantId, sock, jid, senderNum, image, text, conversation.id, !waEngine.botEnabled, !botAnswers).catch(err => {
              addEngineLog(tenantId, `[BOT ERROR] Gagal memproses gambar dari +${senderNum}: ${errorMessage(err)}`);
            });
            continue;
          }

          if (other && !text.trim()) {
            if (answers !== 'staff') await sendBotMessageWithPresence(sock, jid, other.answer, conversation.id);
            continue;
          }

          if (text.trim()) {
            if (wantsMenu) {
              // Return to bot menu
              await prisma.chatConversation.update({
                where: { id: conversation.id },
                data: { subject: null, ...resolvedConversation }
              });
              await handleBotReply(tenantId, sock, jid, senderNum, text, matchedCust, conversation.id);
            } else if (answers !== 'staff') {
              addEngineLog(tenantId, `[BOT] Pesan masuk dari +${senderNum}: "${text.slice(0, 50)}"`);
              await answerWithBot(sock, jid, senderNum, text, matchedCust, conversation.id);
            } else if (waEngine.botEnabled) {
              addEngineLog(tenantId, `[LIVECHAT] Pesan dari +${senderNum} ditangani staf (bot diam).`);
            }
          }
        } else {
          // Unregistered number
          if (image && waEngine.botEnabled) {
            handleImageMessage(tenantId, sock, jid, senderNum, image).catch(() => {});
          } else if (text.trim() && waEngine.botEnabled) {
            await handleBotReply(tenantId, sock, jid, senderNum, text);
          }
        }
        } catch (err) {
          addEngineLog(tenantId, `[BOT ERROR] Pesan masuk gagal diproses: ${errorMessage(err)}`);
        }
      }
    });

  } catch (err) {
    if (waEngine.startRun !== run) return;
    waEngine.status = 'disconnected';
    addEngineLog(tenantId, `[FATAL] Engine gagal start: ${errorMessage(err)}`);
  }
}

export async function stopWhatsAppEngine(tenantId: string) {
  const waEngine = getWaEngine(tenantId);
  addEngineLog(tenantId, '[ENGINE] Menghentikan engine...');
  waEngine.startRun++; // no pending reconnect may bring it back

  // Stop blast if running
  if (waEngine.blastJob && waEngine.blastJob.status === 'running') {
    waEngine.blastJob.status = 'paused';
    addBlastLog(waEngine, '[BLAST] Blast dihentikan karena engine dimatikan.');
  }

  if (waEngine.sock) {
    const sock = waEngine.sock;
    // Without a connection it cannot log out; close it all the same.
    try { await sock.logout(); } catch { try { sock.end(undefined); } catch { /* already closed */ } }
    waEngine.sock = null;
  }
  waEngine.status = 'disconnected';
  waEngine.qrCode = null;
  waEngine.uptime = null;

  try { fs.rmSync(whatsappSessionDir(tenantId), { recursive: true, force: true }); } catch { /* ignore */ }
  addEngineLog(tenantId, '[ENGINE] Session cleared. Engine berhenti.');
}

/**
 * Closes the connection but keeps the saved login, so the next start
 * reconnects without a QR scan. Unlike stopWhatsAppEngine it does not log the
 * device out of WhatsApp and does not delete the session folder.
 */
export async function disconnectWhatsAppEngine(tenantId: string) {
  const waEngine = getWaEngine(tenantId);
  addEngineLog(tenantId, '[ENGINE] Memutus koneksi sementara (login tetap tersimpan)...');
  waEngine.startRun++;

  if (waEngine.blastJob && waEngine.blastJob.status === 'running') {
    waEngine.blastJob.status = 'paused';
    addBlastLog(waEngine, '[BLAST] Blast dijeda karena koneksi diputus.');
  }

  const sock = waEngine.sock;
  waEngine.sock = null;
  if (sock) {
    try { sock.end(undefined); } catch { /* ignore */ }
  }
  waEngine.status = 'disconnected';
  waEngine.qrCode = null;
  waEngine.uptime = null;
  addEngineLog(tenantId, '[ENGINE] Diputus sementara. Login tersimpan; tekan Sambungkan untuk memakainya lagi tanpa scan.');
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
export function blastConfigError(cfg: unknown, base: BlastConfig = DEFAULT_BLAST_CONFIG): string | null {
  if (cfg === undefined || cfg === null) return null;
  if (typeof cfg !== 'object') return 'Konfigurasi blast tidak valid.';
  const c = { ...base, ...(cfg as Partial<BlastConfig>) };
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
export function hasActiveBlast(tenantId: string): boolean {
  const s = getWaEngine(tenantId).blastJob?.status;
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
  if (hasActiveBlast(params.tenantId)) {
    throw new BlastBusyError('Masih ada blast yang berjalan atau dijeda. Selesaikan atau hapus dulu.');
  }
  const waEngine = getWaEngine(params.tenantId);
  const job: BlastJob = {
    id: `blast_${Date.now()}`,
    tenantId: params.tenantId,
    staffId: params.staffId,
    cohort: params.cohort,
    totalTargets: params.queue.length,
    sentCount: 0,
    failedCount: 0,
    skippedCount: 0,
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
  addBlastLog(waEngine, `[BLAST] Job baru dibuat: ${job.id} — ${job.totalTargets} target, cohort [${job.cohort}]`);
  addBlastLog(waEngine, `[BLAST] Konfigurasi: delay ${job.config.minDelayMs/1000}s–${job.config.maxDelayMs/1000}s, batch ${job.config.batchSize} pesan, cooldown ${job.config.batchCooldownMs/60000}mnt, limit harian ${job.config.dailyLimit}.`);
  return job;
}

/** Start executing the current blast job with full anti-ban logic */
export async function runBlastJob(tenantId: string) {
  const waEngine = getWaEngine(tenantId);
  // Only wait when settings are not loaded yet: a resumed job must flip to
  // "running" right away, before an older loop wakes up.
  if (!waEngine.settingsLoaded) await loadWhatsAppSettings(tenantId);
  const job = waEngine.blastJob;
  if (!job || job.status === 'done') {
    addEngineLog(tenantId, '[BLAST] Tidak ada job aktif untuk dijalankan.');
    return;
  }
  if (job.status === 'running') {
    addEngineLog(tenantId, '[BLAST] Job sudah berjalan.');
    return;
  }

  job.status = 'running';
  job.startedAt = job.startedAt || new Date();
  // A resumed job may still have an older loop asleep in a delay; this run
  // takes over and the old loop stops when it wakes.
  const runId = ++job.runId;
  const current = () => waEngine.blastJob === job && job.runId === runId && job.status === 'running';
  addBlastLog(waEngine, `[BLAST] ▶ Memulai pengiriman. Target: ${job.totalTargets} kontak.`);

  checkDailyReset(waEngine);

  let inBatchCount = 0;

  while (job.processedIndex < job.queue.length) {
    // Check pause/stop/clear signal, or a newer run of the same job
    if (!current()) {
      if (waEngine.blastJob === job && job.runId === runId) addBlastLog(waEngine, '[BLAST] ⏸ Job dijeda/dihentikan secara manual.');
      return;
    }

    // Check daily limit
    if (waEngine.dailySentCount >= job.config.dailyLimit) {
      job.status = 'paused';
      addBlastLog(waEngine, `[ANTI-BAN] ⚠ Batas harian ${job.config.dailyLimit} pesan tercapai! Blast dijeda. Tekan Lanjutkan besok untuk mengirim sisanya.`);
      break;
    }

    // Disconnected: wait for the connection instead of failing everyone left.
    if (!isWhatsAppReady(tenantId)) {
      job.status = 'paused';
      addBlastLog(waEngine, '[BLAST] ⏸ WhatsApp tidak terhubung. Blast dijeda; sambungkan kembali lalu tekan Lanjutkan.');
      break;
    }

    const item = job.queue[job.processedIndex];
    let message: string | null = item.message;
    let readFailed = false;
    if (item.refresh) {
      try {
        message = await item.refresh();
      } catch (err) {
        readFailed = true;
        addBlastLog(waEngine, `[ERROR] Data ${item.customerName || item.phone} tidak terbaca: ${errorMessage(err)}`);
      }
      // Paused or replaced while reading: this contact is still unsent.
      if (!current()) continue;
    }
    job.processedIndex++;
    if (message === null && !readFailed) {
      job.skippedCount++;
      addBlastLog(waEngine, `[BLAST] ⏭ ${item.customerName || item.phone} dilewati: sudah tidak termasuk sasaran.`);
      continue;
    }
    inBatchCount++;

    const sent = !readFailed && await sendSingleMessageSafe(waEngine, { ...item, message: message! }, job.config);
    if (sent) {
      job.sentCount++;
      waEngine.dailySentCount++;
      addBlastLog(waEngine, `[BLAST] ✅ [${job.sentCount}/${job.totalTargets}] Terkirim ke ${item.customerName || item.phone}`);
    } else {
      job.failedCount++;
      addBlastLog(waEngine, `[BLAST] ❌ Gagal kirim ke ${item.customerName || item.phone}`);
    }

    // Batch cooldown: after every `batchSize` messages, take a long break
    if (inBatchCount >= job.config.batchSize && job.processedIndex < job.queue.length) {
      inBatchCount = 0;
      const cooldownMin = (job.config.batchCooldownMs / 60000).toFixed(1);
      addBlastLog(waEngine, `[ANTI-BAN] 🛑 Batch selesai. Cooldown ${cooldownMin} menit untuk menghindari deteksi spam...`);
      await delay(job.config.batchCooldownMs);
      if (!current()) return;
      addBlastLog(waEngine, `[ANTI-BAN] ✅ Cooldown selesai. Melanjutkan pengiriman...`);
      checkDailyReset(waEngine);
    } else if (job.processedIndex < job.queue.length) {
      // Human-like random delay between messages
      await humanDelay(waEngine, job.config.minDelayMs, job.config.maxDelayMs);
    }
  }

  if (current()) {
    job.status = 'done';
    job.finishedAt = new Date();
    addBlastLog(waEngine, `[BLAST] 🎉 Selesai! Terkirim: ${job.sentCount}, Gagal: ${job.failedCount}, Dilewati: ${job.skippedCount}, Total: ${job.totalTargets}.`);

    // Log summary to ActivityLog
    try {
      await prisma.activityLog.create({
        data: {
          tenantId: job.tenantId,
          staffId: job.staffId,
          action: 'whatsapp_send',
          detail: `Blast selesai. Cohort [${job.cohort}]: ${job.sentCount}/${job.totalTargets} terkirim, ${job.failedCount} gagal, ${job.skippedCount} dilewati.`,
        }
      });
    } catch { /* ignore */ }
  }
}

/** Send a single message with typing simulation and safe error handling */
async function sendSingleMessageSafe(
  waEngine: GlobalWhatsAppState,
  item: BlastQueueItem,
  config: BlastConfig
): Promise<boolean> {
  if (waEngine.gatewayMode === 'cloud') {
    return sendViaCloud(waEngine, item);
  }

  if (waEngine.status !== 'connected' || !waEngine.sock) {
    addEngineLog(waEngine.tenantId, `[WARNING] Engine tidak terhubung. Pesan ke ${item.phone} dilewati.`);
    return false;
  }

  try {
    const jid = toJid(item.phone, waEngine.country);

    // Typing simulation — makes the account behave like a human
    if (config.typingSimulation) {
      await waEngine.sock.sendPresenceUpdate('composing', jid);
      await delay(config.typingDurationMs);
      await waEngine.sock.sendPresenceUpdate('paused', jid);
    }

    await waEngine.sock.sendMessage(jid, { text: item.message });
    return true;
  } catch (err) {
    addEngineLog(waEngine.tenantId, `[ERROR] Kirim ke ${item.phone}: ${errorMessage(err)}`);
    return false;
  }
}

/**
 * Cloud gateway (Fonnte-compatible): POST {apiUrl}/send with the API key in
 * the Authorization header and `target`/`message` as form fields. Delivered
 * only when the provider answers `status: true`.
 */
async function sendViaCloud(waEngine: GlobalWhatsAppState, item: BlastQueueItem): Promise<boolean> {
  if (!waEngine.apiKey) {
    addEngineLog(waEngine.tenantId, `[CLOUD] API key belum diisi. Pesan ke ${item.phone} tidak dikirim.`);
    return false;
  }
  const target = toJid(item.phone, waEngine.country).split('@')[0];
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
      addEngineLog(waEngine.tenantId, `[CLOUD] Terkirim ke ${target}.`);
      return true;
    }
    addEngineLog(waEngine.tenantId, `[CLOUD] Gagal kirim ke ${target}: ${data?.reason || data?.detail || `HTTP ${res.status}`}`);
    return false;
  } catch (err) {
    addEngineLog(waEngine.tenantId, `[CLOUD] Gagal kirim ke ${target}: ${errorMessage(err)}`);
    return false;
  }
}

/** WhatsApp can deliver: the local engine is connected, or the cloud gateway has a key. */
export function isWhatsAppReady(tenantId: string): boolean {
  const waEngine = getWaEngine(tenantId);
  if (waEngine.gatewayMode === 'cloud') return !!waEngine.apiKey;
  return waEngine.status === 'connected' && !!waEngine.sock;
}

/** Direct send (for single auto-triggered messages like payment receipt) */
export async function sendWhatsAppMessage(tenantId: string, phone: string, text: string): Promise<boolean> {
  await ensureWhatsAppSettings(tenantId);
  const waEngine = getWaEngine(tenantId);
  return sendSingleMessageSafe(waEngine, { phone, message: text }, waEngine.defaultBlastConfig);
}

/** Pause current running blast */
export function pauseBlastJob(tenantId: string) {
  const waEngine = getWaEngine(tenantId);
  if (waEngine.blastJob?.status === 'running') {
    waEngine.blastJob.status = 'paused';
    addBlastLog(waEngine, '[BLAST] ⏸ Blast dijeda oleh admin.');
  }
}

/** Resume a paused blast */
export function resumeBlastJob(tenantId: string) {
  const waEngine = getWaEngine(tenantId);
  if (waEngine.blastJob?.status === 'paused') {
    addBlastLog(waEngine, '[BLAST] ▶ Melanjutkan blast...');
    // Fire-and-forget; re-entry is guarded inside runBlastJob
    runBlastJob(tenantId);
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
  // The way to a person must work whatever the AI makes of it.
  if (['chat', '!chat'].includes(text.trim().toLowerCase())) return handleBotReply(customer.tenantId, sock, jid, senderNum, text, customer, conversationId);
  const ai = await agentReply(customer, conversationId, text, (line) => addEngineLog(customer.tenantId, line));
  if (ai.handled) {
    if (!ai.reply) return;
    await sendBotMessageWithPresence(sock, jid, ai.reply);
    if (ai.handedOff) addEngineLog(customer.tenantId, `[AI] Percakapan +${senderNum} diteruskan ke staf.`);
    return;
  }
  await handleBotReply(customer.tenantId, sock, jid, senderNum, text, customer, conversationId);
}

async function handleBotReply(
  tenantId: string,
  sock: WASocket,
  senderJid: string,
  senderNum: string,
  incomingText: string,
  preMatchedCust?: (Customer & { package: Package | null }) | null,
  conversationId?: string
) {
  const msgText = incomingText.trim().toLowerCase();

  try {
    const isp = (await ispName(tenantId)).toUpperCase();
    let matchedCust = preMatchedCust;
    if (!matchedCust) {
      matchedCust = await findCustomerByPhone(senderNum, tenantId);
    }

    if (!matchedCust) {
      const reply = `🤖 *ASISTEN ${isp}*\n\nHalo Kak, nomor WhatsApp Anda (+${senderNum}) belum terdaftar di sistem kami.\n\nSilakan hubungi Admin untuk melakukan registrasi layanan internet. Terima kasih!`;
      await sendBotMessageWithPresence(sock, senderJid, reply, conversationId);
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
      reply = `📡 *STATUS LAYANAN ${isp}*\n\nHalo Kak *${custName}*,\n\n• PPPoE Username: *${pppoeUser}*\n• Paket Layanan: *${matchedCust.package?.name ?? '-'}*\n• Kecepatan Paket: *${speedLabel(matchedCust.package?.speed)}*\n• Status Internet: *${st}*\n• Redaman ONU: *${matchedCust.attenuation ?? '-'} dBm*\n\n${statusNote(matchedCust.status)}`;

    } else if (msgText === '2' || msgText.includes('!tagihan') || msgText.includes('tagihan') || msgText.includes('invoice')) {
      reply = await billReply(matchedCust);

    } else if (msgText === '3' || msgText.includes('!bayar') || msgText.includes('bayar') || msgText.includes('pembayaran')) {
      reply = await payReply(matchedCust, 'Catatan: Jika membayar via transfer manual bank non-VA, silakan kirim foto/screenshot bukti transfer ke nomor WhatsApp ini agar diverifikasi.');

    } else if (msgText === '4' || msgText.includes('!gangguan') || msgText.includes('gangguan') || msgText.includes('lapor')) {
      reply = outageReply(custName, await reportOutage(matchedCust, incomingText, 'WA Bot'));

    } else if (msgText === '5' || msgText.includes('!chat') || msgText === 'chat') {
      if (conversationId) {
        await prisma.chatConversation.update({
          where: { id: conversationId },
          data: heldByStaff()
        });
      }
      reply = `💬 *ESKALASI KE LIVE CHAT CS/TEKNISI*\n\nHalo Kak *${custName}*,\n\nAnda telah terhubung ke *Live Chat Portal Pelanggan*.\n\nSilakan ketik pesan Anda langsung di bawah. Tim customer service, kasir, atau teknisi kami akan segera membaca dan membalas di sini.\n\n_Ketik *!menu* kapan saja untuk mengakhiri live chat dan kembali ke menu bot otomatis._`;

    } else if (msgText === '6' || msgText.includes('!restart') || msgText === 'restart') {
      reply = `🔄 *RESTART KONEKSI PPPOE*\n\nHalo Kak *${custName}*,\n\nSedang memproses restart koneksi PPPoE Anda...`;
      await sendBotMessageWithPresence(sock, senderJid, reply, conversationId);
      
      const restartSuccess = await restartSession(matchedCust.id);

      if (restartSuccess) {
        reply = `✅ *RESTART KONEKSI SUKSES*\n\nHalo Kak *${custName}*,\n\nSesi koneksi PPPoE *${pppoeUser}* berhasil di-restart di router MikroTik.\n\nONU/Modem Anda akan otomatis dial-in ulang dalam 10-30 detik. Silakan coba berselancar kembali.`;
      } else {
        reply = `❌ *RESTART KONEKSI GAGAL*\n\nHalo Kak *${custName}*,\n\nMohon maaf, kami gagal melakukan restart otomatis koneksi PPPoE Anda dari sistem.\n\nSilakan cabut kabel adaptor modem/ONU Anda selama 10 detik lalu pasang kembali untuk restart manual, atau ketik *5* untuk chat dengan CS/Teknisi kami.`;
      }

    } else if (msgText === '7' || msgText.includes('!voucher') || msgText === 'voucher') {
      try {
        const pkgs = await prisma.package.findMany({
          where: { tenantId: matchedCust.tenantId, type: 'hotspot', isActive: true },
          orderBy: { price: 'asc' }
        });
        
        if (pkgs.length === 0) {
          reply = `🎟️ *VOUCHER HOTSPOT*\n\nMohon maaf, saat ini belum ada paket voucher hotspot aktif yang terdaftar di sistem.`;
        } else {
          let listStr = '';
          pkgs.forEach((p, idx: number) => {
            listStr += `*[${idx + 1}]* ${p.name} — *${formatMoney(p.price, getWaEngine(tenantId).currency)}* (${p.validDays} Hari)\n`;
          });
          
          reply = `🎟️ *BELI VOUCHER HOTSPOT ${isp}*\n\nSilakan pilih paket voucher hotspot di bawah ini:\n\n${listStr}\nKetik *!beli [nomor]* untuk membeli voucher via QRIS/VA otomatis secara instan.\n\n*Contoh:* \`!beli 2\``;
        }
      } catch (err) {
        reply = `Gagal memuat paket hotspot: ${errorMessage(err)}`;
      }

    } else if (msgText.startsWith('!beli ') || msgText.startsWith('beli ')) {
      const parts = msgText.split(' ');
      const idx = parseInt(parts[1]) - 1;
      
      try {
        const pkgs = await prisma.package.findMany({
          where: { tenantId: matchedCust.tenantId, type: 'hotspot', isActive: true },
          orderBy: { price: 'asc' }
        });
        
        if (isNaN(idx) || idx < 0 || idx >= pkgs.length) {
          reply = `❌ Nomor paket tidak valid. Ketik *!voucher* untuk melihat daftar paket hotspot yang tersedia.`;
        } else {
          const chosenPkg = pkgs[idx];
          const tenant = await prisma.tenant.findUnique({ where: { id: matchedCust.tenantId } });
          const router = await prisma.router.findFirst({ where: { tenantId: matchedCust.tenantId }, orderBy: { createdAt: 'asc' } });
          
          if (!tenant || !router) {
            reply = `❌ Konfigurasi ISP belum lengkap. Hubungi admin.`;
          } else {
            const order = await createHotspotOrder({ tenant, pkg: chosenPkg, routerId: router.id, phone: buyerPhone(senderNum.replace(/\D/g, ''), tenant.country) });

            if (order.ok) {
              const payUrl = order.paymentUrl.startsWith('/') ? `${getServerBaseUrl(null, tenant)}${order.paymentUrl}` : order.paymentUrl;
              reply = `🛒 *PEMBELIAN VOUCHER HOTSPOT*\n\n• *Paket:* ${chosenPkg.name}\n• *Harga:* ${formatMoney(chosenPkg.price, getWaEngine(tenantId).currency)}\n• *Durasi:* ${chosenPkg.validDays} Hari\n\nSilakan klik link pembayaran aman di bawah ini untuk membayar via QRIS/VA:\n\n🔗 *Link Bayar:* ${payUrl}\n\n_Setelah pembayaran Anda diverifikasi sukses oleh sistem, kode voucher hotspot Anda akan langsung dikirim otomatis ke nomor WhatsApp ini!_`;
            } else {
              reply = '❌ Mohon maaf, pembelian voucher online sedang tidak tersedia. Ketik *5* untuk menghubungi admin.';
              addEngineLog(tenantId, `[BOT] Pembelian voucher gagal: ${order.error}`);
            }
          }
        }
      } catch (err) {
        reply = `❌ Terjadi kesalahan: ${errorMessage(err)}`;
      }

    } else {
      reply = `🤖 *ASISTEN ${isp}*\n\nHalo Kak *${custName}*,\n\nSilakan pilih menu dengan mengetik angka atau perintah di bawah:\n\n*[1]* Cek Status Koneksi Internet & PPPoE\n*[2]* Cek Info Tagihan Terakhir\n*[3]* Pembayaran Instan (QRIS/VA) & Panduan Bayar\n*[4]* Lapor Gangguan Layanan (Buka Tiket)\n*[5]* Mulai Live Chat dengan CS/Teknisi\n*[6]* Restart Koneksi PPPoE Saya (*!restart*)\n*[7]* Beli Voucher Hotspot (*!voucher*)\n\nKetik angka *[1-7]* atau perintah langsung (misal: *!restart*, *!bayar*, *!chat*).\n\n_Bot aktif 24 jam._`;
    }

    if (reply) {
      await sendBotMessageWithPresence(sock, senderJid, reply, conversationId);
      addEngineLog(tenantId, `[BOT] Balasan terkirim ke +${senderNum}`);

      try {
        await prisma.activityLog.create({
          data: { tenantId: matchedCust.tenantId, action: 'whatsapp_bot_replied', detail: `Bot → +${senderNum}: "${reply.slice(0, 50)}"` }
        });
      } catch { /* ignore */ }
    }

  } catch (err) {
    addEngineLog(tenantId, `[BOT ERROR] Gagal membalas +${senderNum}: ${errorMessage(err)}`);
  }
}

/** Staff read the conversation in Live Chat: what the bot answered belongs there too. */
async function recordBotReply(conversationId: string | undefined, content: string) {
  if (!conversationId) return;
  await prisma.chatMessage.create({ data: { conversationId, senderType: 'bot', senderName: 'Asisten', content, contentType: 'text' } })
    .catch((err) => console.error('Bot reply not recorded in live chat:', err)); // the customer has the answer already
}

/** Sends a bot answer; with a conversation, also shows it to staff in Live Chat. */
async function sendBotMessageWithPresence(sock: WASocket, senderJid: string, reply: string, conversationId?: string) {
  const delayTime = Math.min(Math.max(reply.length * 20, 1000), 4000);
  await sock.sendPresenceUpdate('composing', senderJid);
  await delay(delayTime);
  await sock.sendPresenceUpdate('paused', senderJid);
  await sock.sendMessage(senderJid, { text: reply });
  await recordBotReply(conversationId, reply);
}

async function handleImageMessage(
  tenantId: string,
  sock: WASocket,
  senderJid: string,
  senderNum: string,
  image: IncomingImage,
  caption = '',
  conversationId?: string,
  bypassOcrAndVerification = false,
  staffAnswers = false // a receipt still joins the queue; about any other photo the bot stays quiet
) {
  try {
    // 1. Download media content
    const stream = await downloadContentFromMessage(image.media, image.kind);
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
      addEngineLog(tenantId, `[BOT] Gambar bukti bayar ditolak: ${errorMessage(err) || err}`);
      await sendBotMessageWithPresence(sock, senderJid, '⚠️ Gambar tidak dapat diproses. Kirim foto bukti transfer berformat JPG/PNG di bawah 5 MB.', conversationId);
      return;
    }
    addEngineLog(tenantId, `[BOT] Gambar bukti bayar disimpan: ${relativeUrl}`);

    // 3. Query Customer first to retrieve Tenant specific OCR API Key
    const matchedCust = await findCustomerByPhone(senderNum, tenantId);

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
      addEngineLog(tenantId, `[BOT WARNING] Pengirim +${senderNum} mengirim gambar tetapi tidak terdaftar.`);
      const reply = `🤖 *ASISTEN ${(await ispName(tenantId)).toUpperCase()}*\n\nHalo Kak, nomor WhatsApp Anda (+${senderNum}) belum terdaftar di sistem kami.\n\nSilakan hubungi Admin untuk mendaftarkan nomor WhatsApp Anda agar bukti transfer dapat diverifikasi secara otomatis. Terima kasih!`;
      
      await sock.sendPresenceUpdate('composing', senderJid);
      await delay(1500);
      await sock.sendPresenceUpdate('paused', senderJid);
      await sock.sendMessage(senderJid, { text: reply });
      return;
    }

    const ocrApiKey = matchedCust.tenant.ocrSpaceApiKey;

    // 4. Perform OCR with tenant key
    addEngineLog(tenantId, `[BOT] Menjalankan OCR pada bukti bayar...`);
    const { text: ocrText, amount: ocrAmount } = await performOcr(buffer, matchedCust.tenant.currency, ocrApiKey);
    addEngineLog(tenantId, `[BOT] OCR Selesai. Est. nominal: ${ocrAmount ? formatMoney(ocrAmount, matchedCust.tenant.currency) : 'Tidak terdeteksi'}`);

    // 5. The receipt pays the oldest unpaid invoice, overdue ones included
    const unpaidInvoice = await oldestUnpaidInvoice(matchedCust.id);

    if (staffAnswers && !ocrAmount) return;

    // Nothing to pay and no amount on it: a photo of the modem, not a receipt.
    if (!unpaidInvoice && !ocrAmount) {
      if (caption.trim() && conversationId) await answerWithBot(sock, senderJid, senderNum, caption, matchedCust, conversationId);
      else await sendBotMessageWithPresence(sock, senderJid, `Foto Kakak sudah kami terima. Saat ini tidak ada tagihan yang belum lunas, jadi foto ini tidak masuk antrean verifikasi pembayaran.\n\nJika ada gangguan, mohon *ketik* keluhannya, atau balas *menu*.`, conversationId);
      return;
    }

    // 6. Create ManualPaymentVerification in pending status
    const verification = await prisma.manualPaymentVerification.create({
      data: {
        tenantId: tenantId,
        customerId: matchedCust.id,
        invoiceId: unpaidInvoice?.id || null,
        invoiceIds: unpaidInvoice ? JSON.stringify([unpaidInvoice.id]) : null,
        imageUrl: relativeUrl,
        senderPhone: `+${senderNum}`,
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
    const reply = `📑 *BUKTI PEMBAYARAN DITERIMA*\n\nHalo Kak *${matchedCust.name}*,\n\nTerima kasih! Bukti transfer Anda telah kami terima dan masuk ke dalam *antrean verifikasi manual*.\n\n• *Status:* 🟡 PENDING (Sedang Ditinjau)\n• *Est. Nominal:* ${ocrAmount ? formatMoney(ocrAmount, matchedCust.tenant.currency) : '-'}\n\n_Pemberitahuan peninjauan telah diteruskan ke Admin dan Kasir. Setelah diverifikasi sah, status tagihan Anda akan terupdate otomatis dan layanan diaktifkan. Mohon ditunggu._`;

    await sock.sendPresenceUpdate('composing', senderJid);
    await delay(2000);
    await sock.sendPresenceUpdate('paused', senderJid);
    await sock.sendMessage(senderJid, { text: reply });
    await recordBotReply(conversationId, reply);
    addEngineLog(tenantId, `[BOT] Balasan bukti bayar terkirim ke +${senderNum}`);

  } catch (err) {
    addEngineLog(tenantId, `[BOT ERROR] Gagal menangani pesan gambar dari +${senderNum}: ${errorMessage(err)}`);
  }
}
