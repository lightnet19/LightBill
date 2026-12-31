/**
 * Staff sessions live in the HttpOnly `lnb_token` cookie, which page scripts
 * cannot read; same-origin fetch sends it automatically. Only the non-secret
 * profile (`lnb_user`) is kept in localStorage for rendering the UI.
 */
import { intlLocale, say, type Language } from '@/lib/i18n';
import { setIspLocale, type IspLocale } from '@/lib/isp-money';
import { noteLoad } from '@/lib/load-failures';
import { addDays, type DateParts } from '@/lib/time';
import { ispDate, zoned } from '@/lib/isp-zone';

const USER_KEY = 'lnb_user';
const LAST_REFRESH_KEY = 'lnb_last_refresh';
const REFRESH_EVERY_MS = 60 * 60 * 1000;

/** True when a staff profile is cached locally (the server still decides). */
export function hasSession(): boolean {
  if (typeof window === 'undefined') return false;
  try { return !!localStorage.getItem(USER_KEY); } catch { return false; }
}

export function getUser() {
  if (typeof window === 'undefined') return null;
  try {
    const s = localStorage.getItem(USER_KEY);
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}

function clearLocalSession() {
  try {
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(LAST_REFRESH_KEY);
    localStorage.removeItem('lnb_token'); // left over from older versions
  } catch { /* ignore */ }
}

/** The renewal currently on its way, if any. Its answer sets the cookie again. */
let refreshing: Promise<unknown> | null = null;

/** Note who just signed in: a fresh session needs no renewal for an hour. */
export function rememberSession(user: ({ role?: string } & IspLocale) | undefined) {
  setIspLocale(user); // the page was rendered before anyone was signed in
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  localStorage.setItem(LAST_REFRESH_KEY, String(Date.now()));
}

/** Slide the 12-hour session forward at most once an hour while the dashboard is used. */
function maybeRefreshSession() {
  try {
    const last = Number(localStorage.getItem(LAST_REFRESH_KEY) || 0);
    if (Date.now() - last < REFRESH_EVERY_MS) return;
    localStorage.setItem(LAST_REFRESH_KEY, String(Date.now()));
    refreshing = fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  } catch { /* ignore */ }
}

/** Redirect to the login page after the server rejected the session. */
export function handleUnauthorized(): never {
  clearLocalSession();
  // Full reload on purpose: drops all client state of the expired session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = '/login';
  throw new Error('Unauthorized');
}

/** Changes on their way. A second click sends the same one again; it gets the first one's answer. */
const pending = new Map<string, Promise<Response>>();

function send(url: string, options: RequestInit): Promise<Response> {
  const method = options.method?.toUpperCase() ?? 'GET';
  if (method === 'GET' || (options.body && typeof options.body !== 'string')) return fetch(url, options);
  const key = `${method} ${url} ${options.body ?? ''}`;
  let request = pending.get(key);
  if (!request) {
    request = fetch(url, options).finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return request.then((res) => res.clone()); // each caller reads its own copy
}

export async function apiFetch(url: string, options: RequestInit = {}) {
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const reading = !options.method || options.method.toUpperCase() === 'GET';
  let res: Response;
  try {
    res = await send(url, {
      credentials: 'same-origin',
      ...options,
      headers: {
        ...(isForm ? {} : { 'Content-Type': 'application/json' }),
        ...((options.headers as Record<string, string>) || {}),
      },
    });
  } catch (err) {
    if (reading && !options.signal?.aborted) noteLoad(url, false);
    throw err;
  }
  if (res.status === 401) handleUnauthorized();
  if (reading) noteLoad(url, res.status < 500 && res.status !== 429);
  maybeRefreshSession();
  return res;
}

/** End the staff session: clears the HttpOnly cookie server-side and local state. */
export async function logout(options: { everywhere?: boolean } = {}): Promise<void> {
  // A renewal answered after the logout would sign the browser back in.
  await refreshing;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options.everywhere ? { all: true } : {}),
    });
  } catch {
    // Ignore network errors; local state is cleared regardless.
  }
  clearLocalSession();
}

export function formatDate(date: string | Date, lang: Language = 'id'): string {
  return new Intl.DateTimeFormat(intlLocale(lang), zoned({ day: 'numeric', month: 'short', year: 'numeric' })).format(new Date(date));
}

const isoDay = (p: DateParts) => `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;

/** Value for <input type="date"> on the ISP's calendar (toISOString gives the UTC day). */
export function dateInputValue(date: string | Date = new Date()): string {
  return isoDay(ispDate(new Date(date)));
}

/** Due date suggested for a manual bill: the 20th, or a week ahead once that has come. */
export function manualDueDate(now: Date = new Date()): string {
  const today = ispDate(now);
  return isoDay(today.day < 20 ? { ...today, day: 20 } : addDays(today, 7));
}

export function formatDateTime(date: string | Date, lang: Language = 'id'): string {
  return new Intl.DateTimeFormat(intlLocale(lang), zoned({ day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })).format(new Date(date));
}

/** Time of a message or reading; with its date unless it is from today. */
export function clockTime(date: string | Date, lang: Language = 'id'): string {
  const d = new Date(date);
  return dateInputValue(d) === dateInputValue()
    ? d.toLocaleTimeString(intlLocale(lang), zoned({ hour: '2-digit', minute: '2-digit' }))
    : formatDateTime(d, lang);
}

export function timeAgo(date: string | Date, lang: Language = 'id'): string {
  const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 60) return say(lang, 'Baru saja', 'Just now');
  if (seconds < 3600) return say(lang, `${Math.floor(seconds / 60)} menit lalu`, `${Math.floor(seconds / 60)} min ago`);
  if (seconds < 86400) return say(lang, `${Math.floor(seconds / 3600)} jam lalu`, `${Math.floor(seconds / 3600)} h ago`);
  if (seconds < 2592000) return say(lang, `${Math.floor(seconds / 86400)} hari lalu`, `${Math.floor(seconds / 86400)} d ago`);
  return formatDate(date, lang);
}

export async function login(username: string, password: string, tenantSlug?: string) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, tenantSlug }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Login gagal');
  }
  rememberSession(data.user);
  return data;
}
