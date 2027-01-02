import { formatMoney } from '@/lib/money';
import { localeOf } from '@/lib/tenant-zone';
import type { Customer, Package } from '@prisma/client';
import { ispName } from '@/lib/isp-name';
import makeWASocket, {
  type WAMessage,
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
import { saveReceiptImage, ReceiptError, MAX_RECEIPT_BYTES } from './receipt-storage';
import { errorMessage } from '@/lib/errors';
import { appTimezone, zonedParts } from '@/lib/time';
import { findCustomerByPhone } from '@/lib/customer-by-phone';
import { menuReply, notRegisteredReply } from '@/lib/bot-menu';
import { isLanguage, say } from '@/lib/i18n';
import { tenantLocale } from '@/lib/tenant-zone';
import { oldestUnpaidInvoice } from '@/lib/bot-billing';
import { botResumed, findOrOpenConversation, heldByStaff, resolvedConversation, whoAnswers } from '@/lib/chat-conversation';
import { alertChatWaiting, isStaffNumber } from '@/lib/staff-alerts';
import { waNumber } from '@/lib/phone-format';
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
/** Staff answering from the ISP's phone: kept in Live Chat, and the bot stays quiet as for any staff reply. */
async function recordPhoneReply(tenantId: string, sock: WASocket, msg: WAMessage): Promise<void> {
  const jid = msg.key.remoteJid;
  if (!jid || !msg.message) return;
  const { text, image, other } = readIncoming(msg.message);
  const content = text.trim() || other?.note || (image ? '📷' : '');
  if (!content) return; // reactions, receipts and the like
  const phoneJid = await senderPhoneJid(tenantId, sock, msg.key);
  if (!phoneJid) return;
  const customer = await findCustomerByPhone(extractNumber(phoneJid), tenantId);
  if (!customer) return;
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { waPhoneReplies: true, language: true } });
  if (!tenant?.waPhoneReplies) return;
  const conversation = await findOrOpenConversation(tenantId, customer.id, 'whatsapp');
  await prisma.chatMessage.create({
    data: { conversationId: conversation.id, senderType: 'staff', senderName: say(isLanguage(tenant.language) ? tenant.language : 'id', 'HP ISP', 'ISP phone'), content, contentType: 'text' },
  });
  await prisma.chatConversation.update({
    where: { id: conversation.id },
    data: { ...heldByStaff(), lastMessageAt: new Date(), unreadByStaff: 0, channel: 'whatsapp' },
  });
  addEngineLog(tenantId, `[LIVECHAT] Balasan dari HP ISP ke +${extractNumber(phoneJid)} dicatat; bot diam.`);
}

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
  if (phone.endsWith('@g.us')) return phone; // a group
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
  phoneReplies?: boolean;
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
    if (settings.phoneReplies !== undefined) data.waPhoneReplies = !!settings.phoneReplies;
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
        if (!msg.message) continue;
        // 'notify' with fromMe: typed on another device of this number. The engine's own sends arrive as 'append'.
        if (msg.key.fromMe) {
          await recordPhoneReply(tenantId, sock, msg);
          continue;
        }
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
            await sendBotMessageWithPresence(sock, jid, botResumed((await tenantLocale(tenantId)).language), conversation.id);
            addEngineLog(tenantId, `[BOT] Staf tidak membalas +${senderNum}; percakapan kembali ke bot.`);
          }
          if (answers === 'staff') void alertChatWaiting(conversation.id, text.trim() || '📎');

          // Only what the bot will answer is marked read; what waits for staff stays unread.
          if (answers !== 'staff') {
            const arrived = new Date();
            await readThenType(sock, jid, msg.key);
            // A person may have answered during the pause: then the bot stays quiet.
            if (await prisma.chatConversation.count({ where: { id: conversation.id, staffActiveAt: { gte: arrived } } })) continue;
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
            if (answers !== 'staff') await sendBotMessageWithPresence(sock, jid, other.answer[(await tenantLocale(tenantId)).language], conversation.id);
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
          // Unregistered number. A colleague writing to the ISP's number is not a stranger to the bot.
          if (await isStaffNumber(tenantId, senderNum)) continue;
          if (waEngine.botEnabled && (image || text.trim())) await readThenType(sock, jid, msg.key);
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
  const jid = toJid(item.phone, waEngine.country);
  const target = jid.endsWith('@g.us') ? jid : jid.split('@')[0];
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
    if (!ai.reply) {
      await sock.sendPresenceUpdate('paused', jid).catch(() => {});
      return;
    }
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
  try {
    const matchedCust = preMatchedCust ?? await findCustomerByPhone(senderNum, tenantId);

    if (!matchedCust) {
      const { language } = await tenantLocale(tenantId);
      await sendBotMessageWithPresence(sock, senderJid, notRegisteredReply((await ispName(tenantId)).toUpperCase(), senderNum, language), conversationId);
      return;
    }

    await prisma.activityLog.create({
      data: { tenantId: matchedCust.tenantId, action: 'whatsapp_bot_received', detail: `+${senderNum}: "${incomingText}"` }
    }).catch(() => {});

    const reply = await menuReply({
      customer: matchedCust,
      text: incomingText,
      channel: 'whatsapp',
      senderNumber: senderNum,
      toStaff: async () => {
        if (!conversationId) return;
        await prisma.chatConversation.update({ where: { id: conversationId }, data: heldByStaff() });
        void alertChatWaiting(conversationId, incomingText);
      },
      progress: (line) => sendBotMessageWithPresence(sock, senderJid, line, conversationId),
      log: (line) => addEngineLog(tenantId, line),
    });

    await sendBotMessageWithPresence(sock, senderJid, reply, conversationId);
    addEngineLog(tenantId, `[BOT] Balasan terkirim ke +${senderNum}`);
    await prisma.activityLog.create({
      data: { tenantId: matchedCust.tenantId, action: 'whatsapp_bot_replied', detail: `Bot → +${senderNum}: "${reply.slice(0, 50)}"` }
    }).catch(() => {});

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

/** A random pause, so the bot does not answer with machine regularity. */
const pause = (min: number, max: number) => delay(min + Math.floor(Math.random() * (max - min)));

/** The way a person does it: read the message a moment after it arrives, then start typing. */
async function readThenType(sock: WASocket, jid: string, key: proto.IMessageKey) {
  try {
    await pause(1000, 3000);
    await sock.readMessages([key]);
    await pause(1000, 2000);
    await sock.presenceSubscribe(jid);
    await sock.sendPresenceUpdate('available');
    await sock.sendPresenceUpdate('composing', jid);
  } catch { /* looks only: the answer is still sent */ }
}

/** Sends a bot answer; with a conversation, also shows it to staff in Live Chat. */
async function sendBotMessageWithPresence(sock: WASocket, senderJid: string, reply: string, conversationId?: string) {
  const typing = Math.min(Math.max(reply.length * 30, 1500), 8000);
  await sock.sendPresenceUpdate('composing', senderJid);
  await pause(typing, typing + 1000);
  await sock.sendPresenceUpdate('paused', senderJid);
  await sock.sendMessage(senderJid, { text: reply });
  // Offline again, so the ISP's own phone keeps getting notifications.
  await sock.sendPresenceUpdate('unavailable').catch(() => {});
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
  const { language: lang } = await tenantLocale(tenantId);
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
      await sendBotMessageWithPresence(sock, senderJid, say(lang, '⚠️ Gambar tidak dapat diproses. Kirim foto bukti transfer berformat JPG/PNG di bawah 5 MB.', '⚠️ The picture could not be processed. Send a photo of the transfer receipt as JPG or PNG under 5 MB.'), conversationId);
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
      const isp = (await ispName(tenantId)).toUpperCase();
      const reply = say(lang,
        `🤖 *ASISTEN ${isp}*\n\nHalo Kak, nomor WhatsApp Anda (+${senderNum}) belum terdaftar di sistem kami.\n\nSilakan hubungi Admin untuk mendaftarkan nomor WhatsApp Anda agar bukti transfer dapat diverifikasi secara otomatis. Terima kasih!`,
        `🤖 *${isp} ASSISTANT*\n\nHello, your WhatsApp number (+${senderNum}) is not registered with us.\n\nPlease ask our staff to register it so that your transfer receipt can be checked. Thank you!`);
      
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
      else await sendBotMessageWithPresence(sock, senderJid, say(lang, 'Foto Kakak sudah kami terima. Saat ini tidak ada tagihan yang belum lunas, jadi foto ini tidak masuk antrean verifikasi pembayaran.\n\nJika ada gangguan, mohon *ketik* keluhannya, atau balas *menu*.', 'We received your photo. No bill is unpaid right now, so it was not queued for payment checking.\n\nIf something is wrong with your connection, please *type* what happens, or reply *menu*.'), conversationId);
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
    const estimate = ocrAmount ? formatMoney(ocrAmount, matchedCust.tenant.currency, lang) : '-';
    const reply = say(lang,
      `📑 *BUKTI PEMBAYARAN DITERIMA*\n\nHalo Kak *${matchedCust.name}*,\n\nTerima kasih! Bukti transfer Anda telah kami terima dan masuk ke dalam *antrean verifikasi manual*.\n\n• *Status:* 🟡 PENDING (Sedang Ditinjau)\n• *Est. Nominal:* ${estimate}\n\n_Pemberitahuan peninjauan telah diteruskan ke Admin dan Kasir. Setelah diverifikasi sah, status tagihan Anda akan terupdate otomatis dan layanan diaktifkan. Mohon ditunggu._`,
      `📑 *PAYMENT RECEIPT RECEIVED*\n\nHello *${matchedCust.name}*,\n\nThank you! Your transfer receipt is now *waiting to be checked* by our staff.\n\n• *Status:* 🟡 PENDING\n• *Estimated amount:* ${estimate}\n\n_Once it is approved, your bill is updated and your service restored._`);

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

/** Groups the ISP's number is in, to pick one for staff notifications. Empty for the cloud gateway. */
export async function listWhatsAppGroups(tenantId: string): Promise<{ id: string; name: string }[]> {
  const waEngine = getWaEngine(tenantId);
  if (waEngine.gatewayMode !== 'local' || waEngine.status !== 'connected' || !waEngine.sock) return [];
  try {
    const groups = await waEngine.sock.groupFetchAllParticipating();
    return Object.values(groups).map((g) => ({ id: g.id, name: g.subject })).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}
