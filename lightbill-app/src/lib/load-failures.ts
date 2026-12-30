/**
 * Lists that could not be loaded look exactly like empty ones ("Belum ada
 * tagihan"). apiFetch notes every failed read here and the dashboard says so
 * above the page, whichever page it is.
 */
import { useSyncExternalStore } from 'react';

// Live answers from equipment: being unreachable is normal, and the pages say so themselves.
const LIVE = /^\/api\/(routers\/[^/?]+\/|customers\/[^/?]+\/connection|olt\/[^/?]+\/(discovery|ont\/))/;

const failed = new Set<string>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export function noteLoad(url: string, ok: boolean) {
  if (LIVE.test(url)) return;
  const path = url.split('?')[0];
  if (ok ? failed.delete(path) : !failed.has(path) && failed.add(path)) changed();
}

/** Another page was opened: what failed before is no longer on screen. */
export function clearLoadFailures() {
  if (failed.size) { failed.clear(); changed(); }
}

export const hasLoadFailures = () => failed.size > 0;

export function useLoadFailed(): boolean {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, hasLoadFailures, () => false);
}
