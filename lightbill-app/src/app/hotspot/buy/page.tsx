'use client';
import { useLanguage } from '@/components/LanguageProvider';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import s from './hotspot.module.css';
import { errorMessage } from '@/lib/errors';
import { copyText } from '@/lib/clipboard';

interface HotspotPackage {
  id: string;
  name: string;
  price: number;
  speed: string;
  validDays: number;
  description: string | null;
}

function HotspotBuyContent() {
  const { t, money, setIsp } = useLanguage();
  const searchParams = useSearchParams();
  const tokenFromUrl = searchParams.get('token');
  const linkLogin = hotspotLoginUrl(searchParams.get('link-login') || searchParams.get('link_login'));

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
  const [pollStatus, setPollStatus] = useState<'IDLE' | 'PENDING' | 'PAID'>(tokenFromUrl ? 'PENDING' : 'IDLE');
  const [voucherCode, setVoucherCode] = useState<string>('');
  const [voucherPass, setVoucherPass] = useState<string>('');
  const [voucherPrice, setVoucherPrice] = useState<number>(0);
  const [tenantId, setTenantId] = useState<string>('');
  const [callingCode, setCallingCode] = useState('62');
  const [canBuy, setCanBuy] = useState(true);
  const [ispName, setIspName] = useState<string>('');

  // Fetch Hotspot packages from public endpoint
  const tenantSlug = searchParams.get('tenant');
  useEffect(() => {
    async function loadPublicPackages() {
      try {
        const res = await fetch(`/api/payment/hotspot/packages${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ''}`);
        if (res.ok) {
          const json = await res.json();
          setIsp(json.tenant);
          setCallingCode(json.tenant?.callingCode || '62');
          setTenantId(json.tenant?.id || '');
          setIspName(json.tenant?.name || '');
          setCanBuy(json.tenant?.paymentsEnabled !== false);
          const hotspotPkgs = json.packages || [];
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- changing the language must not reload the packages
  }, [tenantSlug]);

  // Poll status when invoiceToken is set
  useEffect(() => {
    if (!invoiceToken) return;

    async function checkStatus() {
      try {
        const res = await fetch(`/api/payment/hotspot/status?token=${invoiceToken}`);
        if (res.ok) {
          const data = await res.json();
          // Paid comes a moment before the voucher exists: keep asking until it does.
          if (data.status === 'PAID' && data.username) {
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
    const timer = setInterval(checkStatus, 4000);
    checkStatus();

    return () => clearInterval(timer);
  }, [invoiceToken]);

  // Handle Checkout Click
  const handleBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone || phone.replace(/\D/g, '').length < 6) {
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
          packageId: selectedPkg,
          ...(tenantId ? { tenantId } : {}),
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memproses pembayaran.');
      }

      setPayUrl(data.paymentUrl);
      setInvoiceToken(data.token);
      setPollStatus('PENDING');
      
      // Open redirect URL in new window/tab
      window.open(data.paymentUrl, '_blank');

    } catch (err) {
      setError(errorMessage(err) || 'Terjadi kesalahan sistem.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCode = async () => {
    if (await copyText(voucherCode)) alert(t('Kode voucher berhasil disalin!'));
  };

  const handleAutoLogin = () => {
    if (linkLogin) {
      // Standard MikroTik login redirect structure
      const target = new URL(linkLogin);
      target.searchParams.set('username', voucherCode);
      target.searchParams.set('password', voucherPass || voucherCode);
      window.location.assign(target);
    } else {
      alert(t('Informasi router login tidak terdeteksi. Silakan salin kode dan masukkan manual pada portal hotspot Anda.'));
    }
  };

  const buyAnother = () => {
    // Without the order, or the page would show the same voucher again.
    const url = new URL(window.location.href);
    url.searchParams.delete('token');
    window.location.assign(url);
  };

  const pkgMeta = (pkg: HotspotPackage) =>
    [pkg.speed && t('Kecepatan {speed}', { speed: pkg.speed }), pkg.validDays > 0 && t('Aktif {n} hari', { n: pkg.validDays }), pkg.description].filter(Boolean).join(' · ');

  return (
    <div className={s.page}>
      <div className={s.card}>
        <div style={{ position: 'absolute', top: 16, right: 16 }}><LanguageSwitcher /></div>
        <div className={s.header}>
          <div className={s.logo}><Bolt /></div>
          <h1 className={s.title}>{t('Beli Voucher Hotspot')}</h1>
          <p className={s.subtitle}>{ispName ? `${ispName} · ` : ''}{t('bayar online, voucher langsung terbit')}</p>
        </div>

        {initLoading ? (
          <div className={s.center}>
            <div className={s.spinner} />
            <p className={s.muted}>{t('Memuat paket internet…')}</p>
          </div>
        ) : pollStatus === 'PAID' ? (
          <div className={s.center}>
            <div className={s.icon}>
              <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" /></svg>
            </div>
            <div>
              <h2 className={s.h2}>{t('Pembayaran berhasil')}</h2>
              <p className={s.muted}>{t('Voucher Anda sudah aktif.')}</p>
            </div>
            <div className={s.voucher}>
              <div className={s.voucherLabel}>{t('Kode akses internet')}</div>
              <div className={s.code}>{voucherCode}</div>
              {voucherPass && voucherPass !== voucherCode && (
                <>
                  <div className={s.voucherLabel} style={{ marginTop: 12 }}>{t('Password')}</div>
                  <div className={s.code}>{voucherPass}</div>
                </>
              )}
              <div className={s.voucherFoot}>
                <span>{t('Harga:')} <b>{money(voucherPrice)}</b></span>
                <span>{t('Status:')} <span className={s.ok}>{t('Aktif')}</span></span>
              </div>
            </div>
            <div className={s.stack} style={{ width: '100%' }}>
              {linkLogin && (
                <button type="button" onClick={handleAutoLogin} className={`${s.btn} ${s.btnSuccess}`}><Bolt /> {t('Mulai internet')}</button>
              )}
              <button type="button" onClick={handleCopyCode} className={`${s.btn} ${s.btnPrimary}`}>{t('Salin kode voucher')}</button>
              <button type="button" onClick={buyAnother} className={`${s.btn} ${s.btnGhost}`}>{t('Beli voucher lain')}</button>
            </div>
            <p className={s.hint}>{t('Kode juga dikirim ke WhatsApp Anda sebagai cadangan.')}</p>
          </div>
        ) : pollStatus === 'PENDING' ? (
          <div className={s.center}>
            <div className={s.spinner} />
            <div>
              <h2 className={s.h2}>{t('Menunggu pembayaran…')}</h2>
              <p className={s.muted}>{t('Selesaikan pembayaran di tab yang terbuka. Halaman ini diperbarui otomatis.')}</p>
            </div>
            {payUrl && (
              <div className={s.linkBox}>
                <span>{t('Tab pembayaran tertutup?')}</span>
                <a href={payUrl} target="_blank" rel="noreferrer" className={s.link}>{t('Buka halaman pembayaran')}</a>
              </div>
            )}
            <button type="button" className={s.textBtn} onClick={() => { setInvoiceToken(''); setPollStatus('IDLE'); }}>
              {t('Batalkan dan kembali')}
            </button>
          </div>
        ) : !canBuy ? (
          <div className={s.empty}>{t('Voucher belum bisa dibeli online di sini. Silakan hubungi penyedia internet Anda.')}</div>
        ) : packages.length === 0 ? (
          <div className={s.empty}>{t('Belum ada paket voucher yang dijual. Silakan hubungi penyedia internet Anda.')}</div>
        ) : (
          <form onSubmit={handleBuy} className={s.form}>
            {error && <div className={s.alert} role="alert">{t(error)}</div>}

            <div className={s.field}>
              <label htmlFor="phone" className={s.label}>{t('Nomor WhatsApp')}</label>
              <div className={s.phoneWrap}>
                <span className={s.prefix}>+{callingCode}</span>
                <input
                  id="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  required
                  placeholder={callingCode === '62' ? '812 3456 7890' : ''}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={s.phoneInput}
                />
              </div>
              <p className={s.hint}>{t('Kode voucher juga dikirim ke nomor ini.')}</p>
            </div>

            <fieldset className={s.field} style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className={s.label} style={{ marginBottom: 8 }}>{t('Pilih paket')}</legend>
              <div className={s.packages}>
                {packages.map((pkg) => (
                  <label key={pkg.id} className={`${s.pkg} ${selectedPkg === pkg.id ? s.pkgActive : ''}`}>
                    <input
                      type="radio"
                      name="package"
                      value={pkg.id}
                      checked={selectedPkg === pkg.id}
                      onChange={() => setSelectedPkg(pkg.id)}
                      className={s.srOnly}
                    />
                    <span>
                      <span className={s.pkgName}>{pkg.name}</span>
                      <span className={s.pkgMeta} style={{ display: 'block' }}>{pkgMeta(pkg)}</span>
                    </span>
                    <span className={s.pkgPrice}>{money(pkg.price)}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <button type="submit" disabled={loading || !selectedPkg} className={`${s.btn} ${s.btnPrimary}`}>
              {loading ? t('Memproses…') : t('Bayar online (QRIS / VA)')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function Bolt() {
  return (
    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
  );
}

/**
 * The router's `link-login` arrives in the query string, so anyone can craft
 * it. Only plain http(s) URLs are accepted: a `javascript:` value would
 * otherwise run script on this origin when the buyer taps "Mulai internet".
 */
function hotspotLoginUrl(raw: string | null): string {
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

export default function HotspotBuyPage() {
  return (
    <Suspense fallback={<div className={s.page}><div className={s.spinner} /></div>}>
      <HotspotBuyContent />
    </Suspense>
  );
}
