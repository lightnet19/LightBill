'use client';

import { useState, useEffect } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { CheckCircle, Clock, AlertTriangle, Printer, ArrowLeft, Phone, MapPin, ExternalLink } from 'lucide-react';
import ThemeSwitcher from '@/components/ThemeSwitcher';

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
}

export default function PaymentSuccessPortal() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;

  const customerId = searchParams.get('customerId') || '';
  const invoiceIdsString = searchParams.get('invoiceIds') || '';
  const paidInvoiceIds = invoiceIdsString ? invoiceIdsString.split(',') : [];

  const [loading, setLoading] = useState(!!customerId);
  const [error, setError] = useState(customerId ? '' : 'ID Pelanggan tidak valid.');
  const [customer, setCustomer] = useState<CustomerInfo | null>(null);
  const [invoices, setInvoices] = useState<InvoiceInfo[]>([]);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!customerId) return;
    let stale = false;
    // The paid invoice IDs from the payment redirect prove access to this customer's bills.
    fetch(`/api/public/${tenantSlug}/invoices?customerId=${encodeURIComponent(customerId)}&invoiceIds=${encodeURIComponent(invoiceIdsString)}`)
      .then(async (res) => {
        const data = await res.json();
        if (stale) return;
        if (!res.ok) {
          setError(data.error || 'Gagal mengambil data tagihan.');
          return;
        }
        setCustomer(data.customer);
        setInvoices(data.invoices);
        setTenant(data.tenant);
      })
      .catch((err) => {
        console.error(err);
        if (!stale) setError('Terjadi kesalahan koneksi.');
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => { stale = true; };
  }, [tenantSlug, customerId, invoiceIdsString, refresh]);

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

  // Find paid invoices from the list based on query param
  const paidInvoices = invoices.filter(inv => paidInvoiceIds.includes(inv.id));
  
  // The gateway also sends customers here with the payment still pending. Only
  // the invoices themselves say whether the money has arrived.
  const isPaid = paidInvoices.length > 0 && paidInvoices.every(inv => inv.status === 'lunas');
  useEffect(() => {
    if (loading || error || isPaid) return;
    const timer = setTimeout(() => setRefresh(n => n + 1), 5000);
    return () => clearTimeout(timer);
  }, [loading, error, isPaid, refresh]);

  // Calculate total paid
  const totalPaid = paidInvoices.reduce((sum, inv) => sum + inv.totalAmount, 0);

  // Check if there are any remaining unpaid invoices (excluding skipped ones)
  const remainingUnpaid = invoices.filter(
    inv => inv.status !== 'lunas' && !inv.isSkipped && !paidInvoiceIds.includes(inv.id)
  );

  const hasRemaining = remainingUnpaid.length > 0;

  const handlePrint = () => {
    window.print();
  };

  const handleBack = () => {
    router.push(`/bayar/${tenantSlug}?customerId=${customerId}`);
  };

  if (loading) {
    return (
      <div className="login-page flex flex-col items-center justify-center">
        <div className="login-bg-effect">
          <div className="orb orb-1" />
          <div className="orb orb-2" />
        </div>
        <div className="text-center" style={{ zIndex: 1 }}>
          <div className="sidebar-brand-icon" style={{ width: '64px', height: '64px', fontSize: '24px', margin: '0 auto 16px', animation: 'spin 2s linear infinite' }}>
            ⚡
          </div>
          <p className="text-sm font-semibold">Memuat rincian kuitansi...</p>
        </div>
      </div>
    );
  }

  if (error || !customer || !tenant) {
    return (
      <div className="login-page flex flex-col items-center justify-center">
        <div className="login-bg-effect">
          <div className="orb orb-1" />
        </div>
        <div className="card text-center" style={{ width: '100%', maxWidth: '400px', zIndex: 1, background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)' }}>
          <AlertTriangle style={{ width: '48px', height: '48px', color: 'var(--danger)', margin: '0 auto 16px' }} />
          <h2 className="text-lg font-bold mb-8">Pencarian Gagal</h2>
          <p className="text-xs text-muted mb-20">{error || 'Data kuitansi pembayaran tidak dapat ditemukan.'}</p>
          <button className="btn btn-primary w-100" onClick={() => router.push(`/bayar/${tenantSlug}`)}>
            Kembali ke Pencarian
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="login-page" style={{ padding: '24px 16px', display: 'flex', flexDirection: 'column', justifyItems: 'center', minHeight: '100vh', overflowY: 'auto' }}>
      <div className="login-theme-wrapper no-print" style={{ alignSelf: 'flex-end', marginBottom: '24px' }}>
        <ThemeSwitcher />
      </div>

      <div className="login-bg-effect no-print">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="orb orb-3" />
      </div>

      <div className="animate-in" style={{ width: '100%', maxWidth: '560px', zIndex: 1 }}>
        {/* Success Icon Panel */}
        <div className="text-center mb-24 no-print">
          <div 
            style={{
              width: '80px',
              height: '80px',
              borderRadius: '50%',
              background: 'rgba(var(--clr-success), 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              boxShadow: '0 0 30px rgba(var(--clr-success), 0.3)'
            }}
          >
            {isPaid
              ? <CheckCircle style={{ width: '48px', height: '48px', color: 'var(--success)' }} />
              : <Clock style={{ width: '48px', height: '48px', color: 'var(--warning)' }} />}
          </div>
          <h1 className="text-2xl font-bold">{isPaid ? 'Pembayaran Diterima' : 'Menunggu Pembayaran'}</h1>
          <p className="text-xs text-muted mt-4">
            {isPaid
              ? 'Terima kasih! Pembayaran Anda telah diproses oleh sistem.'
              : 'Pembayaran belum kami terima. Selesaikan pembayaran sesuai instruksi; halaman ini diperbarui otomatis.'}
          </p>
        </div>

        {/* E-Receipt Card Container */}
        <div 
          className="card mb-20 receipt-print-container" 
          style={{ 
            background: 'var(--glass-bg)', 
            backdropFilter: 'blur(20px)', 
            border: '1px solid var(--glass-border)',
            padding: '24px'
          }}
        >
          {/* Receipt Header */}
          <div className="flex justify-between items-start mb-20 pb-16" style={{ borderBottom: '1px solid var(--glass-border)' }}>
            <div>
              <h2 className="text-base font-bold mb-4">{tenant.name}</h2>
              {tenant.address && (
                <p className="text-xxs text-muted flex items-center gap-4 mb-4">
                  <MapPin style={{ width: '10px', height: '10px' }} />
                  <span>{tenant.address}</span>
                </p>
              )}
              {tenant.phone && (
                <p className="text-xxs text-muted flex items-center gap-4">
                  <Phone style={{ width: '10px', height: '10px' }} />
                  <span>{tenant.phone}</span>
                </p>
              )}
            </div>
            <div className="text-right">
              {isPaid ? (
                <span className="badge badge-active mb-6" style={{ backgroundColor: 'rgba(var(--clr-success), 0.1)', color: 'var(--success)' }}>
                  KUITANSI LUNAS
                </span>
              ) : (
                <span className="badge badge-warning mb-6">BELUM LUNAS</span>
              )}
              <p className="text-xxs text-muted font-mono leading-none">
                TGL: {new Date().toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' })}
              </p>
            </div>
          </div>

          {/* Customer Metadata */}
          <div className="grid-2 mb-20 p-12 rounded-md" style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid var(--glass-border)' }}>
            <div>
              <span className="text-xxs text-muted block">{isPaid ? 'DIBAYAR OLEH' : 'PELANGGAN'}</span>
              <span className="font-bold text-xs block">{customer.name}</span>
              <span className="text-xxs text-muted font-mono">{customer.id}</span>
            </div>
            <div className="text-right">
              <span className="text-xxs text-muted block">PROFIL LAYANAN</span>
              <span className="font-bold text-xs block">{customer.packageName}</span>
              <span className="text-xxs text-muted font-semibold">{customer.packageSpeed}</span>
            </div>
          </div>

          {/* Paid Invoice List Table */}
          <div className="mb-20">
            <h3 className="text-xxs text-muted font-bold mb-8 uppercase tracking-wider">Item Pembayaran</h3>
            <div className="flex flex-col gap-6">
              {paidInvoices.length > 0 ? (
                paidInvoices.map(inv => (
                  <div key={inv.id} className="flex justify-between items-center py-6" style={{ borderBottom: '1px dashed var(--glass-border)' }}>
                    <div>
                      <span className="text-xs font-semibold">Tagihan Internet</span>
                      <span className="text-xxs text-muted block">Periode {formatPeriodIndonesian(inv.period)}</span>
                    </div>
                    <span className="font-semibold text-xs">Rp {inv.totalAmount.toLocaleString('id-ID')}</span>
                  </div>
                ))
              ) : (
                paidInvoiceIds.map((id, index) => (
                  <div key={id} className="flex justify-between items-center py-6" style={{ borderBottom: '1px dashed var(--glass-border)' }}>
                    <div>
                      <span className="text-xs font-semibold">Tagihan Internet</span>
                      <span className="text-xxs text-muted block">Invoice #{index + 1} ({id})</span>
                    </div>
                    <span className="font-semibold text-xs">Sedang Diperbarui...</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Financial Summary */}
          <div className="pt-12" style={{ borderTop: '1px solid var(--glass-border)' }}>
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold">{isPaid ? 'TOTAL BAYAR' : 'TOTAL TAGIHAN'}</span>
              <span className="text-base font-bold text-primary-clr">
                Rp {totalPaid > 0 ? totalPaid.toLocaleString('id-ID') : 'Memproses...'}
              </span>
            </div>
          </div>
        </div>

        {/* Next Unpaid Warning Banner */}
        {hasRemaining && (
          <div className="card mb-20 no-print" style={{ background: 'rgba(var(--clr-warning), 0.05)', border: '1px solid rgba(var(--clr-warning), 0.2)', padding: '16px' }}>
            <div className="flex items-start gap-12">
              <AlertTriangle className="text-warning flex-shrink-0" style={{ width: '20px', height: '20px', marginTop: '2px' }} />
              <div>
                <h4 className="text-xs font-bold text-warning mb-4">Tagihan Lain Menunggu Pembayaran</h4>
                <p className="text-xxs text-muted mb-12">
                  Anda masih memiliki tunggakan/tagihan pada bulan selanjutnya yang harus diselesaikan untuk menjaga status layanan tetap aktif.
                </p>
                <button 
                  className="btn btn-primary btn-sm flex items-center gap-6"
                  onClick={handleBack}
                >
                  <span>Bayar Tagihan Selanjutnya</span>
                  <ExternalLink style={{ width: '12px', height: '12px' }} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Actions Button Bar */}
        <div className="flex gap-10 no-print">
          <button className="btn btn-ghost flex-1" onClick={handleBack}>
            <ArrowLeft style={{ width: '16px', height: '16px' }} />
            <span>Pencarian Tagihan</span>
          </button>
          <button className="btn btn-primary flex-1 gap-8" onClick={handlePrint} disabled={!isPaid}>
            <Printer style={{ width: '16px', height: '16px' }} />
            <span>Cetak Kuitansi</span>
          </button>
        </div>
      </div>

      <style jsx global>{`
        @media print {
          body {
            background: #fff !important;
            color: #000 !important;
          }
          .no-print {
            display: none !important;
          }
          .receipt-print-container {
            background: #fff !important;
            border: none !important;
            color: #000 !important;
            box-shadow: none !important;
            padding: 0 !important;
            margin: 0 !important;
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
          }
          .receipt-print-container * {
            color: #000 !important;
          }
        }
      `}</style>
    </div>
  );
}
