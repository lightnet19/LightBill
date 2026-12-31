'use client';

import { useState } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { Search, CreditCard, AlertCircle, CheckCircle, Wifi, User } from 'lucide-react';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import { setIspZone, zoned } from '@/lib/isp-zone';

interface CustomerInfo {
  id: string;
  name: string;
  status: string;
  suspendType: string | null;
  packageName: string;
  packagePrice: number;
  packageSpeed: string;
}

interface InvoiceInfo {
  id: string;
  period: string;
  amount: number;
  totalAmount: number;
  status: string;
  dueDate: string;
  isPayable: boolean;
  isSkipped: boolean;
  lockedReason: string | null;
}

interface TenantInfo {
  name: string;
  slug: string;
  logo: string | null;
  phone: string | null;
  address: string | null;
  paymentGateway: string;
  midtransClientKey: string | null;
  midtransIsProduction: boolean;
  enablePPN: boolean;
  ppnRate: number;
  ppnType: string;
  enableAdminFee: boolean;
  adminFeeType: string;
  adminFeeValue: number;
}

interface MidtransSnap {
  pay(token: string, callbacks: {
    onSuccess?: () => void;
    onPending?: () => void;
    onError?: (result: unknown) => void;
    onClose?: () => void;
  }): void;
}
type MidtransWindow = Window & { snap?: MidtransSnap };

