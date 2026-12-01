'use client';
import { useSyncExternalStore } from 'react';

/** Staff profile cached in localStorage at login (see `lib/api.ts`). */
export interface StoredUser {
  id: string;
  name: string;
  username: string;
  role: string;
  avatar?: string | null;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  isPlatformAdmin?: boolean;
}

const USER_KEY = 'lnb_user';

let cachedRaw: string | null | undefined;
let cachedUser: StoredUser | null = null;

function readUser(): StoredUser | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(USER_KEY); } catch { /* storage blocked */ }
  // Same string → same object, as useSyncExternalStore requires.
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try { cachedUser = raw ? JSON.parse(raw) : null; } catch { cachedUser = null; }
  }
  return cachedUser;
}

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

/**
 * The cached staff profile. `undefined` during server rendering and
 * hydration (not known yet), `null` when no one is signed in. The server
 * remains the authority; this only drives what the UI shows.
 */
export function useStoredUser(): StoredUser | null | undefined {
  return useSyncExternalStore(subscribe, readUser, () => undefined);
}
