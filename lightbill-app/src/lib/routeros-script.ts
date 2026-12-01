/**
 * Helpers for text written into RouterOS scripts (.rsc) or commands.
 * Routers execute these files verbatim, so untrusted values must never be
 * able to close a quoted string or start a new command.
 */

/** Keep only characters that cannot break out of a quoted RouterOS string. */
export function rscSafeComment(value: string): string {
  return value.replace(/[^A-Za-z0-9 .,_-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 48);
}

/** Address-list / profile style identifiers. */
export const RSC_IDENTIFIER = /^[A-Za-z0-9_-]{1,32}$/;
