'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useLanguage } from '@/components/LanguageProvider';

export default function ClientLoginPage() {
  const router = useRouter();
  const { t } = useLanguage();
  const [identifier, setIdentifier] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Second step when the ISP requires a one-time code.
  const [otpStep, setOtpStep] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpInfo, setOtpInfo] = useState('');
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const CHANNEL_LABEL: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', email: 'email' };

  useEffect(() => {
    // Clear existing client session when landing on login page
    localStorage.removeItem('lnb_client_token');
    localStorage.removeItem('lnb_client_customer');
  }, []);

  const submit = async (code?: string) => {
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/client/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, phone, ...(code ? { otp: code } : {}) }),
      });
      const data = await res.json();
      if (data.otpRequired && res.ok) {
        setOtpStep(true);
        setOtp('');
        const via = CHANNEL_LABEL[data.channel] || data.channel;
        setOtpInfo(!data.channel
          ? t(data.message || '')
          : data.destination && data.channel === 'whatsapp'
            ? t('Kode 6 digit telah dikirim lewat {via} ke {to}.', { via, to: data.destination })
            : t('Kode 6 digit telah dikirim lewat {via}.', { via }));
        setResendIn(data.retryAfterSec || 60);
        setLoading(false);
        return;
      }
      if (!res.ok) {
        setError(data.error || 'Login gagal. Periksa kembali kredensial Anda.');
        setLoading(false);
        return;
      }
      localStorage.setItem('lnb_client_token', data.token);
      localStorage.setItem('lnb_client_customer', JSON.stringify(data.customer));
      router.push('/client/dashboard');
    } catch {
      setError('Terjadi kesalahan koneksi ke server.');
      setLoading(false);
    }
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    submit(otpStep ? otp : undefined);
  };

  const fillDemo = (id: string, ph: string) => {
    setIdentifier(id);
    setPhone(ph);
    setError('');
  };

  return (
    <div className="login-page">
      <div className="login-theme-wrapper" style={{ position: 'absolute', top: '24px', right: '24px', zIndex: 50 }}>
        <LanguageSwitcher />
        <ThemeSwitcher />
      </div>
      <div className="login-bg-effect">
        <div className="orb orb-1" style={{ background: 'var(--success)', opacity: 0.12 }} />
        <div className="orb orb-2" style={{ background: 'var(--purple)', opacity: 0.15 }} />
        <div className="orb orb-3" style={{ background: 'var(--info)', opacity: 0.1 }} />
      </div>
      
      <div className="login-card" style={{ maxWidth: '460px' }}>
        <div className="login-logo">
          <div className="login-logo-icon" style={{ background: 'linear-gradient(135deg, var(--primary), var(--secondary))' }}>
            🔑
          </div>
          <h1 style={{ letterSpacing: '-0.5px' }}>{t('Portal Pelanggan')}</h1>
          <p>{t('Cek tagihan, bayar, dan lapor gangguan')}</p>
        </div>

        {error && <div className="login-error">{t(error)}</div>}

        <form className="login-form" onSubmit={handleLogin}>
          {otpStep ? (
            <>
              {otpInfo && <div className="text-sm text-muted" style={{ textAlign: 'center', marginBottom: 8 }}>{t(otpInfo)}</div>}
              <div className="form-group">
                <label className="form-label" htmlFor="otp">{t('Kode Verifikasi')}</label>
                <input
                  id="otp"
                  className="form-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  placeholder={t('6 digit')}
                  value={otp}
                  onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  autoFocus
                  style={{ letterSpacing: '0.4em', textAlign: 'center', fontSize: 20, fontWeight: 700 }}
                />
              </div>
              <button className="login-btn" type="submit" disabled={loading || otp.length !== 6} style={{ background: 'linear-gradient(135deg, var(--primary), var(--secondary))' }}>
                {loading ? t('Memverifikasi...') : t('Verifikasi & Masuk')}
              </button>
              <div className="flex justify-between" style={{ marginTop: 12, fontSize: 13 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setOtpStep(false); setOtp(''); setError(''); }}>
                  {t('← Ubah data')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={resendIn > 0 || loading} onClick={() => submit()}>
                  {resendIn > 0 ? t('Kirim ulang ({n})', { n: resendIn }) : t('Kirim ulang kode')}
                </button>
              </div>
            </>
          ) : (
          <>
          <div className="form-group">
            <label className="form-label">{t('ID Pelanggan / PPPoE Username')}</label>
            <input 
              className="form-input" 
              type="text" 
              placeholder={t('Contoh: cust-001 atau pppoe-ahmadfauzi')}
              value={identifier} 
              onChange={e => setIdentifier(e.target.value)} 
              required 
              autoFocus 
            />
          </div>
          <div className="form-group">
            <label className="form-label">{t('Nomor WhatsApp Terdaftar')}</label>
            <input 
              className="form-input" 
              type="text" 
              placeholder={t('Contoh: 081234567001')}
              value={phone} 
              onChange={e => setPhone(e.target.value)} 
              required 
            />
          </div>
          <button className="login-btn" type="submit" disabled={loading} style={{ background: 'linear-gradient(135deg, var(--primary), var(--secondary))' }}>
            {loading ? t('Memvalidasi...') : t('Masuk ke Portal')}
          </button>
          </>
          )}
        </form>

        {process.env.NEXT_PUBLIC_DEMO_MODE === 'true' && (
          <div className="login-demo" style={{ marginTop: '20px', paddingTop: '16px' }}>
            <p style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px', color: 'var(--text-muted)' }}>
              {t('Gunakan Akun Demo Pelanggan')}
            </p>
            <div className="login-demo-grid" style={{ gridTemplateColumns: '1fr', gap: '6px', marginTop: '10px' }}>
              <button 
                className="login-demo-btn" 
                type="button" 
                onClick={() => fillDemo('cust-001', '081234567001')}
                style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px' }}
              >
                <span>{t('👤 Ahmad Fauzi (Active)')}</span>
                <span className="badge badge-active" style={{ fontSize: '9px', padding: '1px 6px' }}>{t('PPPoE')}</span>
              </button>
              <button 
                className="login-demo-btn" 
                type="button" 
                onClick={() => fillDemo('cust-008', '081234567008')}
                style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px' }}
              >
                <span>{t('👤 Joko Widodo (Isolir)')}</span>
                <span className="badge badge-isolir" style={{ fontSize: '9px', padding: '1px 6px' }}>{t('PPPoE')}</span>
              </button>
              <button 
                className="login-demo-btn" 
                type="button" 
                onClick={() => fillDemo('cust-009', '081234567009')}
                style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px' }}
              >
                <span>{t('👤 Kartika Sari (Isolir)')}</span>
                <span className="badge badge-isolir" style={{ fontSize: '9px', padding: '1px 6px' }}>{t('PPPoE')}</span>
              </button>
            </div>
          </div>
        )}

        <div style={{ textAlign: 'center', marginTop: '24px' }}>
          <Link href="/" style={{ fontSize: '12px', color: 'var(--text-muted)', textDecoration: 'underline' }}>
            {t('Masuk sebagai Staff / Administrator')}
          </Link>
        </div>
      </div>
    </div>
  );
}
