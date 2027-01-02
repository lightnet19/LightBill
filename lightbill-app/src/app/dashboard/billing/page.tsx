'use client';
import { useLanguage } from '@/components/LanguageProvider';
import MoneyInput from '@/components/MoneyInput';
import { ispCurrency, moneySymbol } from '@/lib/isp-money';
import { billLines, isProrated } from '@/lib/bill-lines';
import { addMonths, periodOf } from '@/lib/time';
import { ispDate } from '@/lib/isp-zone';
import { invoiceCode } from '@/lib/codes';
import { EXTRA_BILL_NOTE, isExtraBill } from '@/lib/billing';
import { useEffect, useRef, useState, useCallback, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, formatDate, manualDueDate } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatPeriod, translate } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';

interface Invoice {
  id: string;
  period: string;
  amount: number;
  status: string;
  dueDate: string;
  paidDate: string | null;
  paidAmount: number | null;
  method: string | null;
  notes: string | null;
  paymentUrl?: string | null;
  cancellable?: boolean;
  paymentToken?: string | null;
  externalId?: string | null;
  baseAmount?: number | null;
  taxRate?: number | null;
  taxAmount?: number | null;
  taxType?: string | null;
  adminFee?: number | null;
  totalAmount?: number | null;
  prorataFactor?: number | null;
  prorataNote?: string | null;
  discountAmount?: number | null;
  customer: {
    id: string;
    name: string;
    phone: string | null;
    pppoeUser: string | null;
    status: string;
    package: {
      name: string;
      profileName: string;
    };
  };
}

interface CustomerOption {
  id: string;
  name: string;
  pppoeUser: string | null;
  package?: { price: number } | null;
}

/** What the stored state of a bill is called. */
const STATUS_LABELS: Record<string, string> = { lunas: 'Lunas', terbit: 'Terbit', jatuh_tempo: 'Jatuh Tempo', draft: 'Draft', batal: 'Batal' };

