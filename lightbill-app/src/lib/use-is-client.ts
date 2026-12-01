'use client';
import { useSyncExternalStore } from 'react';

const noopSubscribe = () => () => {};

/**
 * False during server rendering and hydration, true afterwards. Use it to
 * render browser-only UI (theme state, portals) without a hydration
 * mismatch and without setting state in an effect.
 */
export function useIsClient(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}
