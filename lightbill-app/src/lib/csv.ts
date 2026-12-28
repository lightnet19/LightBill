/**
 * CSV text for spreadsheets. Quotes are doubled, and text starting with a
 * formula character is prefixed so that a customer's name cannot run as a
 * formula in the ISP's spreadsheet.
 */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    if (typeof v === 'number') return String(v);
    const text = v ?? '';
    return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
  };
  // The BOM makes Excel read the file as UTF-8.
  return '\uFEFF' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
