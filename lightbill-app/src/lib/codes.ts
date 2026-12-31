/**
 * The short numbers people read to each other, on every page and in every
 * message. Taken from the END of the record's id: it begins with a timestamp,
 * so bills made in one run share their first characters.
 */
const tail = (id: string, length: number) => id.slice(-length).toUpperCase();

export const invoiceCode = (id: string) => `INV-${tail(id, 8)}`;
export const ticketCode = (id: string) => `#${tail(id, 6)}`;

/** The part of an id in a number someone typed ("inv-1a2b3c4d", "#1A2B3C", "1a2b3c"), or null. */
export function codeInSearch(text: string): string | null {
  const m = /^\s*(?:(?:inv|lnb)-|#)?([a-z0-9]{6,})\s*$/i.exec(text);
  return m ? m[1].toLowerCase() : null;
}
