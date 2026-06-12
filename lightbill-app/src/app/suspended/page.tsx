'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldAlert, LogOut, Phone, CreditCard, RefreshCw } from 'lucide-react';
import { getUser } from '@/lib/api';

export default function SuspendedPage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const u = getUser();
    if (!u) {
      router.push('/login');
    } else {
      setUser(u);
    }
  }, [router]);

  const handleLogout = () => {
    localStorage.removeItem('lnb_token');
    localStorage.removeItem('lnb_user');
    router.push('/login');
  };

  const handleCheckStatus = async () => {
    setChecking(true);
    setMessage('');
    try {
      const token = localStorage.getItem('lnb_token');
      const res = await fetch('/api/tenant/subscription', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.subscription?.status !== 'suspended') {
          setMessage('Layanan telah diaktifkan kembali! Mengalihkan ke dashboard...');
          setTimeout(() => {
            router.push('/dashboard');
          }, 2000);
        } else {
          setMessage('Layanan Anda masih ditangguhkan. Silakan selesaikan pembayaran.');
        }
      } else {
        setMessage('Gagal menghubungi server.');
      }
    } catch (err) {
      setMessage('Kesalahan koneksi.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="login-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: '16px' }}>
      
      {/* Background Orbs */}
      <div className="login-bg-effect" style={{ pointerEvents: 'none' }}>
        <div className="orb orb-1" style={{ backgroundColor: 'rgba(239, 68, 68, 0.08)' }} />
        <div className="orb orb-2" style={{ backgroundColor: 'rgba(139, 92, 246, 0.08)' }} />
      </div>

      <div className="card text-center" style={{ 
        maxWidth: '500px', 
        width: '100%', 
        background: 'var(--glass-bg)', 
        border: '1px solid var(--glass-border)', 
        backdropFilter: 'blur(20px)',
        padding: '40px 32px'
      }}>
        
        {/* Shield Icon with Alert */}
        <div style={{ display: 'inline-flex', padding: '16px', borderRadius: '50%', background: 'rgba(239, 68, 68, 0.1)', color: 'var(--danger)', marginBottom: '24px' }}>
          <ShieldAlert className="w-48 h-48 animate-pulse" />
        </div>

        <h1 className="text-2xl font-black mb-8" style={{ color: 'var(--text-main)' }}>Layanan Ditangguhkan</h1>
        <p className="text-sm text-muted mb-24 leading-relaxed">
          Mohon maaf, akses dashboard untuk ISP <strong>{user?.tenantName || 'Anda'}</strong> dinonaktifkan sementara karena masa berlaku uji coba (trial) atau paket langganan Anda telah berakhir.
        </p>

        {message && (
          <div className="p-12 mb-20 rounded-lg text-xs font-semibold" style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border-color)', color: 'var(--warning)' }}>
            {message}
          </div>
        )}

        {/* Action Options */}
        <div className="flex flex-col gap-12 mb-32">
          
          {/* Check Status Button */}
          <button 
            className="btn btn-primary w-full flex items-center justify-center gap-8 py-14"
            onClick={handleCheckStatus}
            disabled={checking}
          >
            <RefreshCw className={`w-16 h-16 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Memeriksa...' : 'Saya Sudah Bayar (Cek Status)'}</span>
          </button>

          {/* Contact Support */}
          <a 
            href="https://wa.me/628123456789?text=Halo%20Super%20Admin%20Light.Bill,%20saya%20ingin%20mengaktifkan%20kembali%20layanan%20ISP%20saya." 
            target="_blank" 
            rel="noopener noreferrer"
            className="btn btn-ghost w-full flex items-center justify-center gap-8 py-14"
            style={{ border: '1px solid var(--border-color)' }}
          >
            <Phone className="w-16 h-16 text-success" />
            <span>Hubungi Super Admin (WhatsApp)</span>
          </a>
        </div>

        <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '20px' }} className="flex justify-between items-center text-xs text-muted">
          <span>Tenant Slug: <code>{user?.tenantSlug || 'unknown'}</code></span>
          <button className="flex items-center gap-4 text-danger font-semibold cursor-pointer" onClick={handleLogout}>
            <LogOut className="w-14 h-14" />
            <span>Keluar Akun</span>
          </button>
        </div>

      </div>
    </div>
  );
}
