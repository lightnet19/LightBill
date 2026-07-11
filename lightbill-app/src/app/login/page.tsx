'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import ThemeSwitcher from '@/components/ThemeSwitcher';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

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
      localStorage.setItem('lnb_token', data.token);
      localStorage.setItem('lnb_user', JSON.stringify(data.user));
      
      if (data.user?.role === 'reseller') {
        router.push('/reseller');
      } else {
        router.push('/dashboard');
      }
    } catch {
      setError('Terjadi kesalahan koneksi');
      setLoading(false);
    }
  };

  const fillDemo = (u: string, p: string) => { setUsername(u); setPassword(p); setError(''); };

  return (
    <div className="login-page">
      <div className="login-theme-wrapper" style={{ position: 'absolute', top: '24px', right: '24px', zIndex: 50 }}>
        <ThemeSwitcher />
      </div>
      <div className="login-bg-effect">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="orb orb-3" />
      </div>
      <div className="login-card">
        <div className="login-logo">
          <img src="/Logo Light.Net.png" alt="Light.Bill Logo" style={{ width: '64px', height: '64px', objectFit: 'contain', margin: '0 auto 12px auto', display: 'block' }} />
          <h1>Light.Bill</h1>
          <p>ISP Billing & Client Management Platform</p>
        </div>
        {error && <div className="login-error">{error}</div>}
        <form className="login-form" onSubmit={handleLogin}>
          <div className="form-group">
            <label className="form-label">Username</label>
            <input className="form-input" type="text" placeholder="Masukkan username"
              value={username} onChange={e => setUsername(e.target.value)} required autoFocus />
          </div>
          <div className="form-group">
            <label className="form-label">Password</label>
            <input className="form-input" type="password" placeholder="Masukkan password"
              value={password} onChange={e => setPassword(e.target.value)} required />
          </div>
          <button className="login-btn" type="submit" disabled={loading}>
            {loading ? 'Memproses...' : 'Masuk Dashboard'}
          </button>
        </form>
        {process.env.NEXT_PUBLIC_DEMO_MODE === 'true' && (
          <div className="login-demo">
            <p>Demo Akun Staff</p>
            <div className="login-demo-grid">
              <button className="login-demo-btn" type="button" onClick={() => fillDemo('admin', 'admin123')}>
                Admin ISP
              </button>
              <button className="login-demo-btn" type="button" onClick={() => fillDemo('kasir', 'kasir123')}>
                Kasir ISP
              </button>
              <button className="login-demo-btn" type="button" onClick={() => fillDemo('teknisi', 'teknisi123')}>
                Teknisi ISP
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
