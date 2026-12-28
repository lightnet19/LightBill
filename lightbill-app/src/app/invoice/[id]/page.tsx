'use client';

import { useState, useEffect, useRef, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { 
  CreditCard, 
  Clock, 
  Copy, 
  Check, 
  ShieldCheck,
} from 'lucide-react';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import { formatPeriodIndonesian } from '@/lib/invoice-priority';

interface InvoiceDetails {
  id: string;
  period: string;
  amount: number;
  taxRate: number | null;
  taxAmount: number | null;
  adminFee: number | null;
  totalAmount: number;
  status: string;
  dueDate: string;
  paidDate: string | null;
}

interface CustomerDetails {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  email: string | null;
  status: string;
}

interface TenantDetails {
  id: string;
  name: string;
  slug: string;
  paymentGateway: string;
  chargeFeeToCustomer: boolean;
  midtransClientKey: string | null;
  midtransIsProduction: boolean;
}

interface TransactionDetails {
  id: string;
  externalRef: string;
  amount: number;
  fee: number;
  netAmount: number;
  paymentChannel: string;
  paymentName: string;
  paymentCode: string | null;
  qrUrl: string | null;
  instructions: { intro: string | null; steps: { text: string; strong?: boolean }[][] } | null;
  status: string;
  expiredAt: string | null;
}

export default function InvoicePaymentPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  
  const invoiceId = params.id as string;
  const initialRef = searchParams.get('ref') || '';
  // Months paid in advance, chosen in the customer portal.
  const advanceMonths = Number(searchParams.get('advance')) || 0;
  // Several unpaid months chosen on the pay page.
  const billCount = Number(searchParams.get('bills')) || 1;
  // Back from a hosted payment page; the webhook may still be on its way.
  const returned = searchParams.get('kembali') === '1';
  const selection = advanceMonths > 0 ? `advance=${advanceMonths}` : billCount > 1 ? `bills=${billCount}` : '';

  const [loading, setLoading] = useState(true);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  
  const [invoice, setInvoice] = useState<InvoiceDetails | null>(null);
  const [customer, setCustomer] = useState<CustomerDetails | null>(null);
  const [tenant, setTenant] = useState<TenantDetails | null>(null);
  const [combined, setCombined] = useState<{ count: number; total: number } | null>(null);
  const [transaction, setTransaction] = useState<TransactionDetails | null>(null);
  
  const [selectedChannel, setSelectedChannel] = useState('');
  const [timeLeft, setTimeLeft] = useState('');
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Play success sound using Web Audio API
  const playSuccessBeep = () => {
    try {
      const audioCtx = new (window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext!)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
      osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.15); // A5
      
      gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.4);
      
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      
      osc.start();
      osc.stop(audioCtx.currentTime + 0.4);
    } catch (e) {
      console.warn('Could not play sound:', e);
    }
  };

  const loadData = async (refVal = initialRef) => {
    try {
      const query = new URLSearchParams(selection);
      if (refVal) query.set('ref', refVal);
      const res = await fetch(`/api/public/invoice/${invoiceId}?${query}`);
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Gagal memuat invoice.');
        setLoading(false);
        return;
      }

      setInvoice(data.invoice);
      setCustomer(data.customer);
      setTenant(data.tenant);
      setCombined(data.combined);
      // An older code for this bill alone must not stand in for the months just chosen.
      setTransaction(selection && !refVal ? null : data.transaction);
      
      // If the invoice is already paid or the transaction is paid, clear polling
      if (data.invoice.status === 'lunas' || (data.transaction && data.transaction.status === 'paid')) {
        if (pollIntervalRef.current) {
          clearInterval(pollIntervalRef.current);
          pollIntervalRef.current = null;
        }
      }
    } catch (err) {
      console.error(err);
      setError('Kesalahan jaringan.');
    } finally {
      setLoading(false);
    }
  };

  // Start polling when transaction is pending
  useEffect(() => {
    if (transaction && transaction.status === 'pending' && !pollIntervalRef.current) {
      pollIntervalRef.current = setInterval(async () => {
        try {
          const res = await fetch(`/api/public/invoice/${invoiceId}?ref=${transaction.externalRef}`);
          const data = await res.json();
          if (res.ok) {
            if (data.invoice.status === 'lunas' || (data.transaction && data.transaction.status === 'paid')) {
              playSuccessBeep();
              setInvoice(data.invoice);
              setTransaction(data.transaction);
              if (pollIntervalRef.current) {
                clearInterval(pollIntervalRef.current);
                pollIntervalRef.current = null;
              }
            } else {
              setTransaction(data.transaction);
            }
          }
        } catch (e) {
          console.error('Polling error:', e);
        }
      }, 5000);
    }

    if (!transaction || transaction.status !== 'pending') {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    }
  }, [transaction, invoiceId]);

  useEffect(() => {
    if (!returned || invoice?.status === 'lunas') return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/public/invoice/${invoiceId}`).catch(() => null);
      const data = res?.ok ? await res.json() : null;
      if (data?.invoice.status === 'lunas') setInvoice(data.invoice);
    }, 5000);
    // Give up after ten minutes; reloading the page starts again.
    const stop = setTimeout(() => clearInterval(timer), 10 * 60 * 1000);
    return () => { clearInterval(timer); clearTimeout(stop); };
  }, [returned, invoice?.status, invoiceId]);

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCheckout = async (channel: string) => {
    setCheckoutLoading(true);
    setError('');
    try {
      // Paying ahead creates bills for coming months, so it needs the portal login.
      const res = advanceMonths > 0
        ? await fetch('/api/client/payment/checkout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('lnb_client_token') || ''}` },
            body: JSON.stringify({ invoiceId, paymentChannel: channel, advanceMonths })
          })
        : await fetch(`/api/public/invoice/${invoiceId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paymentChannel: channel, bills: billCount })
          });
      const data = await res.json();
      
      if (!res.ok) {
        setError(data.error || 'Proses checkout gagal.');
        setCheckoutLoading(false);
        return;
      }

      if (data.paymentUrl) {
        // If it's a redirect-based gateway (like midtrans/xendit), redirect.
        // Else it will reload this page with the new ref.
        if (['midtrans', 'xendit', 'sumopod'].includes(tenant?.paymentGateway ?? '')) {
          window.location.href = data.paymentUrl;
        } else {
          router.replace(`/invoice/${invoiceId}?ref=${data.token}${selection ? `&${selection}` : ''}`);
          loadData(data.token);
        }
      }
    } catch (err) {
      console.error(err);
      setError('Terjadi kesalahan jaringan.');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleCancelPayment = () => {
    router.replace(`/invoice/${invoiceId}${selection ? `?${selection}` : ''}`);
    setTransaction(null);
  };

  const getChannelsForGateway = (gateway: string) => {
    switch (gateway) {
      case 'simulator':
        return [
          { id: 'simulator_va', name: 'Simulator BNI Virtual Account', desc: 'Mock Virtual Account Bank BNI' },
          { id: 'simulator_qris', name: 'Simulator QRIS Instan', desc: 'Mock Pembayaran QRIS / E-Wallet' }
        ];
      case 'sumopod':
        return [{ id: 'QRIS', name: 'QRIS', desc: 'Scan dengan m-banking atau e-wallet apa pun' }];
      case 'tripay':
        return [
          { id: 'BCAVA', name: 'BCA Virtual Account', desc: 'Transfer otomatis Bank BCA' },
          { id: 'MANDIRIVA', name: 'Mandiri Virtual Account', desc: 'Transfer otomatis Bank Mandiri' },
          { id: 'BNIVA', name: 'BNI Virtual Account', desc: 'Transfer otomatis Bank BNI' },
          { id: 'BRIVA', name: 'BRI Virtual Account', desc: 'Transfer otomatis Bank BRI' },
          { id: 'PERMATAVA', name: 'Permata Virtual Account', desc: 'Transfer otomatis Bank Permata' },
          { id: 'QRIS2', name: 'QRIS Real-Time', desc: 'Bayar instan GoPay, OVO, Dana, LinkAja' }
        ];
      case 'duitku':
        return [
          { id: 'BC', name: 'BCA Virtual Account', desc: 'Transfer otomatis Bank BCA' },
          { id: 'M2', name: 'Mandiri Virtual Account', desc: 'Transfer otomatis Bank Mandiri' },
          { id: 'I1', name: 'BNI Virtual Account', desc: 'Transfer otomatis Bank BNI' },
          { id: 'BR', name: 'BRI Virtual Account', desc: 'Transfer otomatis Bank BRI' },
          { id: 'LQ', name: 'QRIS Real-Time', desc: 'Scan instan dengan E-Wallet Anda' }
        ];
      default:
        return [];
    }
  };

  const reloadOnInvoiceId = useEffectEvent(() => {
    loadData();

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  });
  useEffect(() => {
    let cleanup: void | (() => void);
    const cancel = afterEffect(() => { cleanup = reloadOnInvoiceId(); });
    return () => { cancel(); cleanup?.(); };
  }, [invoiceId]);
  const reloadOnTransaction = useEffectEvent(() => {
    if (!transaction?.expiredAt || transaction.status !== 'pending') {
      setTimeLeft('');
      return;
    }

    const timer = setInterval(() => {
      const expiry = new Date(transaction.expiredAt!).getTime();
      const now = new Date().getTime();
      const diff = expiry - now;

      if (diff <= 0) {
        setTimeLeft('Expired');
        clearInterval(timer);
        loadData(); // reload status
      } else {
        const hours = Math.floor(diff / (1000 * 60 * 60));
        const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((diff % (1000 * 60)) / 1000);
        
        const pad = (n: number) => n.toString().padStart(2, '0');
        setTimeLeft(`${pad(hours)}:${pad(minutes)}:${pad(seconds)}`);
      }
    }, 1000);

    return () => clearInterval(timer);
  });
  useEffect(() => {
    let cleanup: void | (() => void);
    const cancel = afterEffect(() => { cleanup = reloadOnTransaction(); });
    return () => { cancel(); cleanup?.(); };
  }, [transaction]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen" style={{ background: 'var(--bg-body)', gap: '16px' }}>
        <div className="spinner spinner-lg" />
        <p className="text-muted" style={{ fontWeight: 600 }}>Memuat Detail Tagihan...</p>
      </div>
    );
  }

  const isLunas = invoice?.status === 'lunas' || transaction?.status === 'paid';

  return (
    <div className="login-page" style={{ padding: '24px 16px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', minHeight: '100vh', overflowY: 'auto' }}>
      <div className="login-theme-wrapper" style={{ alignSelf: 'flex-end', marginBottom: '24px', display: 'flex', gap: '12px' }}>
        <ThemeSwitcher />
      </div>

      <div className="login-bg-effect">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="orb orb-3" />
      </div>

      <div style={{ width: '100%', maxWidth: '560px', zIndex: 1, margin: '0 auto 60px' }}>
        {/* SUCCESS STATE */}
        {isLunas ? (
          <div className="card text-center animate-in p-32 space-y-20" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)' }}>
            <div className="icon-box-success" style={{ width: '80px', height: '80px', margin: '0 auto', fontSize: '32px' }}>
              🎉
            </div>
            
            <div>
              <h1 className="text-2xl font-bold text-success mb-6">Pembayaran Berhasil!</h1>
              <p className="text-sm text-muted">Layanan Internet Anda telah diaktifkan secara otomatis.</p>
            </div>

            <div className="divider" style={{ borderStyle: 'dashed' }} />

            <div className="space-y-8 text-left text-xs bg-dark p-16 rounded-lg font-mono">
              <div className="flex justify-between">
                <span className="text-muted">No. Invoice:</span>
                <span className="font-bold">INV-{invoice?.id.slice(0, 8).toUpperCase()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Pelanggan:</span>
                <span className="font-bold">{customer?.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Periode:</span>
                <span className="font-bold">{invoice ? formatPeriodIndonesian(invoice.period) : '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Total Bayar:</span>
                <span className="font-bold text-success">Rp {(transaction?.status === 'paid' ? transaction.netAmount : invoice?.totalAmount ?? invoice?.amount ?? 0).toLocaleString('id-ID')}</span>
              </div>
            </div>

            <div className="note-panel flex gap-8 items-start text-xs text-left" style={{ background: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.1)' }}>
              <ShieldCheck className="text-success flex-shrink-0" style={{ width: '16px', height: '16px' }} />
              <div className="space-y-4">
                <p className="font-semibold text-secondary">Aktivasi Selesai</p>
                <p className="text-muted">Router MikroTik telah memperbarui status PPPoE Anda. Anda bisa langsung menggunakan kembali internet Anda.</p>
              </div>
            </div>

            <button 
              className="btn btn-primary w-full py-12"
              onClick={() => router.replace('/client/dashboard')}
            >
              Kembali Ke Dashboard
            </button>
          </div>
        ) : transaction && transaction.status === 'pending' ? (
          /* PENDING / WAITING FOR PAYMENT STATE */
          <div className="space-y-16 animate-in">
            {/* Header / Countdown */}
            <div className="card" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)' }}>
              <div className="flex justify-between items-center">
                <div>
                  <span className="text-xs text-muted block">Total Pembayaran</span>
                  <h2 className="text-2xl font-black text-primary-clr">
                    Rp {transaction.netAmount.toLocaleString('id-ID')}
                  </h2>
                </div>
                <div className="text-right">
                  <span className="text-xs text-danger block font-bold flex items-center gap-4 justify-end">
                    <Clock size={12} /> Sisa Waktu
                  </span>
                  <span className="font-mono text-lg font-black text-danger">{timeLeft || '--:--:--'}</span>
                </div>
              </div>
            </div>

            {/* Payment instructions */}
            <div className="card space-y-16" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)' }}>
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="font-bold text-lg">{transaction.paymentName}</h3>
                  <p className="text-xs text-muted">Silakan selesaikan pembayaran sesuai instruksi di bawah ini.</p>
                </div>
                <span className="badge badge-warning flex items-center gap-4">
                  <span className="badge-dot" style={{ backgroundColor: 'var(--warning)' }} />
                  Pending
                </span>
              </div>

              {/* Render QRIS Code */}
              {transaction.qrUrl ? (
                <div className="text-center space-y-12">
                  <div className="bg-white p-16 rounded-xl inline-block border" style={{ boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- data: URL QR generated by the server */}
                    <img 
                      src={transaction.qrUrl}
                      alt="QR Code Pembayaran" 
                      style={{ width: '220px', height: '220px' }}
                    />
                  </div>
                  <p className="text-xs text-muted">Scan QR Code di atas menggunakan aplikasi E-Wallet (GoPay, OVO, Dana, LinkAja) atau Mobile Banking Anda.</p>
                </div>
              ) : (
                /* Render VA (Virtual Account) */
                <div className="space-y-12 bg-dark p-16 rounded-lg">
                  <div>
                    <span className="text-xxs text-muted block uppercase tracking-wider">Nomor Virtual Account</span>
                    <div className="flex items-center justify-between gap-12 mt-4">
                      <span className="font-mono text-lg font-black text-secondary letter-spacing-1">
                        {transaction.paymentCode || transaction.externalRef}
                      </span>
                      <button 
                        onClick={() => handleCopy(transaction.paymentCode || transaction.externalRef)}
                        className="btn btn-ghost btn-icon btn-sm"
                        style={{ height: '32px', width: '32px' }}
                      >
                        {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Instructions list */}
              {transaction.instructions && (
                <div className="space-y-8">
                  <h4 className="text-xs font-bold text-secondary uppercase tracking-wider">Petunjuk Pembayaran</h4>
                  <div className="text-xs text-muted space-y-6 list-styled">
                    {transaction.instructions.intro && <p>{transaction.instructions.intro}</p>}
                    <ol>
                      {transaction.instructions.steps.map((step, i) => (
                        <li key={i}>
                          {step.map((seg, j) => (seg.strong ? <strong key={j}>{seg.text}</strong> : <span key={j}>{seg.text}</span>))}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              )}

              <div className="divider" style={{ borderStyle: 'dashed' }} />

              <div className="flex gap-8">
                <button 
                  className="btn btn-ghost flex-1 py-12"
                  onClick={handleCancelPayment}
                >
                  Ganti Metode
                </button>
                <div className="flex-1 flex items-center justify-center gap-6 text-xs text-muted">
                  <div className="spinner spinner-xs" />
                  <span>Mengecek status pembayaran...</span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* CHOOSE PAYMENT GATEWAY METHOD STATE */
          <div className="space-y-16 animate-in">
            {/* Invoice Info Card */}
            <div className="card space-y-16" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)' }}>
              <div className="flex justify-between items-start">
                <div>
                  <span className="text-xs text-muted">Detail Tagihan</span>
                  <h2 className="text-lg font-bold">{tenant?.name}</h2>
                </div>
                <span className="badge badge-isolir">Belum Bayar</span>
              </div>

              <div className="bg-dark p-12 rounded-lg space-y-8 font-mono text-xs">
                <div className="flex justify-between">
                  <span className="text-muted">Pelanggan:</span>
                  <span className="font-bold">{customer?.name} ({customer?.id})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Periode:</span>
                  <span className="font-bold">{invoice ? formatPeriodIndonesian(invoice.period) : '-'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Jatuh Tempo:</span>
                  <span className="font-bold">
                    {invoice?.dueDate ? new Date(invoice.dueDate).toLocaleDateString('id-ID') : '-'}
                  </span>
                </div>
              </div>

              <div className="divider" />

              <div className="space-y-6 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted">Harga Paket:</span>
                  <span className="font-semibold">Rp {(invoice?.amount ?? 0).toLocaleString('id-ID')}</span>
                </div>
                {invoice?.taxAmount ? (
                  <div className="flex justify-between">
                    <span className="text-muted">PPN ({invoice.taxRate}%):</span>
                    <span className="font-semibold">+Rp {invoice.taxAmount.toLocaleString('id-ID')}</span>
                  </div>
                ) : null}
                {invoice?.adminFee ? (
                  <div className="flex justify-between">
                    <span className="text-muted">Biaya Admin:</span>
                    <span className="font-semibold">+Rp {invoice.adminFee.toLocaleString('id-ID')}</span>
                  </div>
                ) : null}
                {combined && combined.count > 1 ? (
                  <div className="flex justify-between">
                    <span className="text-muted">Bulan lain ({combined.count - 1} bulan):</span>
                    <span className="font-semibold">+Rp {(combined.total - (invoice?.totalAmount ?? 0)).toLocaleString('id-ID')}</span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t pt-8 font-bold text-sm text-secondary">
                  <span>Total Tagihan:</span>
                  <span className="text-primary-clr">Rp {(combined?.total ?? invoice?.totalAmount ?? invoice?.amount ?? 0).toLocaleString('id-ID')}</span>
                </div>
              </div>
            </div>

            {/* Payment Channel Options Widget */}
            <div className="card space-y-16" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)' }}>
              <div>
                <h3 className="font-bold text-sm text-secondary uppercase tracking-wider">Pilih Metode Pembayaran</h3>
                <p className="text-xs text-muted">Pilih Virtual Account Bank atau QRIS untuk verifikasi pembayaran otomatis.</p>
              </div>

              {returned && (
                <p className="text-xs text-muted" role="status">
                  Jika Anda sudah membayar, tunggu sebentar: halaman ini berubah menjadi lunas setelah pembayaran terkonfirmasi. Jangan membayar dua kali.
                </p>
              )}

              {error && <div className="login-error text-xs">{error}</div>}

              <div className="flex flex-col gap-10">
                {tenant && getChannelsForGateway(tenant.paymentGateway).map((ch) => (
                  <label 
                    key={ch.id}
                    className={`flex items-start gap-12 p-12 rounded-lg border transition-all cursor-pointer ${
                      selectedChannel === ch.id 
                        ? 'border-primary bg-primary-bg bg-opacity-20' 
                        : 'border-glass-border hover:border-active'
                    }`}
                    style={{
                      background: selectedChannel === ch.id ? 'rgba(var(--clr-primary), 0.05)' : 'transparent'
                    }}
                  >
                    <input 
                      type="radio" 
                      name="payment_channel" 
                      value={ch.id}
                      checked={selectedChannel === ch.id}
                      onChange={() => setSelectedChannel(ch.id)}
                      className="form-radio" 
                      style={{ marginTop: '3px' }}
                    />
                    <div>
                      <span className="font-bold text-xs block text-secondary">{ch.name}</span>
                      <span className="text-xxs text-muted block mt-2">{ch.desc}</span>
                    </div>
                  </label>
                ))}
              </div>

              <button 
                className="btn btn-primary w-full py-12 flex items-center justify-center gap-6"
                disabled={!selectedChannel || checkoutLoading}
                onClick={() => handleCheckout(selectedChannel)}
              >
                {checkoutLoading ? (
                  <>
                    <div className="spinner spinner-xs" />
                    <span>Memproses checkout...</span>
                  </>
                ) : (
                  <>
                    <CreditCard size={15} />
                    <span>Lanjutkan Pembayaran</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
