import { formatMoney } from '@/lib/money';
import { formatPeriod, say, type Language } from '@/lib/i18n';
import { renderTemplate, TEMPLATE_VARIABLES } from '@/lib/template-variables';
import { formatLongDate } from '@/lib/time';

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
  language?: Language;
  ispPhone?: string | null;
  baseUrl: string;
}

/** Values for every variable; a customer with no bill gets '-', never a sample. */
export function templateValues(ctx: TemplateContext): Record<string, string> {
  const inv = ctx.invoice;
  const phone = ctx.ispPhone?.trim() || '-';
  const lang = ctx.language ?? 'id';
  return {
    nama: ctx.customerName?.trim() || say(lang, 'Pelanggan', 'Customer'),
    id: ctx.customerId,
    tagihan: inv ? formatMoney(inv.totalAmount ?? inv.amount, ctx.currency, lang) : '-',
    jatuh_tempo: inv ? formatLongDate(new Date(inv.dueDate), ctx.timezone, lang) : '-',
    periode: inv ? formatPeriod(inv.period, lang) : '-',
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
