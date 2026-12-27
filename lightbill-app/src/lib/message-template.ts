import { formatPeriodIndonesian } from '@/lib/invoice-priority';
import { renderTemplate, TEMPLATE_VARIABLES } from '@/lib/template-variables';
import { appTimezone } from '@/lib/time';

export interface TemplateInvoice {
  id: string;
  period: string;
  amount: number;
  totalAmount?: number | null;
  dueDate: Date;
}

export interface TemplateContext {
  customerName?: string | null;
  customerId: string;
  packageName?: string | null;
  invoice?: TemplateInvoice | null;
  ispName: string;
  ispPhone?: string | null;
  baseUrl: string;
}

/** Values for every variable; a customer with no bill gets '-', never a sample. */
export function templateValues(ctx: TemplateContext): Record<string, string> {
  const inv = ctx.invoice;
  const phone = ctx.ispPhone?.trim() || '-';
  return {
    nama: ctx.customerName?.trim() || 'Pelanggan',
    id: ctx.customerId,
    tagihan: inv ? `Rp ${(inv.totalAmount ?? inv.amount).toLocaleString('id-ID')}` : '-',
    jatuh_tempo: inv
      ? new Date(inv.dueDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: appTimezone() })
      : '-',
    periode: inv ? formatPeriodIndonesian(inv.period) : '-',
    paket: ctx.packageName?.trim() || '-',
    link_bayar: inv ? `${ctx.baseUrl}/invoice/${inv.id}` : '-',
    link_portal: `${ctx.baseUrl}/client/login`,
    isp_name: ctx.ispName,
    isp_phone: phone,
    admin_phone: phone,
  };
}

export { renderTemplate, TEMPLATE_VARIABLES };