/** A reason is required: it goes to the activity log and onto the bill. */
function CancelPaymentDialog({ invoice, onClose, onDone }: { invoice: Invoice; onClose: () => void; onDone: () => void }) {
  const { t, money } = useLanguage();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');

  const submit = async () => {
    setBusy(true);
    setFailed('');
    try {
      const res = await apiFetch('/api/invoices/cancel-payment', { method: 'POST', body: JSON.stringify({ id: invoice.id, reason }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onClose();
      onDone();
    } catch (err) {
      setFailed(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label={t('Batalkan Pembayaran')} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{t('Batalkan Pembayaran')}</h3>
          <button className="modal-close" aria-label={t('Tutup')} onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <p className="font-bold">{money(invoice.paidAmount ?? 0)}</p>
          <p className="text-sm text-muted">{t('Tagihan kembali belum dibayar. Uang setoran dan komisi yang timbul dari pembayaran ini ikut ditarik. Pelanggan yang menunggak akan diisolir lagi oleh jadwal isolir.')}</p>
          <label className="form-label mt-2" htmlFor="cancel-reason">{t('Alasan pembatalan')}</label>
          <textarea id="cancel-reason" className="form-input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          {failed && <div role="alert" className="alert alert-error mt-2">{t(failed)}</div>}
        </div>
        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose}>{t('Batal')}</button>
          <button className="btn btn-primary" disabled={busy || reason.trim().length < 5} onClick={submit}>{t('Batalkan Pembayaran')}</button>
        </div>
      </div>
    </div>
  );
}

export default function BillingPage() {
  const { lang, t, money, ispLanguage } = useLanguage();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Payment Gateway states
  const [isp, setIsp] = useState<{ name: string; address: string | null; phone: string | null }>({ name: '', address: null, phone: null });
  const [paymentGateway, setPaymentGateway] = useState<'none' | 'midtrans' | 'xendit' | 'tripay' | 'duitku' | 'sumopod' | 'simulator'>('none');
  const [sendingPayLink, setSendingPayLink] = useState(false);

  // Search & Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');

  // Modals
  const [showPayModal, setShowPayModal] = useState(false);
  const [cancelling, setCancelling] = useState<Invoice | null>(null);
  const [showGenModal, setShowGenModal] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);

  // Modal active states
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [payForm, setPayForm] = useState({
    method: 'tunai',
    notes: '',
  });

  const [genForm, setGenForm] = useState({
    period: '',
    dueDate: '',
    enableProrata: false,
    enableTax: true,
  });

  const [addForm, setAddForm] = useState({
    customerId: '',
    period: '',
    amount: '',
    dueDate: '',
    status: 'terbit',
    kind: '', // '' = suggested from the amount
    enableProrata: false,
    enableTax: true,
  });
  // The package price means the month itself; any other amount is usually something extra.
  const packagePrice = customers.find(c => c.id === addForm.customerId)?.package?.price;
  const addKind = addForm.kind || (!addForm.amount || Number(addForm.amount) === packagePrice ? 'bulanan' : 'tambahan');

  // Action loaders
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [isolating, setIsolating] = useState(false);

  // Dynamic periods for select filter
  const [periods, setPeriods] = useState<string[]>([]);

  // Load Invoices
  const latestLoad = useRef(0); // while typing, an earlier answer can arrive last
  const loadInvoices = useCallback(async () => {
    const load = ++latestLoad.current;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.append('status', statusFilter);
      if (periodFilter) params.append('period', periodFilter);
      if (search) params.append('search', search);

      const res = await apiFetch(`/api/invoices?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (load !== latestLoad.current) return;
        setInvoices(data);

        // Added to, not replaced: a filtered list holds only some of the periods.
        setPeriods((known) => [...new Set([...known, ...data.map((inv: Invoice) => inv.period)])].sort().reverse());
      }
    } catch (err) {
      console.error('Gagal memuat invoice:', err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, periodFilter, search]);

  // Load Customers for manual create
  const loadCustomers = useCallback(async () => {
    try {
      const res = await apiFetch('/api/customers');
      if (res.ok) {
        const data = await res.json();
        setCustomers(data.map((c: CustomerOption) => ({ id: c.id, name: c.name, pppoeUser: c.pppoeUser, package: c.package })));
      }
    } catch (err) {
      console.error('Gagal memuat data pelanggan:', err);
    }
  }, []);

  // Fetch tenant payment gateway details on mount
  useEffect(() => {
    async function checkTenantGateway() {
      try {
        const res = await apiFetch('/api/tenant/subscription');
        if (res.ok) {
          const data = await res.json();
          setPaymentGateway(data.paymentGateway || 'none');
          if (data.tenant) setIsp(data.tenant);
        }
      } catch (err) {
        console.error('Gagal memuat info gateway:', err);
      }
    }
    checkTenantGateway();
  }, []);

  // Dispatch payment link via WhatsApp
  const sendPaymentLinkViaWhatsApp = async () => {
    if (!selectedInvoice) return;
    setSendingPayLink(true);
    try {
      const customerPhone = selectedInvoice.customer.phone;
      if (!customerPhone) {
        alert(t('Pelanggan tidak memiliki nomor WhatsApp.'));
        return;
      }
      
      // The invoice page starts a new payment each time; a gateway's own link expires within a day.
      const payUrl = new URL(`/invoice/${selectedInvoice.id}`, window.location.origin).href;
      // It goes to the customer, so it is in the ISP's language, not the reader's.
      const vars = {
        name: selectedInvoice.customer.name,
        period: formatPeriod(selectedInvoice.period, ispLanguage),
        amount: formatMoney(selectedInvoice.totalAmount ?? selectedInvoice.amount, ispCurrency(), ispLanguage),
        url: payUrl,
      };
      const message = `${translate('📢 *LINK PEMBAYARAN ONLINE*', ispLanguage)}${isp.name ? ` *${isp.name.toUpperCase()}*` : ''}\n\n${translate('Halo Kak *{name}*,\n\nBerikut rincian tagihan internet Anda untuk periode *{period}* sebesar *{amount}*.\n\nSilakan bayar secara online melalui tautan berikut:\n\n🔗 *Tautan Pembayaran:* {url}\n\nSetelah pembayaran berhasil, layanan internet Anda aktif kembali secara otomatis.\n\nTerima kasih,', ispLanguage, vars)}\n*${isp.name || translate('Tim Billing', ispLanguage)}*`;
      
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'send_custom',
          phone: customerPhone,
          message: message
        })
      });
      const data = await res.json();
      if (data.success) {
        alert(t('Link pembayaran berhasil dikirim via WhatsApp!'));
      } else {
        alert(t(data.error || '') || t('Gagal mengirim pesan WhatsApp. Pastikan gateway terhubung.'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan jaringan.'));
    } finally {
      setSendingPayLink(false);
    }
  };

  // Record manual invoice payment (lunas)
  const submitPayment = async () => {
    if (!selectedInvoice) return;
    setActioningId(selectedInvoice.id);
    try {
      const res = await apiFetch('/api/invoices', {
        method: 'PUT',
        body: JSON.stringify({
          id: selectedInvoice.id,
          status: 'lunas',
          method: payForm.method,
          notes: payForm.notes || 'Pembayaran Lunas',
        }),
      });
      const data = await res.json();
      if (data.success) {
        setShowPayModal(false);
        alert(t('Pembayaran sukses dicatat! Status pelanggan otomatis diaktifkan kembali jika sebelumnya terisolir.'));
        loadInvoices();
      } else {
        alert(t(data.error || '') || t('Gagal mencatat pembayaran.'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan jaringan.'));
    } finally {
      setActioningId(null);
    }
  };

  // Generate Invoices
  const submitGenerate = async () => {
    setGenerating(true);
    try {
      const res = await apiFetch('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({
          action: 'generate',
          period: genForm.period,
          dueDate: genForm.dueDate,
          enableProrata: genForm.enableProrata,
          enableTax: genForm.enableTax,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setShowGenModal(false);
        alert(t(data.message || '') || t('Invoice berhasil di-generate.'));
        loadInvoices();
      } else {
        alert(t(data.error || '') || t('Gagal generate invoice.'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan jaringan.'));
    } finally {
      setGenerating(false);
    }
  };

  // Run Auto-Isolir Checker
  const runAutoIsolir = async () => {
    if (!confirm(t("Jalankan pemantauan jatuh tempo otomatis?\nSistem akan memindai seluruh tagihan terbit/jatuh tempo yang melewati tanggal hari ini, memblokir pelanggan, dan mengubah profil PPP MikroTik menjadi profile \"isolir\" secara real-time."))) return;
    setIsolating(true);
    try {
      const res = await apiFetch('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({ action: 'check-isolir' }),
      });
      const data = await res.json();
      if (data.success) {
        alert(t(data.message || '') || t('Pemindaian jatuh tempo selesai.'));
        loadInvoices();
      } else {
        alert(t(data.error || '') || t('Gagal memproses isolir otomatis.'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan jaringan.'));
    } finally {
      setIsolating(false);
    }
  };

  // Create Single manual Invoice
  // A second click would bill the customer twice.
  const [creating, setCreating] = useState(false);
  const submitAddInvoice = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const res = await apiFetch('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({ ...addForm, kind: addKind }),
      });
      const data = await res.json();
      if (data.success) {
        setShowAddModal(false);
        setAddForm(f => ({ ...f, kind: '' }));
        alert(t('Invoice manual berhasil dibuat.'));
        loadInvoices();
      } else {
        alert(t(data.error || '') || t('Gagal membuat invoice manual.'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan jaringan.'));
    } finally {
      setCreating(false);
    }
  };

  // Delete invoice
  const deleteInvoice = async (id: string) => {
    if (!confirm(t('Apakah Anda yakin ingin menghapus/membatalkan invoice ini?'))) return;
    try {
      const res = await apiFetch('/api/invoices', {
        method: 'DELETE',
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        loadInvoices();
      } else {
        const data = await res.json();
        alert(t(data.error || '') || t('Gagal menghapus tagihan.'));
      }
    } catch (err) {
      alert(t(errorMessage(err)) || t('Terjadi kesalahan jaringan.'));
    }
  };

  // KPI Calculations
  const stats = {
    totalRevenue: invoices.filter(i => i.status === 'lunas').reduce((sum, i) => sum + (i.totalAmount ?? i.amount), 0),
    totalUnpaid: invoices.filter(i => ['terbit', 'jatuh_tempo'].includes(i.status)).reduce((sum, i) => sum + (i.totalAmount ?? i.amount), 0),
    totalInvoiceCount: invoices.length,
    overdueCount: invoices.filter(i => i.status === 'jatuh_tempo' || (['terbit'].includes(i.status) && new Date(i.dueDate) < new Date())).length,
  };

  const reloadOnLoadInvoices = useEffectEvent(() => {
    loadInvoices();
  });
  useEffect(() => afterEffect(reloadOnLoadInvoices), [loadInvoices]);
  const reloadOnLoadCustomers = useEffectEvent(() => {
    loadCustomers();
    // Default period setup for generators
    const now = new Date();
    const current = periodOf(ispDate(now));
    const next = periodOf(addMonths(ispDate(now), 1));
    
    setGenForm(prev => ({
      ...prev,
      period: next,
      dueDate: `${next}-10`,
    }));

    setAddForm(prev => ({
      ...prev,
      period: current,
      dueDate: manualDueDate(now),
    }));
  });
  useEffect(() => afterEffect(reloadOnLoadCustomers), [loadCustomers]);

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* Header and Action toolbar */}
      <div className="toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t('Billing & Manajemen Tagihan')}</h2>
          <p className="text-sm text-muted page-intro" style={{ margin: '4px 0 0 0' }}>{t('Kelola invoice bulanan, pencatatan pembayaran manual, dan isolir otomatis pelanggan.')}</p>
        </div>
        
        <div className="page-actions" style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" onClick={runAutoIsolir} disabled={isolating} style={{ borderColor: 'rgba(239, 68, 68, 0.2)', color: 'var(--danger)' }}>
            {isolating ? t('🛡️ memproses...') : t('🛡️ Jalankan Auto-Isolir')}
          </button>
          <button className="btn btn-ghost" onClick={() => setShowGenModal(true)} style={{ color: 'var(--primary)', borderColor: 'rgba(99, 102, 241, 0.2)' }}>
            {t('⚡ Generate Tagihan Bulanan')}
          </button>
          <button className="btn btn-primary" onClick={() => setShowAddModal(true)}>
            {t('+ Tagihan Manual')}
          </button>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="bill-summary keep-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '20px' }}>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(16, 185, 129, 0.15)', color: 'var(--success)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>💰</div>
          <div>
            <div className="text-xs text-muted">{t('Pendapatan Terbayar')}</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--foreground)', marginTop: '2px' }}>{money(stats.totalRevenue)}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(245, 158, 11, 0.15)', color: 'var(--warning)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>⏳</div>
          <div>
            <div className="text-xs text-muted">{t('Total Tunggakan')}</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--foreground)', marginTop: '2px' }}>{money(stats.totalUnpaid)}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(239, 68, 68, 0.15)', color: 'var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>⚠️</div>
          <div>
            <div className="text-xs text-muted">{t('Tagihan Jatuh Tempo')}</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--foreground)', marginTop: '2px' }}>{t('{overdueCount} Tagihan', { overdueCount: stats.overdueCount })}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(99, 102, 241, 0.15)', color: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>📄</div>
          <div>
            <div className="text-xs text-muted">{t('Total Invoice')}</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--foreground)', marginTop: '2px' }}>{t('{totalInvoiceCount} Lembar', { totalInvoiceCount: stats.totalInvoiceCount })}</div>
          </div>
        </div>
      </div>

      {/* Main Table and Filter Toolbar */}
      <div className="card" style={{ padding: '0px', overflow: 'hidden' }}>
        <div style={{ padding: '20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          
          {/* Status Tabs */}
          <div className="chip-row" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {[
              { val: '', label: 'Semua' },
              { val: 'lunas', label: '🟢 Lunas' },
              { val: 'terbit', label: '🔵 Terbit' },
              { val: 'jatuh_tempo', label: '🔴 Jatuh Tempo' },
              { val: 'draft', label: '⚪ Draft' },
              { val: 'batal', label: '⚫ Batal' }
            ].map(tab => (
              <button
                key={tab.val}
                onClick={() => setStatusFilter(tab.val)}
                className={`btn btn-sm ${statusFilter === tab.val ? 'btn-primary' : 'btn-ghost'}`}
                style={{ fontSize: '12px', padding: '6px 12px' }}
              >
                {t(tab.label)}
              </button>
            ))}
          </div>

          {/* Search and Period Filter */}
          <div className="filter-row" style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              className="form-select"
              style={{ padding: '8px 12px', fontSize: '13px', minWidth: '130px' }}
              value={periodFilter}
              onChange={e => setPeriodFilter(e.target.value)}
            >
              <option value="">{t('Semua Periode')}</option>
              {periods.map(p => (
                <option key={p} value={p}>{formatPeriod(p, lang)}</option>
              ))}
            </select>
            <input
              className="form-input"
              style={{ width: '240px', padding: '8px 12px', fontSize: '13px' }}
              placeholder={t('Cari pelanggan atau no. invoice...')}
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* Invoice Table list */}
        {loading ? (
          <div className="text-center text-muted" style={{ padding: '80px' }}>{t('Memuat data tagihan...')}</div>
        ) : invoices.length === 0 ? (
          <div className="text-center text-muted" style={{ padding: '80px' }}>{t('Belum ada data tagihan ditemukan.')}</div>
        ) : (
          <div className="table-responsive">
            <table className="stack-table stack-bills" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('No. Invoice')}</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('Pelanggan')}</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('Periode')}</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('Jumlah')}</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('Status')}</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('Jatuh Tempo')}</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', textAlign: 'right' }}>{t('Aksi')}</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map(inv => {
                  const isOverdue = ['terbit', 'jatuh_tempo'].includes(inv.status) && new Date(inv.dueDate) < new Date();
                  return (
                    <tr key={inv.id} style={{ borderBottom: '1px solid var(--border)' }} className="hover-trigger">
                      <td className="cell-code" style={{ padding: '16px 20px' }}>
                        <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 'bold', fontSize: '12px', color: 'var(--text-muted)' }}>
                          {invoiceCode(inv.id)}
                        </span>
                      </td>
                      <td className="cell-title" style={{ padding: '16px 20px' }}>
                        <div>
                          <strong style={{ color: 'var(--foreground)' }}>{inv.customer.name}</strong>
                          <div className="text-xs text-muted" style={{ display: 'flex', gap: '8px', marginTop: '2px' }}>
                            <span>📞 {inv.customer.phone || '-'}</span>
                            <span>📡 {inv.customer.pppoeUser || '-'}</span>
                          </div>
                        </div>
                      </td>
                      <td className="cell-line" style={{ padding: '16px 20px' }}>
                        <span className="badge badge-info">{formatPeriod(inv.period, lang)}</span>
                      </td>
                      <td className="cell-main" style={{ padding: '16px 20px', fontWeight: 800, color: 'var(--foreground)' }}>
                        <div>
                          {money(inv.totalAmount ?? inv.amount)}
                          {((inv.totalAmount && inv.totalAmount !== inv.amount) || (inv.prorataFactor && inv.prorataFactor < 1)) && (
                            <div className="text-xs text-muted" style={{ fontWeight: 'normal', marginTop: '2px', lineHeight: '1.2' }}>
                              {billLines(inv, ispCurrency(), lang).map((line) => (
                                <span key={line.label} style={{ display: 'block', fontSize: '10px' }}>{line.label}: {line.text}</span>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="cell-badge" style={{ padding: '16px 20px' }}>
                        <span className={`badge badge-${
                          inv.status === 'lunas' ? 'online' : 
                          inv.status === 'terbit' ? 'warning' :
                          inv.status === 'jatuh_tempo' || isOverdue ? 'offline' : 'ghost'
                        }`}>
                          <span className="badge-dot" />
                          {isOverdue ? t('Jatuh Tempo') : t(STATUS_LABELS[inv.status] ?? inv.status).toUpperCase()}
                        </span>
                      </td>
                      <td className="cell-due" data-label={t('Jatuh Tempo')} style={{ padding: '16px 20px', color: isOverdue ? 'var(--danger)' : 'var(--text-muted)', fontSize: '13px', fontWeight: isOverdue ? 700 : 'normal' }}>
                        {formatDate(inv.dueDate, lang)}
                      </td>
                      <td className="cell-actions" style={{ padding: '16px 20px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                          {['terbit', 'jatuh_tempo'].includes(inv.status) && (
                            <button
                              className="btn btn-ghost btn-sm"
                              style={{ color: 'var(--success)', borderColor: 'rgba(16, 185, 129, 0.2)', fontSize: '11px', padding: '4px 8px' }}
                              onClick={() => {
                                setSelectedInvoice(inv);
                                setPayForm({ method: 'tunai', notes: '' });
                                setShowPayModal(true);
                              }}
                            >
                              {t('💳 Bayar')}
                            </button>
                          )}
                          <button
                            className="btn btn-ghost btn-sm"
                            style={{ fontSize: '11px', padding: '4px 8px' }}
                            onClick={() => {
                              setSelectedInvoice(inv);
                              setShowPrintModal(true);
                            }}
                          >
                            {t('🖨️ Cetak')}
                          </button>
                          {inv.cancellable && (
                            <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)', fontSize: '11px', padding: '4px 8px' }} onClick={() => setCancelling(inv)}>
                              {t('↩️ Batalkan Pembayaran')}
                            </button>
                          )}
                          {inv.status !== 'lunas' && (
                            <button
                              className="btn btn-ghost btn-sm btn-icon"
                              style={{ color: 'var(--danger)' }}
                              onClick={() => deleteInvoice(inv.id)}
                              title={t('Hapus Tagihan')}
                            >
                              🗑️
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {cancelling && <CancelPaymentDialog invoice={cancelling} onClose={() => setCancelling(null)} onDone={loadInvoices} />}

      {/* MODAL: RECORD PAYMENT */}
      {showPayModal && selectedInvoice && (
        <div className="modal-overlay" onClick={() => setShowPayModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '420px', width: '90%' }}>
            <div className="modal-header">
              <h3>{t('Registrasi Pembayaran')}</h3>
              <button className="modal-close" onClick={() => setShowPayModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ background: 'rgba(255,255,255,0.03)', padding: '12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', fontSize: '13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span className="text-muted">{t('Pelanggan:')}</span>
                  <strong>{selectedInvoice.customer.name}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span className="text-muted">{t('Periode Tagihan:')}</span>
                  <span>{formatPeriod(selectedInvoice.period, lang)}</span>
                </div>
                
                {/* Breakdown details */}
                <div style={{ borderTop: '1px dashed var(--border)', paddingTop: '6px', marginTop: '6px' }}>
                  {billLines(selectedInvoice, ispCurrency(), lang).map((line) => (
                    <div key={line.label} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <span className="text-muted">{line.label}:</span>
                      <span>{line.text}</span>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '14px', borderTop: '1px solid var(--border)', paddingTop: '6px', marginTop: '6px', color: 'var(--foreground)' }}>
                  <span>{t('Total Bayar:')}</span>
                  <span>{money(selectedInvoice.totalAmount ?? selectedInvoice.amount)}</span>
                </div>
              </div>

              {/* Payment Gateway Actions: Midtrans / Xendit */}
              {paymentGateway !== 'none' && (
                <div style={{ padding: '14px', borderRadius: 'var(--radius-md)', background: 'rgba(99, 102, 241, 0.08)', border: '1px solid rgba(99, 102, 241, 0.2)', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>{t('⚡ Gerbang Pembayaran Online ({paymentGateway})', { paymentGateway: paymentGateway.toUpperCase() })}</span>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <a
                        href={`/invoice/${selectedInvoice.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-ghost btn-sm"
                        style={{ flex: 1, textAlign: 'center', fontSize: '11px', color: 'var(--success)', borderColor: 'rgba(16, 185, 129, 0.2)' }}
                      >
                        {t('🌐 Buka Portal Bayar')}
                      </a>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ flex: 1, fontSize: '11px', color: 'var(--primary)', borderColor: 'rgba(99, 102, 241, 0.2)' }}
                        onClick={sendPaymentLinkViaWhatsApp}
                        disabled={sendingPayLink}
                      >
                        {sendingPayLink ? t('💬 Mengirim...') : t('💬 Kirim via WA')}
                      </button>
                    </div>
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)', textAlign: 'center' }}>
                      {t('Tautan ini tidak kedaluwarsa. Buka halaman bayar atau kirim langsung ke nomor WhatsApp pelanggan.')}
                    </span>
                  </div>
                </div>
              )}

              <div style={{ borderTop: '1px solid var(--border)', paddingTop: '14px', marginTop: '4px' }}>
                <span style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--text-muted)', display: 'block', marginBottom: '8px' }}>{t('✍️ Pencatatan Manual (Kasir/Tunai/Transfer)')}</span>
                
                <div className="form-group" style={{ marginBottom: '12px' }}>
                  <label className="form-label">{t('Metode Pembayaran')}</label>
                  <select
                    className="form-select"
                    value={payForm.method}
                    onChange={e => setPayForm({ ...payForm, method: e.target.value })}
                  >
                    <option value="tunai">{t('💵 Tunai / Cash')}</option>
                    <option value="transfer">{t('🏦 Transfer Bank')}</option>
                    <option value="qris">{t('📱 QRIS / E-Wallet')}</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">{t('Catatan')}</label>
                  <input
                    className="form-input"
                    value={payForm.notes}
                    onChange={e => setPayForm({ ...payForm, notes: e.target.value })}
                    placeholder={t('Keterangan opsional...')}
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setShowPayModal(false)}>{t('Batal')}</button>
              <button className="btn btn-primary" onClick={submitPayment} disabled={actioningId === selectedInvoice.id}>
                {actioningId === selectedInvoice.id ? t('Memproses...') : t('✓ Simpan Transaksi')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: GENERATE INVOICES */}
      {showGenModal && (
        <div className="modal-overlay" onClick={() => setShowGenModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '420px', width: '90%' }}>
            <div className="modal-header">
              <h3>{t('Generate Invoice Bulanan')}</h3>
              <button className="modal-close" onClick={() => setShowGenModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label">{t('Periode Tagihan *')}</label>
                <input
                  className="form-input"
                  type="month"
                  placeholder={t('Format: YYYY-MM (Contoh: 2026-06)')}
                  value={genForm.period}
                  onChange={e => setGenForm({ ...genForm, period: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">{t('Tanggal Jatuh Tempo *')}</label>
                <input
                  className="form-input"
                  type="date"
                  value={genForm.dueDate}
                  onChange={e => setGenForm({ ...genForm, dueDate: e.target.value })}
                />
              </div>

              {/* Toggles/Switches */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="checkbox"
                    id="genEnableProrata"
                    checked={genForm.enableProrata}
                    onChange={e => setGenForm({ ...genForm, enableProrata: e.target.checked })}
                    style={{ width: 16, height: 16, cursor: 'pointer' }}
                  />
                  <label htmlFor="genEnableProrata" className="text-sm font-semibold cursor-pointer select-none">{t('Hitung Biaya Prorata untuk Pelanggan Baru')}</label>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="checkbox"
                    id="genEnableTax"
                    checked={genForm.enableTax}
                    onChange={e => setGenForm({ ...genForm, enableTax: e.target.checked })}
                    style={{ width: 16, height: 16, cursor: 'pointer' }}
                  />
                  <label htmlFor="genEnableTax" className="text-sm font-semibold cursor-pointer select-none">{t('Kenakan PPN (Pajak Pertambahan Nilai)')}</label>
                </div>
              </div>

              <p className="text-xs text-muted" style={{ lineHeight: 1.5 }}>
                {t('⚡ Sistem Pintar: Ini akan men-generate invoice published (terbit) otomatis untuk semua pelanggan ISP dengan status **Aktif** maupun **Terisolir** yang belum memiliki tagihan di periode terpilih.')}
              </p>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setShowGenModal(false)}>{t('Batal')}</button>
              <button className="btn btn-primary" onClick={submitGenerate} disabled={generating || !genForm.period || !genForm.dueDate}>
                {generating ? t('Mengenerate...') : t('Generate Sekarang')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD MANUAL INVOICE */}
      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '460px', width: '90%' }}>
            <div className="modal-header">
              <h3>{t('Buat Tagihan Manual')}</h3>
              <button className="modal-close" onClick={() => setShowAddModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label">{t('Pelanggan *')}</label>
                <select
                  className="form-select"
                  value={addForm.customerId}
                  onChange={e => setAddForm({ ...addForm, customerId: e.target.value })}
                >
                  <option value="">{t('Pilih Pelanggan...')}</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.pppoeUser || t('No PPPoE')})
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Periode *')}</label>
                  <input
                    className="form-input"
                    type="month"
                    placeholder={t('Contoh: 2026-06')}
                    value={addForm.period}
                    onChange={e => setAddForm({ ...addForm, period: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Jumlah Tagihan ({moneySymbol}) *', { moneySymbol: moneySymbol() })}</label>
                  <MoneyInput
                    className="form-input"
                    placeholder={t('Contoh: 150000')}
                    value={addForm.amount}
                    onChange={amount => setAddForm({ ...addForm, amount })}
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Tanggal Jatuh Tempo *')}</label>
                  <input
                    className="form-input"
                    type="date"
                    value={addForm.dueDate}
                    onChange={e => setAddForm({ ...addForm, dueDate: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Status Tagihan')}</label>
                  <select
                    className="form-select"
                    value={addForm.status}
                    onChange={e => setAddForm({ ...addForm, status: e.target.value })}
                  >
                    <option value="draft">{t('Draft (Belum terbit)')}</option>
                    <option value="terbit">{t('Terbit (Published / Unpaid)')}</option>
                    <option value="lunas">{t('Lunas (Paid)')}</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="addKind">{t('Jenis Tagihan')}</label>
                <select
                  id="addKind"
                  className="form-select"
                  value={addKind}
                  onChange={e => setAddForm({ ...addForm, kind: e.target.value })}
                >
                  <option value="bulanan">{t('Bulanan (langganan periode ini)')}</option>
                  <option value="tambahan">{t('Tambahan (pemasangan, alat, dan lainnya)')}</option>
                </select>
                <span className="text-xs text-muted" style={{ display: 'block', marginTop: 4 }}>
                  {addKind === 'bulanan'
                    ? t('Menggantikan tagihan otomatis untuk periode ini.')
                    : t('Langganan periode ini tetap ditagih otomatis.')}
                </span>
              </div>

              {/* Toggles/Switches */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="checkbox"
                    id="addEnableProrata"
                    checked={addForm.enableProrata}
                    onChange={e => setAddForm({ ...addForm, enableProrata: e.target.checked })}
                    style={{ width: 16, height: 16, cursor: 'pointer' }}
                  />
                  <label htmlFor="addEnableProrata" className="text-sm font-semibold cursor-pointer select-none">{t('Hitung Biaya Prorata (Jika aktif di tengah bulan)')}</label>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="checkbox"
                    id="addEnableTax"
                    checked={addForm.enableTax}
                    onChange={e => setAddForm({ ...addForm, enableTax: e.target.checked })}
                    style={{ width: 16, height: 16, cursor: 'pointer' }}
                  />
                  <label htmlFor="addEnableTax" className="text-sm font-semibold cursor-pointer select-none">{t('Kenakan PPN (Pajak Pertambahan Nilai)')}</label>
                </div>
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setShowAddModal(false)}>{t('Batal')}</button>
              <button className="btn btn-primary" onClick={submitAddInvoice} disabled={creating || !addForm.customerId || !addForm.period || !addForm.amount || !addForm.dueDate}>
                {t('Buat Tagihan')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRINT RECEIPT */}
      {showPrintModal && selectedInvoice && (
        <div className="modal-overlay" onClick={() => setShowPrintModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '600px', width: '90%', padding: '0px', overflow: 'hidden' }}>
            <div className="modal-header" style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
              <h3>{t('Kwitansi Fisik / Print Preview')}</h3>
              <button className="modal-close" onClick={() => setShowPrintModal(false)}>✕</button>
            </div>
            <div className="modal-body print-area print-colors" style={{ padding: '40px', background: '#fff', color: '#1e293b', fontFamily: 'sans-serif' }}>
              
              {/* Receipt Template Structure */}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #cbd5e1', paddingBottom: '20px' }}>
                <div>
                  <h1 style={{ fontSize: '24px', margin: 0, fontWeight: 900, color: '#4f46e5' }}>{(isp.name || t('Kwitansi')).toUpperCase()}</h1>
                  <p style={{ margin: '4px 0 0 0', fontSize: '11px', color: '#64748b' }}>
                    {[isp.address, isp.phone].filter(Boolean).join(' • ')}
                  </p>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <h2 style={{ fontSize: '16px', margin: 0, fontWeight: 800 }}>{selectedInvoice.status === 'lunas' ? t('Kwitansi Pembayaran') : t('Tagihan (Belum Dibayar)')}</h2>
                  <span style={{ fontSize: '12px', fontFamily: 'monospace', color: '#64748b' }}>{t('No: {id}', { id: invoiceCode(selectedInvoice.id) })}
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', margin: '20px 0', fontSize: '12px' }}>
                <div>
                  <span style={{ color: '#64748b', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>{t('Ditagihkan Kepada:')}</span>
                  <div style={{ fontWeight: 'bold', fontSize: '13px', marginTop: '4px' }}>{selectedInvoice.customer.name}</div>
                  <div style={{ color: '#475569', marginTop: '2px' }}>{t('PPPoE User: {pppoeUser}', { pppoeUser: selectedInvoice.customer.pppoeUser || '-' })}</div>
                  <div style={{ color: '#475569' }}>{t('Telp: {phone}', { phone: selectedInvoice.customer.phone || '-' })}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ color: '#64748b', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>{t('Rincian Tagihan:')}</span>
                  <div style={{ marginTop: '4px' }}>{t('Periode:')}{' '}<strong>{formatPeriod(selectedInvoice.period, lang)}</strong></div>
                  <div>{t('Jatuh Tempo:')}{' '}<strong>{formatDate(selectedInvoice.dueDate)}</strong></div>
                  {selectedInvoice.status === 'lunas' && (
                    <div style={{ color: '#16a34a', fontWeight: 'bold', marginTop: '4px' }}>{t('Status: LUNAS ({paidDate})', { paidDate: selectedInvoice.paidDate ? formatDate(selectedInvoice.paidDate, lang) : '' })}</div>
                  )}
                </div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', margin: '30px 0' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #cbd5e1', textAlign: 'left', fontWeight: 'bold' }}>
                    <th style={{ padding: '8px 0', color: '#64748b' }}>{t('Layanan / Paket')}</th>
                    <th style={{ padding: '8px 0', color: '#64748b', textAlign: 'center' }}>{t('Durasi')}</th>
                    <th style={{ padding: '8px 0', color: '#64748b', textAlign: 'right' }}>{t('Total Harga')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '12px 0' }}>
                      {isExtraBill({ prorataNote: selectedInvoice.prorataNote ?? null }) ? <strong>{t(EXTRA_BILL_NOTE)}</strong> : (
                        <>
                          <strong>{selectedInvoice.customer.package.name}</strong>
                          {selectedInvoice.prorataNote && (
                            <div style={{ fontSize: '11px', color: '#4f46e5', marginTop: '2px' }}>
                              {t(selectedInvoice.prorataNote)}{isProrated(selectedInvoice) ? t(' (harga sebulan {amount})', { amount: money(selectedInvoice.amount) }) : ''}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td style={{ padding: '12px 0', textAlign: 'center' }}>
                      {isExtraBill({ prorataNote: selectedInvoice.prorataNote ?? null }) ? '-' : isProrated(selectedInvoice) ? t('Sebagian bulan') : t('1 Bulan')}
                    </td>
                    <td style={{ padding: '12px 0', textAlign: 'right', fontWeight: 'bold' }}>{billLines(selectedInvoice, ispCurrency(), lang)[0].text}</td>
                  </tr>
                  {billLines(selectedInvoice, ispCurrency(), lang).slice(1).map((line) => (
                    <tr key={line.label} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td colSpan={2} style={{ padding: '8px 0', textAlign: 'right', color: '#475569' }}>{line.label}:</td>
                      <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 'bold' }}>{line.text}</td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={2} style={{ padding: '12px 0', textAlign: 'right', fontWeight: 'bold', color: '#475569' }}>{selectedInvoice.status === 'lunas' ? t('Total Pembayaran') : t('Total Tagihan')}:</td>
                    <td style={{ padding: '12px 0', textAlign: 'right', fontWeight: 900, fontSize: '14px', color: '#4f46e5' }}>{money(selectedInvoice.totalAmount ?? selectedInvoice.amount)}</td>
                  </tr>
                </tbody>
              </table>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #e2e8f0', paddingTop: '20px', fontSize: '11px', color: '#64748b' }}>
                <div>
                  <p style={{ margin: 0 }}>{t('* Pembayaran dapat divalidasi langsung oleh sistem.')}</p>
                  <p style={{ margin: '2px 0 0 0' }}>{t('* Terima kasih telah berlangganan{name}!', { name: isp.name ? t(' di {name}', { name: isp.name }) : '' })}</p>
                </div>
                {selectedInvoice.status === 'lunas' && (
                <div style={{ textAlign: 'center' }}>
                  <div style={{ width: '60px', height: '60px', background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '4px', margin: '0 auto 6px auto', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px' }}>🛡️</div>
                  <span style={{ fontSize: '10px' }}>{t('E-Receipt Verified')}</span>
                </div>
                )}
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', padding: '16px 20px', borderTop: '1px solid var(--border)' }}>
              <button className="btn btn-ghost" onClick={() => setShowPrintModal(false)}>{t('Tutup')}</button>
              <button className="btn btn-primary" onClick={() => window.print()}>🖨️ {selectedInvoice.status === 'lunas' ? t('Cetak Kwitansi') : t('Cetak Tagihan')}</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
