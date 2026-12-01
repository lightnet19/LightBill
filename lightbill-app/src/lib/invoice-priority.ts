export interface InvoicePayability {
  id: string;
  period: string;
  amount: number;
  totalAmount: number;
  status: string;
  dueDate: Date;
  isPayable: boolean;          // Bisa dibayar sekarang?
  isSkipped: boolean;          // Dilewati karena isolir berhenti sementara
  lockedReason: string | null; // Alasan mengapa dikunci
  [key: string]: unknown;      // Menampung field asli dari DB
}

export function formatPeriodIndonesian(period: string): string {
  const parts = period.split('-');
  if (parts.length !== 2) return period;
  const [year, month] = parts;
  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  const monthIdx = parseInt(month, 10) - 1;
  const monthName = months[monthIdx] || month;
  return `${monthName} ${year}`;
}

export function computeInvoicePriority(
  invoices: Array<{ id: string; period: string; amount: number; totalAmount?: number | null; status: string; dueDate: Date } & Record<string, unknown>>,
): InvoicePayability[] {
  // Sort oldest to newest by period
  const sortedInvoices = [...invoices].sort((a, b) => a.period.localeCompare(b.period));

  const result: InvoicePayability[] = [];

  for (let i = 0; i < sortedInvoices.length; i++) {
    const current = sortedInvoices[i];
    const totalAmount = current.totalAmount ?? current.amount;

    if (current.status === 'isolir') {
      result.push({
        ...current,
        totalAmount,
        isPayable: false,
        isSkipped: true,
        lockedReason: null
      });
      continue;
    }

    if (current.status !== 'terbit' && current.status !== 'jatuh_tempo') {
      // Bukan tagihan aktif (misal lunas, batal, draft)
      result.push({
        ...current,
        totalAmount,
        isPayable: false,
        isSkipped: false,
        lockedReason: null
      });
      continue;
    }

    // Cari apakah ada invoice sebelumnya yang berstatus 'terbit' atau 'jatuh_tempo' (belum lunas dan bukan isolir/draft/batal)
    let hasPriorUnpaid = false;
    let priorPeriod = '';

    for (let j = 0; j < i; j++) {
      const prior = sortedInvoices[j];
      if (prior.status === 'terbit' || prior.status === 'jatuh_tempo') {
        hasPriorUnpaid = true;
        priorPeriod = prior.period;
        break;
      }
    }

    if (hasPriorUnpaid) {
      result.push({
        ...current,
        totalAmount,
        isPayable: false,
        isSkipped: false,
        lockedReason: `Selesaikan tagihan periode ${formatPeriodIndonesian(priorPeriod)} terlebih dahulu`
      });
    } else {
      result.push({
        ...current,
        totalAmount,
        isPayable: true,
        isSkipped: false,
        lockedReason: null
      });
    }
  }

  return result;
}
