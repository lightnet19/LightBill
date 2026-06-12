'use client';
import { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';

interface HotspotPackage {
  id: string;
  name: string;
  price: number;
  speed: string;
  validDays: number;
  description: string | null;
}

function HotspotBuyContent() {
  const searchParams = useSearchParams();
  const tokenFromUrl = searchParams.get('token');
  const linkLogin = searchParams.get('link-login') || searchParams.get('link_login') || '';

  // Core State
  const [packages, setPackages] = useState<HotspotPackage[]>([]);
  const [selectedPkg, setSelectedPkg] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [initLoading, setInitLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  // Settle States
  const [invoiceToken, setInvoiceToken] = useState<string>(tokenFromUrl || '');
  const [payUrl, setPayUrl] = useState<string>('');
  const [pollStatus, setPollStatus] = useState<'IDLE' | 'PENDING' | 'PAID'>('IDLE');
  const [voucherCode, setVoucherCode] = useState<string>('');
  const [voucherPass, setVoucherPass] = useState<string>('');
  const [voucherPrice, setVoucherPrice] = useState<number>(0);
  const [voucherDuration, setVoucherDuration] = useState<number>(1);

  // Fetch Hotspot packages from public endpoint
  useEffect(() => {
    async function loadPublicPackages() {
      try {
        const res = await fetch('/api/hotspot');
        if (res.ok) {
          const json = await res.json();
          // Filter only hotspot type packages
          const hotspotPkgs = (json.hotspotPackages || []).filter((p: any) => p.type === 'hotspot' && p.isActive);
          setPackages(hotspotPkgs);
          if (hotspotPkgs.length > 0) {
            setSelectedPkg(hotspotPkgs[0].id);
          }
        }
      } catch (err) {
        console.error('Failed to load packages', err);
      } finally {
        setInitLoading(false);
      }
    }
    loadPublicPackages();
  }, []);

  // Poll status when invoiceToken is set
  useEffect(() => {
    if (!invoiceToken) return;

    setPollStatus('PENDING');
    let timer: NodeJS.Timeout;

    async function checkStatus() {
      try {
        const res = await fetch(`/api/payment/hotspot/status?token=${invoiceToken}`);
        if (res.ok) {
          const data = await res.json();
          if (data.status === 'PAID') {
            setPollStatus('PAID');
            setVoucherCode(data.username);
            setVoucherPass(data.password);
            setVoucherPrice(data.price || 0);
            clearInterval(timer);
          }
        }
      } catch (err) {
        console.error('Polling error', err);
      }
    }

    // Check immediately and poll every 4 seconds
    checkStatus();
    timer = setInterval(checkStatus, 4000);

    return () => clearInterval(timer);
  }, [invoiceToken]);

  // Handle Checkout Click
  const handleBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone || phone.length < 9) {
      setError('Masukkan nomor WhatsApp yang valid.');
      return;
    }
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/payment/hotspot/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone,
          packageId: selectedPkg
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memproses pembayaran.');
      }

      setPayUrl(data.paymentUrl);
      setInvoiceToken(data.token);
      
      // Open redirect URL in new window/tab
      window.open(data.paymentUrl, '_blank');

    } catch (err: any) {
      setError(err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(voucherCode);
    alert('Kode voucher berhasil disalin!');
  };

  const handleAutoLogin = () => {
    if (linkLogin) {
      // Standard MikroTik login redirect structure
      window.location.href = `${linkLogin}?username=${encodeURIComponent(voucherCode)}&password=${encodeURIComponent(voucherCode)}`;
    } else {
      alert('Informasi router login tidak terdeteksi. Silakan salin kode dan masukkan manual pada portal hotspot Anda.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4">
      {/* Dynamic ambient backgrounds */}
      <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-cyan-500/10 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-violet-600/10 blur-[120px] pointer-events-none" />

      <div className="w-full max-w-md bg-slate-900/60 backdrop-blur-xl border border-slate-800/80 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center p-3 rounded-2xl bg-gradient-to-tr from-cyan-500/20 to-violet-500/20 border border-cyan-500/30 text-cyan-400 mb-3 shadow-lg shadow-cyan-500/10">
            <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold tracking-tight bg-gradient-to-r from-cyan-400 via-sky-300 to-violet-400 bg-clip-text text-transparent">
            Portal Voucher Hotspot
          </h1>
          <p className="text-xs text-slate-400 mt-1">Light.Bill High-Speed Hotspot Internet</p>
        </div>

        {initLoading ? (
          <div className="py-12 flex flex-col items-center justify-center space-y-3">
            <div className="w-10 h-10 border-4 border-cyan-500/20 border-t-cyan-400 rounded-full animate-spin" />
            <p className="text-sm text-slate-400 animate-pulse">Memuat paket internet...</p>
          </div>
        ) : pollStatus === 'PAID' ? (
          /* Payment Success & Voucher Code Display */
          <div className="text-center py-4 space-y-6">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 mx-auto shadow-lg shadow-emerald-500/10">
              <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
              </svg>
            </div>

            <div>
              <h2 className="text-xl font-bold text-slate-100">Pembayaran Sukses!</h2>
              <p className="text-xs text-slate-400 mt-1">Voucher Anda telah diterbitkan secara instan.</p>
            </div>

            {/* Voucher Card Representation */}
            <div className="p-6 rounded-2xl bg-gradient-to-b from-slate-800/80 to-slate-900 border border-slate-700/50 shadow-inner relative overflow-hidden group">
              <div className="absolute top-0 right-0 w-16 h-16 bg-cyan-500/5 rounded-full blur-xl pointer-events-none" />
              
              <div className="text-xs font-semibold tracking-wider text-slate-400 uppercase mb-2">Kode Akses Internet</div>
              <div className="text-2xl font-mono font-bold tracking-widest text-cyan-400 bg-slate-950/80 py-3 px-4 rounded-xl border border-slate-800 select-all shadow-md">
                {voucherCode}
              </div>
              
              <div className="mt-4 flex justify-between items-center text-xs text-slate-400 pt-3 border-t border-slate-800">
                <span>Harga: <b>Rp {voucherPrice.toLocaleString('id-ID')}</b></span>
                <span>Status: <b className="text-emerald-400">Aktif</b></span>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              {linkLogin ? (
                <button
                  onClick={handleAutoLogin}
                  className="w-full py-3.5 px-4 bg-gradient-to-r from-emerald-400 to-teal-500 hover:from-emerald-500 hover:to-teal-600 text-slate-950 font-bold rounded-2xl transition duration-300 transform active:scale-95 flex items-center justify-center space-x-2 shadow-lg shadow-emerald-500/20 animate-pulse"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <span>Mulai Internet (Auto Login)</span>
                </button>
              ) : null}

              <button
                onClick={handleCopyCode}
                className="w-full py-3.5 px-4 bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-600 hover:to-sky-600 text-slate-950 font-bold rounded-2xl transition duration-300 transform active:scale-95 flex items-center justify-center space-x-2 shadow-lg shadow-cyan-500/20"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
                </svg>
                <span>Salin Kode Voucher</span>
              </button>

              <button
                onClick={() => window.location.reload()}
                className="w-full py-3.5 px-4 bg-slate-800 hover:bg-slate-750 text-slate-200 font-semibold rounded-2xl transition duration-200 border border-slate-700/50"
              >
                Beli Voucher Baru
              </button>
            </div>

            <p className="text-[10px] text-slate-500">
              *Kode ini juga dikirimkan secara otomatis via WhatsApp ke nomor Anda sebagai backup.
            </p>
          </div>
        ) : pollStatus === 'PENDING' ? (
          /* Awaiting Payment Polling Display */
          <div className="text-center py-6 space-y-6">
            <div className="w-14 h-14 border-4 border-cyan-500/10 border-t-cyan-400 rounded-full animate-spin mx-auto" />
            
            <div className="space-y-2">
              <h2 className="text-lg font-bold text-slate-200">Menunggu Pembayaran...</h2>
              <p className="text-xs text-slate-400 max-w-xs mx-auto">
                Silakan selesaikan transaksi pada portal pembayaran yang terbuka.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs text-slate-400 flex flex-col items-center justify-center space-y-2">
              <span>Tidak sengaja menutup portal bayar?</span>
              <a
                href={payUrl}
                target="_blank"
                rel="noreferrer"
                className="text-cyan-400 hover:underline font-semibold flex items-center space-x-1"
              >
                <span>Buka Portal Pembayaran</span>
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                </svg>
              </a>
            </div>

            <button
              onClick={() => {
                setInvoiceToken('');
                setPollStatus('IDLE');
              }}
              className="text-xs text-slate-500 hover:text-slate-400 underline transition"
            >
              Batalkan & Kembali
            </button>
          </div>
        ) : (
          /* Package Purchase Form */
          <form onSubmit={handleBuy} className="space-y-6">
            {error && (
              <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/20 text-rose-400 text-xs flex items-start space-x-2">
                <svg className="w-4 h-4 mt-0.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span>{error}</span>
              </div>
            )}

            {/* Input Phone */}
            <div className="space-y-2">
              <label htmlFor="phone" className="text-xs font-semibold text-slate-300 block">
                Nomor WhatsApp Anda
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                  <span className="text-sm font-semibold select-none">+62</span>
                </div>
                <input
                  id="phone"
                  type="tel"
                  required
                  placeholder="8123456789"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full py-3 pl-14 pr-4 bg-slate-950/80 border border-slate-800 hover:border-slate-700 focus:border-cyan-500/80 focus:ring-1 focus:ring-cyan-500/20 rounded-2xl text-slate-100 placeholder-slate-600 focus:outline-none transition text-sm font-medium"
                />
              </div>
              <p className="text-[10px] text-slate-500">
                *Kode voucher akan dikirimkan otomatis sebagai backup ke nomor ini.
              </p>
            </div>

            {/* Select Package */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 block">Pilih Paket Internet</label>
              <div className="grid grid-cols-1 gap-2.5 max-h-60 overflow-y-auto pr-1">
                {packages.map((pkg) => (
                  <label
                    key={pkg.id}
                    className={`flex items-center justify-between p-4 rounded-2xl border transition cursor-pointer select-none ${
                      selectedPkg === pkg.id
                        ? 'border-cyan-500/60 bg-cyan-500/5 text-cyan-400'
                        : 'border-slate-800 hover:border-slate-700 bg-slate-950/40 text-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="package"
                      value={pkg.id}
                      checked={selectedPkg === pkg.id}
                      onChange={() => setSelectedPkg(pkg.id)}
                      className="sr-only"
                    />
                    <div className="flex flex-col text-left">
                      <span className="text-sm font-bold text-slate-200">{pkg.name}</span>
                      <span className="text-[11px] text-slate-500 mt-0.5">Kecepatan: {pkg.speed} | Masa Aktif: {pkg.validDays} Hari</span>
                    </div>
                    <div className="text-right">
                      <span className="text-sm font-extrabold font-mono">
                        Rp {pkg.price.toLocaleString('id-ID')}
                      </span>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* Action Trigger */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 px-4 bg-gradient-to-r from-cyan-500 via-sky-500 to-violet-500 hover:opacity-95 disabled:opacity-50 text-slate-950 font-bold rounded-2xl transition duration-300 transform active:scale-[0.98] flex items-center justify-center space-x-2 shadow-lg shadow-cyan-500/10"
            >
              {loading ? (
                <>
                  <div className="w-5 h-5 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                  <span>Memproses Transaksi...</span>
                </>
              ) : (
                <>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                  <span>Bayar Online (QRIS/VA)</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function HotspotBuyPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4">
        <div className="w-10 h-10 border-4 border-cyan-500/20 border-t-cyan-400 rounded-full animate-spin mb-3" />
        <p className="text-sm text-slate-400">Loading portal...</p>
      </div>
    }>
      <HotspotBuyContent />
    </Suspense>
  );
}
