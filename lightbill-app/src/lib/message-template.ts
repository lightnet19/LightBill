import { formatMoney } from '@/lib/money';
import { formatPeriodIndonesian } from '@/lib/invoice-priority';
import { renderTemplate, TEMPLATE_VARIABLES } from '@/lib/template-variables';
import { formatDateIndonesian } from '@/lib/time';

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
  packageSpeed?: string | null;
  invoice?: TemplateInvoice | null;
  ispName: string;
  timezone: string;
  currency: string;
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
    tagihan: inv ? formatMoney(inv.totalAmount ?? inv.amount, ctx.currency) : '-',
    jatuh_tempo: inv ? formatDateIndonesian(new Date(inv.dueDate), ctx.timezone) : '-',
    periode: inv ? formatPeriodIndonesian(inv.period) : '-',
    paket: ctx.packageName?.trim() || '-',
    speed: ctx.packageSpeed?.trim() || '-',
    link_bayar: inv ? `${ctx.baseUrl}/invoice/${inv.id}` : '-',
    link_portal: `${ctx.baseUrl}/client/login`,
    isp_name: ctx.ispName,
    isp_phone: phone,
    admin_phone: phone,
  };
}

export { renderTemplate, TEMPLATE_VARIABLES };
