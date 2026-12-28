/** A stored payment link as it can be sent to someone outside the app. */
export function absolutePayUrl(stored: string | null | undefined, invoiceId: string, baseUrl: string): string {
  if (!stored) return `${baseUrl}/invoice/${invoiceId}`;
  // Invoice pages are saved as paths, which nobody can open from a chat.
  return stored.startsWith('/') ? `${baseUrl}${stored}` : stored;
}
