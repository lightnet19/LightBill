import { DEFAULT_CURRENCY } from '@/lib/countries';
import { formatMoney } from '@/lib/money';
/**
 * Payment instructions as structured data. The public invoice page renders
 * these as React text nodes, so values that come from payment gateways
 * (VA numbers, channel names) can never be interpreted as HTML.
 */
export interface InstructionSegment { text: string; strong?: boolean }
export type InstructionStep = InstructionSegment[];
export interface PaymentInstructions {
  paymentName: string;
  intro?: string;
  steps: InstructionStep[];
}

const b = (text: string): InstructionSegment => ({ text, strong: true });
const t = (text: string): InstructionSegment => ({ text });
/** These gateways only work in Rupiah. */
const rupiah = (n: number) => formatMoney(Number(n || 0), DEFAULT_CURRENCY);

function vaSteps(app: string, menu: InstructionStep, label: string, va: string, total: number, pin: string): InstructionStep[] {
  return [
    [t(`Buka aplikasi ${app}.`)],
    [t('Pilih menu '), ...menu, t('.')],
    [t(`Masukkan ${label}: `), b(va), t('.')],
    [t('Pastikan nominal bayar sesuai: '), b(rupiah(total)), t('.')],
    [t(pin)],
  ];
}

export function buildPaymentInstructions(channel: string, gateway: string, vaNumber: string, totalPaid: number): PaymentInstructions {
  const upper = channel.toUpperCase();
  if (channel.includes('BCA') || channel === 'BC') {
    return { paymentName: 'BCA Virtual Account', steps: vaSteps('BCA Mobile / KlikBCA / ATM BCA', [b('Transfer'), t(' > '), b('BCA Virtual Account')], 'nomor Virtual Account', vaNumber, totalPaid, 'Masukkan PIN BCA Anda untuk menyelesaikan transaksi.') };
  }
  if (channel.includes('MANDIRI') || channel === 'M2') {
    return { paymentName: 'Mandiri Virtual Account', steps: vaSteps("Livin' by Mandiri / ATM Mandiri", [b('Bayar'), t(' atau '), b('Transfer'), t(' > '), b('Virtual Account')], 'nomor Virtual Account', vaNumber, totalPaid, 'Konfirmasi pembayaran dan masukkan PIN Mandiri Anda.') };
  }
  if (channel.includes('BNI') || channel === 'I1') {
    return { paymentName: 'BNI Virtual Account', steps: vaSteps('BNI Mobile Banking / ATM BNI', [b('Transfer'), t(' > '), b('Virtual Account')], 'nomor Virtual Account', vaNumber, totalPaid, 'Konfirmasi pembayaran dan masukkan PIN BNI Anda.') };
  }
  if (channel.includes('BRI') || channel === 'BR') {
    return { paymentName: 'BRI Virtual Account (BRIVA)', steps: vaSteps('BRImo / ATM BRI', [b('Bayar'), t(' / '), b('Pembayaran'), t(' > '), b('BRIVA')], 'nomor BRIVA', vaNumber, totalPaid, 'Konfirmasi pembayaran dan masukkan PIN BRImo Anda.') };
  }
  if (channel.includes('PERMATA')) {
    return { paymentName: 'Permata Virtual Account', steps: vaSteps('PermataMobile X / ATM Permata', [b('Transfer'), t(' > '), b('Virtual Account')], 'nomor Virtual Account', vaNumber, totalPaid, 'Konfirmasi pembayaran dan masukkan PIN Anda.') };
  }
  if (upper.includes('QRIS') || upper === 'LQ') {
    return {
      paymentName: 'QRIS Instan',
      steps: [
        [t('Pindai (scan) QR Code yang tertera menggunakan aplikasi e-wallet (GoPay, OVO, Dana, LinkAja) atau mobile banking pilihan Anda.')],
        [t('Pastikan nominal pembayaran sesuai: '), b(rupiah(totalPaid)), t('.')],
        [t('Konfirmasi pembayaran di aplikasi Anda dan masukkan PIN.')],
        [t('Pembayaran Anda akan diverifikasi secara otomatis dalam beberapa detik.')],
      ],
    };
  }
  if (gateway === 'simulator') {
    return {
      paymentName: channel === 'simulator_qris' ? 'Simulator QRIS Instan' : 'Simulator BNI Virtual Account',
      intro: 'Ini adalah pembayaran simulasi.',
      steps: [[t('Ikuti petunjuk di layar simulator untuk membayar '), b(rupiah(totalPaid)), t('.')]],
    };
  }
  return { paymentName: channel, steps: [] };
}