export default function PublicBillingPortal() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;

  // Prefill the identifier from links (e.g. after a cancelled payment); the
  // customer still confirms with the last 4 digits of their phone number.
  const [customerId, setCustomerId] = useState(() => searchParams.get('customerId') || searchParams.get('id') || '');
  const [phone4, setPhone4] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [customer, setCustomer] = useState<CustomerInfo | null>(null);
  const [invoices, setInvoices] = useState<InvoiceInfo[]>([]);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [checkoutLoading, setCheckoutLoading] = useState(false);

  // Load Midtrans script if needed
  const loadMidtransScript = (clientKey: string, isProduction: boolean) => {
    const scriptId = 'midtrans-snap-script';
    if (document.getElementById(scriptId)) return;

    const script = document.createElement('script');
    script.id = scriptId;
    script.src = isProduction
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js';
    script.setAttribute('data-client-key', clientKey);
    document.body.appendChild(script);
  };

  const fetchBillingData = async (targetId: string, lastDigits: string) => {
    if (!targetId.trim() || lastDigits.length !== 4) return;
    setLoading(true);
    setError('');
    setCustomer(null);
    setInvoices([]);
    setSelectedInvoiceIds([]);

    try {
      const res = await fetch(`/api/public/${tenantSlug}/invoices?customerId=${encodeURIComponent(targetId)}&phone4=${encodeURIComponent(lastDigits)}`);
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Gagal mencari tagihan pelanggan.');
        setLoading(false);
        return;
      }

      setIspZone(data.tenant?.timezone);
      setCustomer(data.customer);
      setInvoices(data.invoices);
      setTenant(data.tenant);

      // Pre-select the first payable unpaid invoice if any
      const payableUnpaid = data.invoices.filter(
        (inv: InvoiceInfo) => inv.status !== 'lunas' && inv.isPayable
      );
      if (payableUnpaid.length > 0) {
        setSelectedInvoiceIds([payableUnpaid[0].id]);
      }

      // If midtrans client key exists, load it
      if (data.tenant.paymentGateway === 'midtrans' && data.tenant.midtransClientKey) {
        loadMidtransScript(data.tenant.midtransClientKey, data.tenant.midtransIsProduction);
      }
    } catch (err) {
      setError('Terjadi kesalahan koneksi.');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (phone4.length !== 4) {
      setError('Masukkan 4 digit terakhir nomor HP/WhatsApp yang terdaftar.');
      return;
    }
    fetchBillingData(customerId, phone4);
  };

  const formatPeriodIndonesian = (period: string): string => {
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
  };

  const handleToggleInvoice = (invId: string) => {
    const payableInvoices = invoices.filter(inv => inv.status !== 'lunas' && !inv.isSkipped);
    const targetIndex = payableInvoices.findIndex(inv => inv.id === invId);
    if (targetIndex === -1) return;

    const isCurrentlySelected = selectedInvoiceIds.includes(invId);
    let newSelectedIds = [...selectedInvoiceIds];

    if (isCurrentlySelected) {
      // Deselect target and all after it
      const idsToDeselect = payableInvoices.slice(targetIndex).map(inv => inv.id);
      newSelectedIds = newSelectedIds.filter(id => !idsToDeselect.includes(id));
    } else {
      // Select target and all before it
      const idsToSelect = payableInvoices.slice(0, targetIndex + 1).map(inv => inv.id);
      idsToSelect.forEach(id => {
        if (!newSelectedIds.includes(id)) {
          newSelectedIds.push(id);
        }
      });
    }
    setSelectedInvoiceIds(newSelectedIds);
  };

  const calculateTotal = () => {
    return invoices
      .filter(inv => selectedInvoiceIds.includes(inv.id))
      .reduce((sum, inv) => sum + inv.totalAmount, 0);
  };

  const handleCheckout = async () => {
    if (selectedInvoiceIds.length === 0 || !customer || !tenant) return;

    if (['simulator', 'tripay', 'duitku', 'sumopod'].includes(tenant.paymentGateway)) {
      // The invoice page charges the oldest N bills; open it on the oldest.
      const oldest = invoices.filter(inv => selectedInvoiceIds.includes(inv.id)).sort((a, b) => a.period.localeCompare(b.period))[0];
      router.push(`/invoice/${oldest.id}${selectedInvoiceIds.length > 1 ? `?bills=${selectedInvoiceIds.length}` : ''}`);
      return;
    }

    setCheckoutLoading(true);
    setError('');

    try {
      const res = await fetch(`/api/public/${tenantSlug}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: customer.id,
          invoiceIds: selectedInvoiceIds,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Proses checkout gagal.');
        setCheckoutLoading(false);
        return;
      }

      if (data.gateway === 'midtrans') {
        const snap = (window as MidtransWindow).snap;
        if (snap) {
          snap.pay(data.token, {
            onSuccess: () => {
              router.push(`/bayar/${tenantSlug}/sukses?customerId=${customer.id}&invoiceIds=${selectedInvoiceIds.join(',')}`);
            },
            onPending: () => {
              router.push(`/bayar/${tenantSlug}/sukses?customerId=${customer.id}&invoiceIds=${selectedInvoiceIds.join(',')}`);
            },
            onError: (result: unknown) => {
              console.error(result);
              setError('Pembayaran Midtrans gagal atau dibatalkan.');
              setCheckoutLoading(false);
            },
            onClose: () => {
              setCheckoutLoading(false);
            }
          });
        } else {
          // Fallback to redirect URL
          window.location.href = data.paymentUrl;
        }
      } else if (data.paymentUrl) {
        // Xendit hosted page, or the invoice page for Tripay/Duitku/simulator.
        window.location.href = data.paymentUrl;
      }
    } catch (err) {
      console.error(err);
      setError('Terjadi kesalahan koneksi saat melakukan checkout.');
      setCheckoutLoading(false);
    }
  };

  const getStatusBadgeClass = (status: string, suspendType: string | null) => {
    if (status === 'isolir') {
      return suspendType === 'sementara' ? 'badge-warning' : 'badge-isolir';
    }
    if (status === 'active') return 'badge-active';
    return 'badge-nonaktif';
  };

  const getStatusLabel = (status: string, suspendType: string | null) => {
    if (status === 'isolir') {
      return suspendType === 'sementara' ? 'Berhenti Sementara' : 'Terisolir';
    }
    if (status === 'active') return 'Aktif';
    return 'Nonaktif';
  };

  return (
    <div className="login-page" style={{ padding: '24px 16px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', minHeight: '100vh', overflowY: 'auto' }}>
      <div className="login-theme-wrapper" style={{ alignSelf: 'flex-end', marginBottom: '24px' }}>
        <ThemeSwitcher />
      </div>

      <div className="login-bg-effect">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="orb orb-3" />
      </div>

      <div style={{ width: '100%', maxWidth: '640px', zIndex: 1, marginBottom: '80px' }}>
        {/* Portal Header Card */}
        <div className="card mb-5" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)' }}>
          <div className="flex items-center gap-3 mb-4">
            <div className="sidebar-brand-icon" style={{ width: '48px', height: '48px', fontSize: '18px' }}>
              ⚡
            </div>
            <div>
              <h1 className="text-lg font-bold mb-0">{tenant?.name || 'Portal Pembayaran'}</h1>
              <p className="text-xs text-muted">Aplikasi Pembayaran Tagihan Internet Mandiri</p>
            </div>
          </div>

          <form onSubmit={handleSearch} className="flex gap-2">
            <div style={{ flex: 1, position: 'relative' }}>
              <Search style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', width: '16px', height: '16px', color: 'var(--text-muted)' }} />
              <input
                className="form-input"
                style={{ paddingLeft: '38px', height: '42px' }}
                placeholder="Masukkan ID Pelanggan atau PPPoE Username"
                value={customerId}
                onChange={e => setCustomerId(e.target.value)}
                required
                disabled={loading}
              />
            </div>
            <input
              className="form-input"
              style={{ width: '120px', height: '42px', textAlign: 'center', letterSpacing: '2px' }}
              placeholder="4 digit HP"
              aria-label="4 digit terakhir nomor HP terdaftar"
              inputMode="numeric"
              maxLength={4}
              value={phone4}
              onChange={e => setPhone4(e.target.value.replace(/\D/g, '').slice(0, 4))}
              required
              disabled={loading}
            />
            <button className="btn btn-primary" type="submit" disabled={loading} style={{ height: '42px', padding: '0 20px' }}>
              {loading ? 'Mencari...' : 'Cari'}
            </button>
          </form>

          <div className="mt-4 text-center" style={{ borderTop: '1px solid var(--glass-border)', paddingTop: '12px' }}>
            <span className="text-xs text-muted">Pelanggan Baru? </span>
            <a 
              href={`/daftar/${tenantSlug}`} 
              className="text-xs font-semibold text-primary hover:underline"
            >
              Daftar Pasang Baru Internet Disini &rarr;
            </a>
          </div>

          {error && (
            <div className="login-error mt-3 mb-0 flex items-start gap-2" style={{ margin: '12px 0 0 0' }}>
              <AlertCircle className="shrink-0" style={{ width: '16px', height: '16px', marginTop: '2px' }} />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Customer & Invoice Details */}
        {customer && (
          <div className="animate-in">
            {/* Customer Profile Card */}
            <div className="card mb-4" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)' }}>
              <div className="flex justify-between items-start mb-4">
                <div>
                  <span className={`badge ${getStatusBadgeClass(customer.status, customer.suspendType)} mb-1.5`}>
                    <span className="badge-dot" />
                    {getStatusLabel(customer.status, customer.suspendType)}
                  </span>
                  <h2 className="text-xl font-bold">{customer.name}</h2>
                  <p className="text-xs text-muted font-mono">{customer.id}</p>
                </div>
                <div className="text-right">
                  <span className="text-xs text-muted block">Paket Layanan</span>
                  <span className="font-bold text-primary">{customer.packageName}</span>
                  <span className="text-xs text-muted block">{customer.packageSpeed}</span>
                </div>
              </div>

              <div className="grid-2 mt-3 pt-3" style={{ borderTop: '1px solid var(--glass-border)' }}>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <Wifi style={{ width: '14px', height: '14px' }} />
                  <span>Koneksi PPPoE Aktif</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted justify-end">
                  <User style={{ width: '14px', height: '14px' }} />
                  <span>ISP Partner Terverifikasi</span>
                </div>
              </div>
            </div>

            {/* Invoices Card */}
            <div className="card" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)', padding: '16px' }}>
              <h3 className="text-sm font-bold mb-3 flex items-center gap-1.5">
                <CreditCard style={{ width: '16px', height: '16px', color: 'var(--primary)' }} />
                <span>Rincian Tagihan Belum Terbayar</span>
              </h3>

              {invoices.filter(inv => inv.status !== 'lunas').length === 0 ? (
                <div className="text-center py-6 text-muted">
                  <CheckCircle style={{ width: '48px', height: '48px', color: 'var(--success)', margin: '0 auto 12px', opacity: 0.8 }} />
                  <p className="font-semibold text-success">Layanan Bersih dari Tunggakan</p>
                  <p className="text-xs">Semua tagihan Anda telah terbayar lunas. Terima kasih!</p>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {invoices.map((inv) => {
                    const isLunas = inv.status === 'lunas';
                    const isSelected = selectedInvoiceIds.includes(inv.id);
                    // Choosing a month also chooses the older ones, so none is locked.
                    const canSelect = !isLunas && !inv.isSkipped;

                    return (
                      <div
                        key={inv.id}
                        onClick={() => canSelect && handleToggleInvoice(inv.id)}
                        className={`flex items-start gap-3 p-3 rounded-md transition-all ${
                          isLunas
                            ? 'bg-opacity-10 bg-success border border-success border-opacity-20'
                            : inv.isSkipped
                            ? 'bg-opacity-5 bg-warning border border-dashed border-warning border-opacity-30 opacity-70'
                            : !canSelect
                            ? 'bg-opacity-5 bg-danger border border-dashed border-danger border-opacity-20 opacity-60'
                            : isSelected
                            ? 'bg-opacity-20 bg-primary border border-primary'
                            : 'bg-opacity-5 bg-white border border-glass-border hover:border-active'
                        }`}
                        style={{
                          cursor: canSelect ? 'pointer' : 'not-allowed',
                          backgroundColor: isLunas 
                            ? 'rgba(var(--clr-success), 0.05)' 
                            : inv.isSkipped
                            ? 'rgba(var(--clr-warning), 0.05)'
                            : !canSelect
                            ? 'rgba(var(--clr-danger), 0.02)'
                            : isSelected
                            ? 'rgba(var(--clr-primary), 0.1)'
                            : 'rgba(255, 255, 255, 0.02)',
                        }}
                      >
                        {/* Checkbox / Icon */}
                        <div className="pt-0.5 shrink-0">
                          {isLunas ? (
                            <CheckCircle style={{ width: '18px', height: '18px', color: 'var(--success)' }} />
                          ) : inv.isSkipped ? (
                            <div className="w-4.5 h-4.5 rounded bg-warning-bg flex items-center justify-center" style={{ width: '18px', height: '18px' }}>
                              <span style={{ fontSize: '10px', color: 'var(--warning)', fontWeight: 'bold' }}>S</span>
                            </div>
                          ) : (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {}} // Handled by outer click
                              disabled={!canSelect}
                              className="form-checkbox"
                              style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                            />
                          )}
                        </div>

                        {/* Invoice Info */}
                        <div className="flex-1 min-width-0">
                          <div className="flex justify-between items-start">
                            <div>
                              <p className="font-semibold text-xs leading-none mb-1">
                                Periode {formatPeriodIndonesian(inv.period)}
                              </p>
                              <span className="text-xxs text-muted block">
                                Jatuh Tempo: {new Date(inv.dueDate).toLocaleDateString('id-ID', zoned({ day: 'numeric', month: 'short', year: 'numeric' }))}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="font-bold text-xs">
                                Rp {inv.totalAmount.toLocaleString('id-ID')}
                              </span>
                            </div>
                          </div>

                          {/* Extra Status / Warnings */}
                          {inv.isSkipped && (
                            <div className="mt-1.5 text-xxs text-warning flex items-center gap-1">
                              <AlertCircle style={{ width: '10px', height: '10px' }} />
                              <span>Ditangguhkan (Berhenti Sementara) — Tidak ditagihkan</span>
                            </div>
                          )}

                          {!inv.isPayable && canSelect && !isSelected && (
                            <div className="mt-1.5 text-xxs text-muted flex items-center gap-1">
                              <AlertCircle style={{ width: '10px', height: '10px' }} />
                              <span>Bulan sebelumnya ikut dibayar bila bulan ini dipilih</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Bottom Bar */}
      {selectedInvoiceIds.length > 0 && customer && (
        <div
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            background: 'var(--glass-bg)',
            backdropFilter: 'blur(20px)',
            borderTop: '1px solid var(--glass-border)',
            padding: '12px 16px',
            zIndex: 100,
            display: 'flex',
            justifyContent: 'center',
            boxShadow: '0 -10px 30px rgba(0,0,0,0.3)',
          }}
        >
          <div className="flex justify-between items-center w-full" style={{ width: '100%', maxWidth: '640px' }}>
            <div>
              <p className="text-xxs text-muted leading-none mb-1">
                Total ({selectedInvoiceIds.length} Tagihan) Terpilih
              </p>
              <p className="text-lg font-bold text-primary leading-none">
                Rp {calculateTotal().toLocaleString('id-ID')}
              </p>
            </div>
            <button
              className="btn btn-primary flex items-center gap-2"
              onClick={handleCheckout}
              disabled={checkoutLoading}
              style={{ padding: '10px 24px' }}
            >
              {checkoutLoading ? (
                'Memproses...'
              ) : (
                <>
                  <CreditCard style={{ width: '16px', height: '16px' }} />
                  <span>Bayar Sekarang</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
