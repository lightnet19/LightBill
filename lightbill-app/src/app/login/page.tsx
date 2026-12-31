'use client';
import Image from 'next/image';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useLanguage } from '@/components/LanguageProvider';
import { rememberSession } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const { t } = useLanguage();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Second step for accounts with two-factor authentication.
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);

  const finish = (data: { user?: { role?: string }; mfaSetupRequired?: boolean }) => {
    rememberSession(data.user);
    if (data.mfaSetupRequired) {
      router.push('/dashboard/security');
    } else if (data.user?.role === 'reseller') {
      router.push('/reseller');
    } else {
      router.push('/dashboard');
    }
  };

  const handleCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login/totp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge, code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Kode salah');
        if (data.restart) { setChallenge(''); setCode(''); }
        setLoading(false);
        return;
      }
      finish(data);
    } catch {
      setError('Terjadi kesalahan koneksi');
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) { 
        setError(data.error || 'Login gagal'); 
        setLoading(false); 
        return; 
      }
      if (data.totpRequired) {
        setChallenge(data.challenge);
        setCode('');
        setUseRecovery(false);
        setLoading(false);
        return;
      }
      finish(data);
    } catch {
      setError('Terjadi kesalahan koneksi');
      setLoading(false);
    }
  };

  const fillDemo = (u: string, p: string) => { setUsername(u); setPassword(p); setError(''); };

  return (
    <div className="login-page">
      <div className="login-theme-wrapper" style={{ position: 'absolute', top: '24px', right: '24px', zIndex: 50, display: 'flex', gap: '8px' }}>
        <LanguageSwitcher />
        <ThemeSwitcher />
      </div>
      <div className="login-bg-effect">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="orb orb-3" />
      </div>
      <div className="login-card">
        <div className="login-logo">
          <Image src="/Logo Light.Net.png" alt="Light.Bill Logo" width={64} height={64} priority style={{ objectFit: 'contain', margin: '0 auto 12px auto', display: 'block' }} />
          <h1>Light.Bill</h1>
          <p>{t('Platform Billing & Manajemen Pelanggan ISP')}</p>
        </div>
        {error && <div className="login-error">{t(error)}</div>}
        {challenge ? (
        <form className="login-form" onSubmit={handleCode}>
          <p className="text-sm text-muted" style={{ textAlign: 'center', margin: '0 0 8px' }}>
            {t(useRecovery
              ? 'Masukkan salah satu kode cadangan yang Anda simpan saat mengaktifkan 2FA.'
              : 'Masukkan kode 6 digit dari aplikasi authenticator Anda.')}
          </p>
          <div className="form-group">
            <label className="form-label" htmlFor="totp-code">{t(useRecovery ? 'Kode Cadangan' : 'Kode Verifikasi')}</label>
            <input
              id="totp-code"
              className="form-input"
              type="text"
              inputMode={useRecovery ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              placeholder={useRecovery ? 'XXXX-XXXX' : t('6 digit')}
              value={code}
              onChange={e => setCode(useRecovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
              autoFocus
              style={{ letterSpacing: '0.3em', textAlign: 'center', fontSize: 20, fontWeight: 700 }}
            />
          </div>
          <button className="login-btn" type="submit" disabled={loading || (!useRecovery && code.length !== 6)}>
            {t(loading ? 'Memverifikasi...' : 'Verifikasi & Masuk')}
          </button>
          <div className="flex justify-between" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setChallenge(''); setCode(''); setError(''); }}>
              {t('← Kembali')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setUseRecovery(!useRecovery); setCode(''); setError(''); }}>
              {t(useRecovery ? 'Pakai aplikasi authenticator' : 'Pakai kode cadangan')}
            </button>
          </div>
        </form>
        ) : (
        <form className="login-form" onSubmit={handleLogin}>
          <div className="form-group">
            <label className="form-label">{t('Username')}</label>
            <input className="form-input" type="text" placeholder={t('Masukkan username')}
              value={username} onChange={e => setUsername(e.target.value)} required autoFocus />
          </div>
          <div className="form-group">
            <label className="form-label">{t('Password')}</label>
            <input className="form-input" type="password" placeholder={t('Masukkan password')}
              value={password} onChange={e => setPassword(e.target.value)} required />
          </div>
          <button className="login-btn" type="submit" disabled={loading}>
            {t(loading ? 'Memproses...' : 'Masuk Dashboard')}
          </button>
        </form>
        )}
        {process.env.NEXT_PUBLIC_DEMO_MODE === 'true' && (
          <div className="login-demo">
            <p>{t('Demo Akun Staff')}</p>
            <div className="login-demo-grid">
              <button className="login-demo-btn" type="button" onClick={() => fillDemo('admin', 'admin123')}>
                {t('Admin ISP')}
              </button>
              <button className="login-demo-btn" type="button" onClick={() => fillDemo('kasir', 'kasir123')}>
                {t('Kasir ISP')}
              </button>
              <button className="login-demo-btn" type="button" onClick={() => fillDemo('teknisi', 'teknisi123')}>
                {t('Teknisi ISP')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
