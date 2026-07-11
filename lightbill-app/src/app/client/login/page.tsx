'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import ThemeSwitcher from '@/components/ThemeSwitcher';

export default function ClientLoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Clear existing client session when landing on login page
    localStorage.removeItem('lnb_client_token');
    localStorage.removeItem('lnb_client_customer');
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/client/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, phone }),
      });
      const data = await res.json();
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

  const fillDemo = (id: string, ph: string) => {
    setIdentifier(id);
    setPhone(ph);
    setError('');
  };

  return (
    <div className="login-page">
      <div className="login-theme-wrapper" style={{ position: 'absolute', top: '24px', right: '24px', zIndex: 50 }}>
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
          <h1 style={{ letterSpacing: '-0.5px' }}>Portal Pelanggan</h1>
          <p>Self-Service Customer Portal Light.Bill</p>
        </div>

        {error && <div className="login-error">{error}</div>}

        <form className="login-form" onSubmit={handleLogin}>
          <div className="form-group">
            <label className="form-label">ID Pelanggan / PPPoE Username</label>
            <input 
              className="form-input" 
              type="text" 
              placeholder="Contoh: cust-001 atau pppoe-ahmadfauzi"
              value={identifier} 
              onChange={e => setIdentifier(e.target.value)} 
              required 
              autoFocus 
            />
          </div>
          <div className="form-group">
            <label className="form-label">Nomor WhatsApp Terdaftar</label>
            <input 
              className="form-input" 
              type="text" 
              placeholder="Contoh: 081234567001"
              value={phone} 
              onChange={e => setPhone(e.target.value)} 
              required 
            />
          </div>
          <button className="login-btn" type="submit" disabled={loading} style={{ background: 'linear-gradient(135deg, var(--primary), var(--secondary))' }}>
            {loading ? 'Memvalidasi...' : 'Masuk ke Portal'}
          </button>
        </form>

        {process.env.NEXT_PUBLIC_DEMO_MODE === 'true' && (
          <div className="login-demo" style={{ marginTop: '20px', paddingTop: '16px' }}>
            <p style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px', color: 'var(--text-muted)' }}>
              Gunakan Akun Demo Pelanggan
            </p>
            <div className="login-demo-grid" style={{ gridTemplateColumns: '1fr', gap: '6px', marginTop: '10px' }}>
              <button 
                className="login-demo-btn" 
                type="button" 
                onClick={() => fillDemo('cust-001', '081234567001')}
                style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px' }}
              >
                <span>👤 Ahmad Fauzi (Active)</span>
                <span className="badge badge-active" style={{ fontSize: '9px', padding: '1px 6px' }}>PPPoE</span>
              </button>
              <button 
                className="login-demo-btn" 
                type="button" 
                onClick={() => fillDemo('cust-008', '081234567008')}
                style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px' }}
              >
                <span>👤 Joko Widodo (Isolir)</span>
                <span className="badge badge-isolir" style={{ fontSize: '9px', padding: '1px 6px' }}>PPPoE</span>
              </button>
              <button 
                className="login-demo-btn" 
                type="button" 
                onClick={() => fillDemo('cust-009', '081234567009')}
                style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px' }}
              >
                <span>👤 Kartika Sari (Isolir)</span>
                <span className="badge badge-isolir" style={{ fontSize: '9px', padding: '1px 6px' }}>PPPoE</span>
              </button>
            </div>
          </div>
        )}

        <div style={{ textAlign: 'center', marginTop: '24px' }}>
          <a href="/" style={{ fontSize: '12px', color: 'var(--text-muted)', textDecoration: 'underline' }}>
            Masuk sebagai Staff / Administrator
          </a>
        </div>
      </div>
    </div>
  );
}
