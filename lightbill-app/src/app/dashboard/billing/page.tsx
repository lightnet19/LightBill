'use client';
import { useEffect, useState, useCallback, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, formatRupiah, formatDate, manualDueDate } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatPeriodIndonesian } from '@/lib/invoice-priority';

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
}

export default function BillingPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Payment Gateway states
  const [isp, setIsp] = useState<{ name: string; address: string | null; phone: string | null }>({ name: '', address: null, phone: null });
  const [paymentGateway, setPaymentGateway] = useState<'none' | 'midtrans' | 'xendit' | 'tripay' | 'duitku' | 'sumopod' | 'simulator'>('none');
  const [generatingPayLink, setGeneratingPayLink] = useState(false);
  const [sendingPayLink, setSendingPayLink] = useState(false);

  // Search & Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');

  // Modals
  const [showPayModal, setShowPayModal] = useState(false);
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
    enableProrata: false,
    enableTax: true,
  });

  // Action loaders
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [isolating, setIsolating] = useState(false);

  // Dynamic periods for select filter
  const [periods, setPeriods] = useState<string[]>([]);

  // Load Invoices
  const loadInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.append('status', statusFilter);
      if (periodFilter) params.append('period', periodFilter);
      if (search) params.append('search', search);

      const res = await apiFetch(`/api/invoices?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setInvoices(data);

        // Extract unique periods for filter options
        const uniquePeriods: string[] = Array.from(
          new Set(data.map((inv: Invoice) => inv.period))
        ) as string[];
        setPeriods(uniquePeriods.sort().reverse());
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
        setCustomers(data.map((c: CustomerOption) => ({ id: c.id, name: c.name, pppoeUser: c.pppoeUser })));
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

  // Generate Online Payment Link
  const generatePaymentLink = async () => {
    if (!selectedInvoice) return;
    setGeneratingPayLink(true);
    try {
      const res = await apiFetch('/api/payment/checkout', {
        method: 'POST',
        body: JSON.stringify({ invoiceId: selectedInvoice.id })
      });
      const data = await res.json();
      if (data.success) {
        // Update the selectedInvoice state with new payment info
        setSelectedInvoice(prev => prev ? { ...prev, paymentUrl: data.paymentUrl, paymentToken: data.token } : null);
        alert('Tautan pembayaran online berhasil di-generate!');
        loadInvoices();
      } else {
        alert(data.error || 'Gagal generate tautan pembayaran.');
      }
    } catch (err) {
      alert(errorMessage(err) || 'Terjadi kesalahan jaringan.');
    } finally {
      setGeneratingPayLink(false);
    }
  };

  // Dispatch payment link via WhatsApp
  const sendPaymentLinkViaWhatsApp = async () => {
    if (!selectedInvoice || !selectedInvoice.paymentUrl) return;
    setSendingPayLink(true);
    try {
      const customerPhone = selectedInvoice.customer.phone;
      if (!customerPhone) {
        alert('Pelanggan tidak memiliki nomor WhatsApp.');
        return;
      }
      
      // Invoice pages are stored as paths; a chat needs the whole address.
      const payUrl = new URL(selectedInvoice.paymentUrl, window.location.origin).href;
      const message = `📢 *LINK PEMBAYARAN ONLINE${isp.name ? ` ${isp.name.toUpperCase()}` : ''}*\n\nHalo Kak *${selectedInvoice.customer.name}*,\n\nBerikut adalah rincian tagihan internet Anda untuk periode *${formatPeriodIndonesian(selectedInvoice.period)}* sebesar *${formatRupiah(selectedInvoice.totalAmount ?? selectedInvoice.amount)}*.\n\nAnda dapat membayar secara instan menggunakan Virtual Account, QRIS, ShopeePay, OVO, atau DANA melalui tautan berikut:\n\n🔗 *Tautan Pembayaran:* ${payUrl}\n\nSetelah pembayaran berhasil, layanan internet Anda akan aktif kembali secara otomatis dalam 2 menit!\n\nTerima kasih,\n*${isp.name || 'Tim Billing'}*`;
      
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
        alert('Link pembayaran berhasil dikirim via WhatsApp!');
      } else {
        alert(data.error || 'Gagal mengirim pesan WhatsApp. Pastikan gateway terhubung.');
      }
    } catch (err) {
      alert(errorMessage(err) || 'Terjadi kesalahan jaringan.');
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
        alert('Pembayaran sukses dicatat! Status pelanggan otomatis diaktifkan kembali jika sebelumnya terisolir.');
        loadInvoices();
      } else {
        alert(data.error || 'Gagal mencatat pembayaran.');
      }
    } catch (err) {
      alert(errorMessage(err) || 'Terjadi kesalahan jaringan.');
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
        alert(data.message || 'Invoice berhasil di-generate.');
        loadInvoices();
      } else {
        alert(data.error || 'Gagal generate invoice.');
      }
    } catch (err) {
      alert(errorMessage(err) || 'Terjadi kesalahan jaringan.');
    } finally {
      setGenerating(false);
    }
  };

  // Run Auto-Isolir Checker
  const runAutoIsolir = async () => {
    if (!confirm('Jalankan pemantauan jatuh tempo otomatis?\nSistem akan memindai seluruh tagihan terbit/jatuh tempo yang melewati tanggal hari ini, memblokir pelanggan, dan mengubah profil PPP MikroTik menjadi profile "isolir" secara real-time.')) return;
    setIsolating(true);
    try {
      const res = await apiFetch('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({ action: 'check-isolir' }),
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'Pemindaian jatuh tempo selesai.');
        loadInvoices();
      } else {
        alert(data.error || 'Gagal memproses isolir otomatis.');
      }
    } catch (err) {
      alert(errorMessage(err) || 'Terjadi kesalahan jaringan.');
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
        body: JSON.stringify(addForm),
      });
      const data = await res.json();
      if (data.success) {
        setShowAddModal(false);
        alert('Invoice manual berhasil dibuat.');
        loadInvoices();
      } else {
        alert(data.error || 'Gagal membuat invoice manual.');
      }
    } catch (err) {
      alert(errorMessage(err) || 'Terjadi kesalahan jaringan.');
    } finally {
      setCreating(false);
    }
  };

  // Delete invoice
  const deleteInvoice = async (id: string) => {
    if (!confirm('Apakah Anda yakin ingin menghapus/membatalkan invoice ini?')) return;
    try {
      const res = await apiFetch('/api/invoices', {
        method: 'DELETE',
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        loadInvoices();
      } else {
        const data = await res.json();
        alert(data.error || 'Gagal menghapus tagihan.');
      }
    } catch (err) {
      alert(errorMessage(err) || 'Terjadi kesalahan jaringan.');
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
    const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const nextMonth = now.getMonth() === 11 ? 0 : now.getMonth() + 1;
    const nextYear = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
    const next = `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}`;
    
    setGenForm(prev => ({
      ...prev,
      period: next,
      dueDate: `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-10`,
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
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>Billing & Manajemen Tagihan</h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>Kelola invoice bulanan, pencatatan pembayaran manual, dan isolir otomatis pelanggan.</p>
        </div>
        
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" onClick={runAutoIsolir} disabled={isolating} style={{ borderColor: 'rgba(239, 68, 68, 0.2)', color: 'var(--danger)' }}>
            {isolating ? '🛡️ memproses...' : '🛡️ Jalankan Auto-Isolir'}
          </button>
          <button className="btn btn-ghost" onClick={() => setShowGenModal(true)} style={{ color: 'var(--primary)', borderColor: 'rgba(99, 102, 241, 0.2)' }}>
            ⚡ Generate Tagihan Bulanan
          </button>
          <button className="btn btn-primary" onClick={() => setShowAddModal(true)}>
            + Tagihan Manual
          </button>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '20px' }}>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(16, 185, 129, 0.15)', color: 'var(--success)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>💰</div>
          <div>
            <div className="text-xs text-muted">Pendapatan Terbayar</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--foreground)', marginTop: '2px' }}>{formatRupiah(stats.totalRevenue)}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(245, 158, 11, 0.15)', color: 'var(--warning)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>⏳</div>
          <div>
            <div className="text-xs text-muted">Total Tunggakan</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--foreground)', marginTop: '2px' }}>{formatRupiah(stats.totalUnpaid)}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(239, 68, 68, 0.15)', color: 'var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>⚠️</div>
          <div>
            <div className="text-xs text-muted">Tagihan Jatuh Tempo</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--foreground)', marginTop: '2px' }}>{stats.overdueCount} Tagihan</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(99, 102, 241, 0.15)', color: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>📄</div>
          <div>
            <div className="text-xs text-muted">Total Invoice</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--foreground)', marginTop: '2px' }}>{stats.totalInvoiceCount} Lembar</div>
          </div>
        </div>
      </div>

      {/* Main Table and Filter Toolbar */}
      <div className="card" style={{ padding: '0px', overflow: 'hidden' }}>
        <div style={{ padding: '20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          
          {/* Status Tabs */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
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
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search and Period Filter */}
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              className="form-select"
              style={{ padding: '8px 12px', fontSize: '13px', minWidth: '130px' }}
              value={periodFilter}
              onChange={e => setPeriodFilter(e.target.value)}
            >
              <option value="">Semua Periode</option>
              {periods.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            <input
              className="form-input"
              style={{ width: '240px', padding: '8px 12px', fontSize: '13px' }}
              placeholder="Cari Pelanggan..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* Invoice Table list */}
        {loading ? (
          <div className="text-center text-muted" style={{ padding: '80px' }}>Memuat data tagihan...</div>
        ) : invoices.length === 0 ? (
          <div className="text-center text-muted" style={{ padding: '80px' }}>Belum ada data tagihan ditemukan.</div>
        ) : (
          <div className="table-responsive">
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>No. Invoice</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>Pelanggan</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>Periode</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>Jumlah</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>Status</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>Jatuh Tempo</th>
                  <th style={{ padding: '16px 20px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', textAlign: 'right' }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map(inv => {
                  const isOverdue = ['terbit', 'jatuh_tempo'].includes(inv.status) && new Date(inv.dueDate) < new Date();
                  return (
                    <tr key={inv.id} style={{ borderBottom: '1px solid var(--border)' }} className="hover-trigger">
                      <td style={{ padding: '16px 20px' }}>
                        <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 'bold', fontSize: '12px', color: 'var(--text-muted)' }}>
                          LNB-{inv.id.substring(inv.id.length - 6).toUpperCase()}
                        </span>
                      </td>
                      <td style={{ padding: '16px 20px' }}>
                        <div>
                          <strong style={{ color: 'var(--foreground)' }}>{inv.customer.name}</strong>
                          <div className="text-xs text-muted" style={{ display: 'flex', gap: '8px', marginTop: '2px' }}>
                            <span>📞 {inv.customer.phone || '-'}</span>
                            <span>📡 {inv.customer.pppoeUser || '-'}</span>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '16px 20px' }}>
                        <span className="badge badge-info">{inv.period}</span>
                      </td>
                      <td style={{ padding: '16px 20px', fontWeight: 800, color: 'var(--foreground)' }}>
                        <div>
                          {formatRupiah(inv.totalAmount ?? inv.amount)}
                          {((inv.totalAmount && inv.totalAmount !== inv.amount) || (inv.prorataFactor && inv.prorataFactor < 1)) && (
                            <div className="text-xs text-muted" style={{ fontWeight: 'normal', marginTop: '2px', lineHeight: '1.2' }}>
                              {inv.prorataFactor && inv.prorataFactor < 1 && (
                                <span style={{ color: '#ef4444', display: 'block', fontSize: '10px' }}>Prorata ({Math.round(inv.prorataFactor * 100)}%)</span>
                              )}
                              {inv.taxAmount ? (
                                <span style={{ display: 'block', fontSize: '10px' }}>PPN ({inv.taxRate}%): +{formatRupiah(inv.taxAmount)}</span>
                              ) : null}
                              {inv.adminFee ? (
                                <span style={{ display: 'block', fontSize: '10px' }}>Admin: +{formatRupiah(inv.adminFee)}</span>
                              ) : null}
                            </div>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '16px 20px' }}>
                        <span className={`badge badge-${
                          inv.status === 'lunas' ? 'online' : 
                          inv.status === 'terbit' ? 'warning' :
                          inv.status === 'jatuh_tempo' || isOverdue ? 'offline' : 'ghost'
                        }`}>
                          <span className="badge-dot" />
                          {isOverdue ? 'Jatuh Tempo' : inv.status.toUpperCase()}
                        </span>
                      </td>
                      <td style={{ padding: '16px 20px', color: isOverdue ? 'var(--danger)' : 'var(--text-muted)', fontSize: '13px', fontWeight: isOverdue ? 700 : 'normal' }}>
                        {formatDate(inv.dueDate)}
                      </td>
                      <td style={{ padding: '16px 20px', textAlign: 'right' }}>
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
                              💳 Bayar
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
                            🖨️ Cetak
                          </button>
                          {inv.status !== 'lunas' && (
                            <button
                              className="btn btn-ghost btn-sm btn-icon"
                              style={{ color: 'var(--danger)' }}
                              onClick={() => deleteInvoice(inv.id)}
                              title="Hapus Tagihan"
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

      {/* MODAL: RECORD PAYMENT */}
      {showPayModal && selectedInvoice && (
        <div className="modal-overlay" onClick={() => setShowPayModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '420px', width: '90%' }}>
            <div className="modal-header">
              <h3>Registrasi Pembayaran</h3>
              <button className="modal-close" onClick={() => setShowPayModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ background: 'rgba(255,255,255,0.03)', padding: '12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', fontSize: '13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span className="text-muted">Pelanggan:</span>
                  <strong>{selectedInvoice.customer.name}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span className="text-muted">Periode Tagihan:</span>
                  <span>{selectedInvoice.period}</span>
                </div>
                
                {/* Breakdown details */}
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', borderTop: '1px dashed var(--border)', paddingTop: '6px', marginTop: '6px' }}>
                  <span className="text-muted">Biaya Paket:</span>
                  <span>{formatRupiah(selectedInvoice.amount)}</span>
                </div>
                {selectedInvoice.prorataFactor && selectedInvoice.prorataFactor < 1 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span className="text-muted">Prorata ({Math.round(selectedInvoice.prorataFactor * 100)}%):</span>
                    <span>{formatRupiah(selectedInvoice.baseAmount ?? selectedInvoice.amount)}</span>
                  </div>
                )}
                {selectedInvoice.taxAmount ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span className="text-muted">PPN ({selectedInvoice.taxRate}%):</span>
                    <span>+{formatRupiah(selectedInvoice.taxAmount)}</span>
                  </div>
                ) : null}
                {selectedInvoice.adminFee ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span className="text-muted">Biaya Admin:</span>
                    <span>+{formatRupiah(selectedInvoice.adminFee)}</span>
                  </div>
                ) : null}

                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '14px', borderTop: '1px solid var(--border)', paddingTop: '6px', marginTop: '6px', color: 'var(--foreground)' }}>
                  <span>Total Bayar:</span>
                  <span>{formatRupiah(selectedInvoice.totalAmount ?? selectedInvoice.amount)}</span>
                </div>
              </div>

              {/* Payment Gateway Actions: Midtrans / Xendit */}
              {paymentGateway !== 'none' && (
                <div style={{ padding: '14px', borderRadius: 'var(--radius-md)', background: 'rgba(99, 102, 241, 0.08)', border: '1px solid rgba(99, 102, 241, 0.2)', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>⚡ Gerbang Pembayaran Online ({paymentGateway.toUpperCase()})</span>
                  
                  {!selectedInvoice.paymentUrl ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ background: 'var(--primary)', color: '#fff', fontSize: '12px' }}
                      onClick={generatePaymentLink}
                      disabled={generatingPayLink}
                    >
                      {generatingPayLink ? '⏳ Membuat Tautan...' : '🔗 Buat Tautan & QRIS Pembayaran'}
                    </button>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <a
                          href={selectedInvoice.paymentUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-ghost btn-sm"
                          style={{ flex: 1, textAlign: 'center', fontSize: '11px', color: 'var(--success)', borderColor: 'rgba(16, 185, 129, 0.2)' }}
                        >
                          🌐 Buka Portal Bayar
                        </a>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ flex: 1, fontSize: '11px', color: 'var(--primary)', borderColor: 'rgba(99, 102, 241, 0.2)' }}
                          onClick={sendPaymentLinkViaWhatsApp}
                          disabled={sendingPayLink}
                        >
                          {sendingPayLink ? '💬 Mengirim...' : '💬 Kirim via WA'}
                        </button>
                      </div>
                      <span style={{ fontSize: '10px', color: 'var(--text-muted)', textAlign: 'center' }}>
                        Tautan bayar online telah aktif. Klik portal bayar atau kirim langsung ke nomor WhatsApp pelanggan.
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div style={{ borderTop: '1px solid var(--border)', paddingTop: '14px', marginTop: '4px' }}>
                <span style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--text-muted)', display: 'block', marginBottom: '8px' }}>✍️ Pencatatan Manual (Kasir/Tunai/Transfer)</span>
                
                <div className="form-group" style={{ marginBottom: '12px' }}>
                  <label className="form-label">Metode Pembayaran</label>
                  <select
                    className="form-select"
                    value={payForm.method}
                    onChange={e => setPayForm({ ...payForm, method: e.target.value })}
                  >
                    <option value="tunai">💵 Tunai / Cash</option>
                    <option value="transfer">🏦 Transfer Bank</option>
                    <option value="qris">📱 QRIS / E-Wallet</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Catatan</label>
                  <input
                    className="form-input"
                    value={payForm.notes}
                    onChange={e => setPayForm({ ...payForm, notes: e.target.value })}
                    placeholder="Keterangan opsional..."
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setShowPayModal(false)}>Batal</button>
              <button className="btn btn-primary" onClick={submitPayment} disabled={actioningId === selectedInvoice.id}>
                {actioningId === selectedInvoice.id ? 'Memproses...' : '✓ Simpan Transaksi'}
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
              <h3>Generate Invoice Bulanan</h3>
              <button className="modal-close" onClick={() => setShowGenModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label">Periode Tagihan *</label>
                <input
                  className="form-input"
                  type="month"
                  placeholder="Format: YYYY-MM (Contoh: 2026-06)"
                  value={genForm.period}
                  onChange={e => setGenForm({ ...genForm, period: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Tanggal Jatuh Tempo *</label>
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
                  <label htmlFor="genEnableProrata" className="text-sm font-semibold cursor-pointer select-none">Hitung Biaya Prorata untuk Pelanggan Baru</label>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="checkbox"
                    id="genEnableTax"
                    checked={genForm.enableTax}
                    onChange={e => setGenForm({ ...genForm, enableTax: e.target.checked })}
                    style={{ width: 16, height: 16, cursor: 'pointer' }}
                  />
                  <label htmlFor="genEnableTax" className="text-sm font-semibold cursor-pointer select-none">Kenakan PPN (Pajak Pertambahan Nilai)</label>
                </div>
              </div>

              <p className="text-xs text-muted" style={{ lineHeight: 1.5 }}>
                ⚡ **Sistem Pintar**: Ini akan men-generate invoice published (terbit) otomatis untuk semua pelanggan ISP dengan status **Aktif** maupun **Terisolir** yang belum memiliki tagihan di periode terpilih.
              </p>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setShowGenModal(false)}>Batal</button>
              <button className="btn btn-primary" onClick={submitGenerate} disabled={generating || !genForm.period || !genForm.dueDate}>
                {generating ? 'Mengenerate...' : 'Generate Sekarang'}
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
              <h3>Buat Tagihan Manual</h3>
              <button className="modal-close" onClick={() => setShowAddModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label">Pelanggan *</label>
                <select
                  className="form-select"
                  value={addForm.customerId}
                  onChange={e => setAddForm({ ...addForm, customerId: e.target.value })}
                >
                  <option value="">Pilih Pelanggan...</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.pppoeUser || 'No PPPoE'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Periode *</label>
                  <input
                    className="form-input"
                    type="month"
                    placeholder="Contoh: 2026-06"
                    value={addForm.period}
                    onChange={e => setAddForm({ ...addForm, period: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Jumlah Tagihan (Rp) *</label>
                  <input
                    className="form-input"
                    type="number"
                    placeholder="Contoh: 150000"
                    value={addForm.amount}
                    onChange={e => setAddForm({ ...addForm, amount: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Tanggal Jatuh Tempo *</label>
                  <input
                    className="form-input"
                    type="date"
                    value={addForm.dueDate}
                    onChange={e => setAddForm({ ...addForm, dueDate: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Status Tagihan</label>
                  <select
                    className="form-select"
                    value={addForm.status}
                    onChange={e => setAddForm({ ...addForm, status: e.target.value })}
                  >
                    <option value="draft">Draft (Belum terbit)</option>
                    <option value="terbit">Terbit (Published / Unpaid)</option>
                    <option value="lunas">Lunas (Paid)</option>
                  </select>
                </div>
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
                  <label htmlFor="addEnableProrata" className="text-sm font-semibold cursor-pointer select-none">Hitung Biaya Prorata (Jika aktif di tengah bulan)</label>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="checkbox"
                    id="addEnableTax"
                    checked={addForm.enableTax}
                    onChange={e => setAddForm({ ...addForm, enableTax: e.target.checked })}
                    style={{ width: 16, height: 16, cursor: 'pointer' }}
                  />
                  <label htmlFor="addEnableTax" className="text-sm font-semibold cursor-pointer select-none">Kenakan PPN (Pajak Pertambahan Nilai)</label>
                </div>
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setShowAddModal(false)}>Batal</button>
              <button className="btn btn-primary" onClick={submitAddInvoice} disabled={creating || !addForm.customerId || !addForm.period || !addForm.amount || !addForm.dueDate}>
                Buat Tagihan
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
              <h3>Kwitansi Fisik / Print Preview</h3>
              <button className="modal-close" onClick={() => setShowPrintModal(false)}>✕</button>
            </div>
            <div className="modal-body print-area" style={{ padding: '40px', background: '#fff', color: '#1e293b', fontFamily: 'sans-serif' }}>
              
              {/* Receipt Template Structure */}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #cbd5e1', paddingBottom: '20px' }}>
                <div>
                  <h1 style={{ fontSize: '24px', margin: 0, fontWeight: 900, color: '#4f46e5' }}>{(isp.name || 'Kwitansi').toUpperCase()}</h1>
                  <p style={{ margin: '4px 0 0 0', fontSize: '11px', color: '#64748b' }}>
                    {[isp.address, isp.phone].filter(Boolean).join(' • ')}
                  </p>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <h2 style={{ fontSize: '16px', margin: 0, fontWeight: 800 }}>Kwitansi Pembayaran</h2>
                  <span style={{ fontSize: '12px', fontFamily: 'monospace', color: '#64748b' }}>
                    No: LNB-{selectedInvoice.id.substring(selectedInvoice.id.length - 8).toUpperCase()}
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', margin: '20px 0', fontSize: '12px' }}>
                <div>
                  <span style={{ color: '#64748b', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>Ditagihkan Kepada:</span>
                  <div style={{ fontWeight: 'bold', fontSize: '13px', marginTop: '4px' }}>{selectedInvoice.customer.name}</div>
                  <div style={{ color: '#475569', marginTop: '2px' }}>PPPoE User: {selectedInvoice.customer.pppoeUser || '-'}</div>
                  <div style={{ color: '#475569' }}>Telp: {selectedInvoice.customer.phone || '-'}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ color: '#64748b', fontSize: '10px', textTransform: 'uppercase', fontWeight: 600 }}>Rincian Tagihan:</span>
                  <div style={{ marginTop: '4px' }}>Periode: <strong>{selectedInvoice.period}</strong></div>
                  <div>Jatuh Tempo: <strong>{formatDate(selectedInvoice.dueDate)}</strong></div>
                  {selectedInvoice.status === 'lunas' && (
                    <div style={{ color: '#16a34a', fontWeight: 'bold', marginTop: '4px' }}>
                      Status: LUNAS ({selectedInvoice.paidDate ? formatDate(selectedInvoice.paidDate) : ''})
                    </div>
                  )}
                </div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', margin: '30px 0' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #cbd5e1', textAlign: 'left', fontWeight: 'bold' }}>
                    <th style={{ padding: '8px 0', color: '#64748b' }}>Layanan / Paket</th>
                    <th style={{ padding: '8px 0', color: '#64748b', textAlign: 'center' }}>Durasi</th>
                    <th style={{ padding: '8px 0', color: '#64748b', textAlign: 'right' }}>Total Harga</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '12px 0' }}>
                      <strong>{selectedInvoice.customer.package.name}</strong>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>Profil MikroTik: {selectedInvoice.customer.package.profileName}</div>
                      {selectedInvoice.prorataNote && (
                        <div style={{ fontSize: '11px', color: '#4f46e5', marginTop: '2px' }}>💡 {selectedInvoice.prorataNote}</div>
                      )}
                    </td>
                    <td style={{ padding: '12px 0', textAlign: 'center' }}>1 Bulan</td>
                    <td style={{ padding: '12px 0', textAlign: 'right', fontWeight: 'bold' }}>{formatRupiah(selectedInvoice.amount)}</td>
                  </tr>
                  {selectedInvoice.prorataFactor && selectedInvoice.prorataFactor < 1 ? (
                    <tr style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td colSpan={2} style={{ padding: '8px 0', textAlign: 'right', color: '#475569' }}>Biaya Prorata:</td>
                      <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 'bold' }}>{formatRupiah(selectedInvoice.baseAmount ?? selectedInvoice.amount)}</td>
                    </tr>
                  ) : null}
                  {selectedInvoice.taxAmount ? (
                    <tr style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td colSpan={2} style={{ padding: '8px 0', textAlign: 'right', color: '#475569' }}>PPN ({selectedInvoice.taxRate}%):</td>
                      <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 'bold' }}>+{formatRupiah(selectedInvoice.taxAmount)}</td>
                    </tr>
                  ) : null}
                  {selectedInvoice.adminFee ? (
                    <tr style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td colSpan={2} style={{ padding: '8px 0', textAlign: 'right', color: '#475569' }}>Biaya Admin:</td>
                      <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 'bold' }}>+{formatRupiah(selectedInvoice.adminFee)}</td>
                    </tr>
                  ) : null}
                  <tr>
                    <td colSpan={2} style={{ padding: '12px 0', textAlign: 'right', fontWeight: 'bold', color: '#475569' }}>Total Pembayaran:</td>
                    <td style={{ padding: '12px 0', textAlign: 'right', fontWeight: 900, fontSize: '14px', color: '#4f46e5' }}>{formatRupiah(selectedInvoice.totalAmount ?? selectedInvoice.amount)}</td>
                  </tr>
                </tbody>
              </table>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #e2e8f0', paddingTop: '20px', fontSize: '11px', color: '#64748b' }}>
                <div>
                  <p style={{ margin: 0 }}>* Pembayaran dapat divalidasi langsung oleh sistem.</p>
                  <p style={{ margin: '2px 0 0 0' }}>* Terima kasih telah berlangganan{isp.name ? ` di ${isp.name}` : ''}!</p>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ width: '60px', height: '60px', background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '4px', margin: '0 auto 6px auto', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px' }}>🛡️</div>
                  <span style={{ fontSize: '10px' }}>E-Receipt Verified</span>
                </div>
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', padding: '16px 20px', borderTop: '1px solid var(--border)' }}>
              <button className="btn btn-ghost" onClick={() => setShowPrintModal(false)}>Tutup</button>
              <button className="btn btn-primary" onClick={() => window.print()}>🖨️ Cetak Kwitansi</button>
            </div>
          </div>
        </div>
      )}

      {/* Global Print Styling to hide everything else on standard browser print command */}
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          .print-area, .print-area * {
            visibility: visible;
          }
          .print-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            height: auto;
            background: #white !important;
            color: #000 !important;
          }
        }
      `}</style>

    </div>
  );
}
