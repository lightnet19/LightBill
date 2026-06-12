'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { login } from '@/lib/api';

interface Tenant {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  brandColor?: string;
  faviconUrl?: string;
}

export default function TenantLogin() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const slug = (params.slug as string)?.toLowerCase();

  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [loadingTenant, setLoadingTenant] = useState(true);
  const [tenantError, setTenantError] = useState<string | null>(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loadingLogin, setLoadingLogin] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Check URL params for session errors
  useEffect(() => {
    const errorParam = searchParams.get('error');
    if (errorParam === 'session_expired') {
      setLoginError('Sesi Anda telah berakhir. Silakan login kembali.');
    } else if (errorParam === 'session_invalid') {
      setLoginError('Sesi tidak valid. Silakan login kembali.');
    } else if (errorParam === 'unauthorized_tenant') {
      setLoginError('Akses ditolak: Anda tidak terdaftar di portal ISP ini.');
    } else if (errorParam === 'unauthorized') {
      setLoginError('Akses ditolak: Anda tidak memiliki wewenang untuk mengakses halaman ini.');
    }
  }, [searchParams]);

  useEffect(() => {
    if (!slug) return;
    const fetchTenant = async () => {
      try {
        const res = await fetch(`/api/platform/lookup-tenant?slug=${slug}`);
        if (!res.ok) {
          const errData = await res.json();
          throw new Error(errData.error || 'ISP tidak ditemukan');
        }
        const data = await res.json();
        if (data.success && data.tenant) {
          setTenant(data.tenant);
        } else {
          throw new Error('ISP tidak aktif atau tidak ditemukan');
        }
      } catch (err: any) {
        setTenantError(err.message || 'Gagal memuat konfigurasi ISP.');
      } finally {
        setLoadingTenant(false);
      }
    };
    fetchTenant();
  }, [slug]);

  // Dynamic Title & Favicon based on Tenant settings
  useEffect(() => {
    if (!tenant) return;
    document.title = `${tenant.name} - Login Portal`;
    if (tenant.faviconUrl) {
      let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.getElementsByTagName('head')[0].appendChild(link);
      }
      link.href = tenant.faviconUrl;
    }
  }, [tenant]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoadingLogin(true);

    try {
      // call our lib api login, which takes username, password, tenantSlug
      const res = await login(username, password, slug);
      if (res.user.role === 'reseller') {
        router.push(`/t/${slug}/reseller`);
      } else {
        router.push(`/t/${slug}/dashboard`);
      }
    } catch (err: any) {
      setLoginError(err.message || 'Username atau password salah.');
    } finally {
      setLoadingLogin(false);
    }
  };

  if (loadingTenant) {
    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        background: '#0f172a',
        color: '#f8fafc',
        fontFamily: 'Inter, sans-serif'
      }}>
        <div className="animate-spin" style={{
          width: '40px',
          height: '40px',
          border: '3px solid rgba(59, 130, 246, 0.2)',
          borderTopColor: '#3b82f6',
          borderRadius: '50%',
          marginBottom: '16px'
        }} />
        <p style={{ color: '#94a3b8', fontSize: '14px' }}>Memuat konfigurasi ISP...</p>
      </div>
    );
  }

  if (tenantError || !tenant) {
    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        background: '#0f172a',
        padding: '24px',
        color: '#f8fafc',
        fontFamily: 'Inter, sans-serif'
      }}>
        <div style={{
          maxWidth: '440px',
          width: '100%',
          background: '#1e293b',
          borderRadius: '16px',
          padding: '40px 32px',
          textAlign: 'center',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)'
        }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>🔍</div>
          <h2 style={{ fontSize: '22px', fontWeight: 'bold', marginBottom: '12px' }}>ISP Tidak Ditemukan</h2>
          <p style={{ color: '#94a3b8', fontSize: '14px', lineHeight: '1.6', marginBottom: '24px' }}>
            {tenantError || 'Maaf, alamat portal ISP yang Anda akses tidak terdaftar atau telah ditangguhkan.'}
          </p>
          <button
            onClick={() => router.push('/')}
            style={{
              width: '100%',
              padding: '12px',
              background: '#3b82f6',
              color: 'white',
              border: 'none',
              borderRadius: '8px',
              fontWeight: 'bold',
              cursor: 'pointer',
              transition: 'background 0.2s'
            }}
            onMouseOver={(e) => e.currentTarget.style.background = '#2563eb'}
            onMouseOut={(e) => e.currentTarget.style.background = '#3b82f6'}
          >
            Kembali ke Beranda
          </button>
        </div>
      </div>
    );
  }

  const brandColor = tenant.brandColor || '#3b82f6';

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '100vh',
      background: '#0f172a',
      padding: '24px',
      color: '#f8fafc',
      fontFamily: 'Inter, sans-serif',
      position: 'relative',
      overflow: 'hidden'
    }}>
      {/* Decorative gradient blur */}
      <div style={{
        position: 'absolute',
        width: '300px',
        height: '300px',
        background: brandColor,
        opacity: 0.15,
        filter: 'blur(100px)',
        top: '10%',
        left: '10%',
        borderRadius: '50%'
      }} />
      <div style={{
        position: 'absolute',
        width: '350px',
        height: '350px',
        background: brandColor,
        opacity: 0.1,
        filter: 'blur(120px)',
        bottom: '10%',
        right: '10%',
        borderRadius: '50%'
      }} />

      <div style={{
        maxWidth: '420px',
        width: '100%',
        background: 'rgba(30, 41, 59, 0.7)',
        backdropFilter: 'blur(12px)',
        border: '1px solid rgba(255, 255, 255, 0.05)',
        borderRadius: '20px',
        padding: '40px',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
        zIndex: 10
      }}>
        <div style={{ textAlign: 'center', marginBottom: '32px' }}>
          <img 
            src="/Logo Light.Bill.png" 
            alt="Light.Bill Logo" 
            style={{ width: '48px', height: '48px', objectFit: 'contain', marginBottom: '16px' }} 
          />
          <h2 style={{ fontSize: '24px', fontWeight: 800, margin: '0 0 6px 0', letterSpacing: '-0.5px' }}>
            {tenant.name}
          </h2>
          <p style={{ color: '#94a3b8', fontSize: '13px', margin: 0 }}>
            Light.Bill Billing Portal
          </p>
        </div>

        {loginError && (
          <div style={{
            background: 'rgba(239, 68, 68, 0.15)',
            border: '1px solid rgba(239, 68, 68, 0.2)',
            color: '#f87171',
            padding: '12px 16px',
            borderRadius: '8px',
            fontSize: '13px',
            marginBottom: '20px',
            lineHeight: '1.4'
          }}>
            ⚠️ {loginError}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#94a3b8', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Username
            </label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Masukkan username Anda"
              style={{
                width: '100%',
                padding: '12px 16px',
                background: 'rgba(15, 23, 42, 0.6)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '8px',
                color: 'white',
                fontSize: '14px',
                outline: 'none',
                transition: 'border-color 0.2s'
              }}
              onFocus={(e) => e.target.style.borderColor = brandColor}
              onBlur={(e) => e.target.style.borderColor = 'rgba(255, 255, 255, 0.1)'}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: '#94a3b8', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              style={{
                width: '100%',
                padding: '12px 16px',
                background: 'rgba(15, 23, 42, 0.6)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '8px',
                color: 'white',
                fontSize: '14px',
                outline: 'none',
                transition: 'border-color 0.2s'
              }}
              onFocus={(e) => e.target.style.borderColor = brandColor}
              onBlur={(e) => e.target.style.borderColor = 'rgba(255, 255, 255, 0.1)'}
            />
          </div>

          <button
            type="submit"
            disabled={loadingLogin}
            style={{
              width: '100%',
              padding: '14px',
              background: brandColor,
              color: 'white',
              border: 'none',
              borderRadius: '8px',
              fontWeight: 'bold',
              fontSize: '14px',
              cursor: loadingLogin ? 'not-allowed' : 'pointer',
              transition: 'filter 0.2s, transform 0.1s',
              marginTop: '10px',
              boxShadow: `0 4px 14px -2px ${brandColor}66`
            }}
            onMouseOver={(e) => { if (!loadingLogin) e.currentTarget.style.filter = 'brightness(1.1)'; }}
            onMouseOut={(e) => { if (!loadingLogin) e.currentTarget.style.filter = 'none'; }}
            onMouseDown={(e) => { if (!loadingLogin) e.currentTarget.style.transform = 'scale(0.98)'; }}
            onMouseUp={(e) => { if (!loadingLogin) e.currentTarget.style.transform = 'scale(1)'; }}
          >
            {loadingLogin ? 'Memproses Masuk...' : 'Masuk ke Dashboard'}
          </button>
        </form>

        <div style={{ textAlign: 'center', marginTop: '28px' }}>
          <p style={{ color: '#64748b', fontSize: '11px', margin: 0 }}>
            Butuh bantuan? Silakan hubungi admin ISP Anda.
          </p>
        </div>
      </div>
    </div>
  );
}
