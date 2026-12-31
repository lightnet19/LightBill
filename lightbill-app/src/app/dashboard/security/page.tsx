'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, logout } from '@/lib/api';
import { afterEffect } from '@/lib/after-effect';
import { copyText } from '@/lib/clipboard';
import { zoned } from '@/lib/isp-zone';

interface Status {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
  required: boolean;
  setupRequired: boolean;
}

/** Two-factor authentication (TOTP) for the signed-in staff member. */
export default function SecurityPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'idle' | 'disable' | 'regenerate'>('idle');

  const load = useCallback(async () => {
    const res = await apiFetch('/api/auth/totp').catch(() => null);
    if (res?.ok) setStatus(await res.json());
    else setError('Status keamanan akun gagal dimuat. Muat ulang halaman ini.');
  }, []);

  useEffect(() => afterEffect(load), [load]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await apiFetch('/api/auth/totp', { method: 'POST', body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Gagal.'); return null; }
      return data;
    } finally {
      setBusy(false);
    }
  };

  const startSetup = async () => {
    const data = await post({ action: 'setup' });
    if (data) { setSetup({ secret: data.secret, qr: data.qr }); setCode(''); }
  };

  const enable = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = await post({ action: 'enable', code });
    if (data) {
      setRecoveryCodes(data.recoveryCodes);
      setSetup(null);
      setCode('');
      await load();
    }
  };

  const disable = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = await post({ action: 'disable', password, code });
    if (data) {
      setMode('idle'); setPassword(''); setCode(''); setRecoveryCodes(null);
      setMessage('2FA dimatikan. Sesi Anda di perangkat lain telah diakhiri.');
      await load();
    }
  };

  const regenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = await post({ action: 'regenerate', code });
    if (data) { setRecoveryCodes(data.recoveryCodes); setMode('idle'); setCode(''); await load(); }
  };

  const copyCodes = async () => {
    if (!recoveryCodes) return;
    if (await copyText(recoveryCodes.join('\n'))) setMessage('Kode cadangan disalin.');
  };

  if (!status) return <div className="card" style={{ padding: 24 }}>{error || 'Memuat…'}</div>;

  const codeInput = (label = 'Kode dari aplikasi authenticator', allowRecovery = false) => (
    <div className="form-group">
      <label className="form-label" htmlFor="totp-code">{label}</label>
      <input
        id="totp-code"
        className="form-input"
        inputMode={allowRecovery ? 'text' : 'numeric'}
        autoComplete="one-time-code"
        placeholder={allowRecovery ? '6 digit atau kode cadangan' : '6 digit'}
        value={code}
        onChange={(e) => setCode(allowRecovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, '').slice(0, 6))}
        required
        style={{ maxWidth: 260, letterSpacing: '0.2em', fontWeight: 700 }}
      />
    </div>
  );

  return (
    <div className="space-y-5" style={{ maxWidth: 720 }}>
      <div>
        <h3 style={{ margin: 0 }}>Verifikasi Dua Langkah (2FA)</h3>
        <p className="text-sm text-muted" style={{ marginTop: 6 }}>
          Selain password, login meminta kode 6 digit dari aplikasi authenticator di ponsel Anda (Google Authenticator, Microsoft Authenticator, Authy, dan sejenisnya).
        </p>
      </div>

      {status.setupRequired && (
        <div className="card" style={{ padding: 16, borderColor: 'var(--warning)', background: 'var(--warning-bg)' }}>
          <strong>ISP Anda mewajibkan 2FA untuk peran Anda.</strong> Aktifkan sekarang untuk dapat memakai dashboard.
        </div>
      )}
      {error && <div className="login-error" role="alert">{error}</div>}
      {message && <div className="card" style={{ padding: 12 }}>{message}</div>}

      {recoveryCodes && (
        <div className="card" style={{ padding: 20 }}>
          <h4 style={{ marginTop: 0 }}>Simpan kode cadangan ini sekarang</h4>
          <p className="text-sm text-muted">
            Setiap kode hanya bisa dipakai sekali, untuk login bila ponsel Anda hilang. Kode ini tidak akan ditampilkan lagi.
          </p>
          <div className="keep-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, fontFamily: 'monospace', fontSize: 16, fontWeight: 700, margin: '12px 0' }}>
            {recoveryCodes.map((c) => <span key={c}>{c}</span>)}
          </div>
          <div className="flex gap-2">
            <button className="btn btn-secondary btn-sm" onClick={copyCodes}>Salin</button>
            <button className="btn btn-primary btn-sm" onClick={() => { setRecoveryCodes(null); if (status.enabled) window.location.assign(new URL('/dashboard', window.location.href)); }}>
              Sudah saya simpan
            </button>
          </div>
        </div>
      )}

      {!status.enabled && !setup && !recoveryCodes && (
        <div className="card" style={{ padding: 20 }}>
          <p style={{ marginTop: 0 }}>Status: <strong>belum aktif</strong></p>
          <button className="btn btn-primary" onClick={startSetup} disabled={busy}>Aktifkan 2FA</button>
        </div>
      )}

      {setup && (
        <form className="card" style={{ padding: 20 }} onSubmit={enable}>
          <ol className="text-sm" style={{ paddingLeft: 18, marginTop: 0 }}>
            <li>Buka aplikasi authenticator dan pilih tambah akun / pindai QR.</li>
            <li>Pindai kode QR di bawah. Bila tidak bisa memindai, masukkan kunci secara manual.</li>
            <li>Masukkan kode 6 digit yang muncul di aplikasi.</li>
          </ol>
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL generated by the server */}
          <img src={setup.qr} alt="Kode QR untuk aplikasi authenticator" width={220} height={220} style={{ background: '#fff', padding: 8, borderRadius: 12 }} />
          <p className="text-sm" style={{ wordBreak: 'break-all' }}>
            Kunci manual: <code style={{ fontWeight: 700 }}>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
          </p>
          {codeInput()}
          <div className="flex gap-2">
            <button className="btn btn-primary" type="submit" disabled={busy || code.length !== 6}>Verifikasi & Aktifkan</button>
            <button className="btn btn-ghost" type="button" onClick={() => { setSetup(null); setCode(''); }}>Batal</button>
          </div>
        </form>
      )}

      {status.enabled && !recoveryCodes && (
        <div className="card" style={{ padding: 20 }}>
          <p style={{ marginTop: 0 }}>
            Status: <strong style={{ color: 'var(--success)' }}>aktif</strong>
            {status.enabledAt && <> sejak {new Date(status.enabledAt).toLocaleDateString('id-ID', zoned())}</>}
          </p>
          <p className="text-sm text-muted">Sisa kode cadangan: {status.recoveryCodesLeft}{status.recoveryCodesLeft <= 3 ? ' — sebaiknya buat ulang.' : ''}</p>

          {mode === 'idle' && (
            <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
              <button className="btn btn-secondary btn-sm" onClick={() => { setMode('regenerate'); setCode(''); setError(''); }}>Buat ulang kode cadangan</button>
              {!status.required && (
                <button className="btn btn-ghost btn-sm" onClick={() => { setMode('disable'); setCode(''); setPassword(''); setError(''); }}>Matikan 2FA</button>
              )}
            </div>
          )}

          {mode === 'regenerate' && (
            <form onSubmit={regenerate}>
              <p className="text-sm">Kode cadangan lama tidak berlaku lagi setelah dibuat ulang.</p>
              {codeInput()}
              <div className="flex gap-2">
                <button className="btn btn-primary btn-sm" type="submit" disabled={busy || code.length !== 6}>Buat ulang</button>
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => setMode('idle')}>Batal</button>
              </div>
            </form>
          )}

          {mode === 'disable' && (
            <form onSubmit={disable}>
              <div className="form-group">
                <label className="form-label" htmlFor="pw">Password</label>
                <input id="pw" className="form-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required style={{ maxWidth: 260 }} />
              </div>
              {codeInput('Kode authenticator atau kode cadangan', true)}
              <div className="flex gap-2">
                <button className="btn btn-danger btn-sm" type="submit" disabled={busy}>Matikan 2FA</button>
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => setMode('idle')}>Batal</button>
              </div>
            </form>
          )}
        </div>
      )}

      {status.setupRequired && (
        <button className="btn btn-ghost btn-sm" onClick={async () => { await logout(); window.location.assign(new URL('/login', window.location.href)); }}>Keluar</button>
      )}
    </div>
  );
}
