'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Sparkles, Wifi, ShieldCheck, HeartHandshake, ArrowRight, AlertTriangle } from 'lucide-react';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useLanguage } from '@/components/LanguageProvider';

interface ReferralDetails {
  resellerName: string;
  tenantName: string;
  tenantSlug: string;
  brandColor: string;
  logo: string | null;
}

export default function ReferralLandingPage() {
  const { t, setIsp } = useLanguage();
  const params = useParams();
  const router = useRouter();
  const resellerSlug = params.resellerSlug as string;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<ReferralDetails | null>(null);

  useEffect(() => {
    const fetchReferralInfo = async () => {
      try {
        const res = await fetch(`/api/public/referral/${resellerSlug}`);
        const result = await res.json();
        if (!res.ok) {
          setError(result.error || 'Link referral tidak valid.');
          setLoading(false);
          return;
        }
        setIsp(result);
        setData(result);
        
        // Save referral code in local storage for the registration page fallback
        localStorage.setItem('lnb_referral_code', resellerSlug.toUpperCase());
        localStorage.setItem('lnb_referral_tenant_slug', result.tenantSlug);
      } catch {
        setError('Gagal memproses tautan referral. Coba periksa koneksi internet.');
      } finally {
        setLoading(false);
      }
    };

    fetchReferralInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setIsp changes with the language
  }, [resellerSlug]);

  const handleCTA = () => {
    if (!data) return;
    router.push(`/daftar/${data.tenantSlug}?ref=${resellerSlug.toUpperCase()}`);
  };

  if (loading) {
    return (
      <div className="login-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <div className="card text-center" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)', padding: '40px' }}>
          <div className="spinner mb-4" style={{ margin: '0 auto' }}></div>
          <p className="text-muted text-sm">{t('Memuat undangan...')}</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="login-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: '16px' }}>
        <div className="card text-center" style={{ maxWidth: '450px', background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)' }}>
          <AlertTriangle className="mb-4" style={{ width: '48px', height: '48px', color: 'var(--danger)', margin: '0 auto 16px' }} />
          <h2 className="text-xl font-bold mb-2">{t('Tautan Tidak Valid')}</h2>
          <p className="text-sm text-muted mb-6">{t(error) || t('Kode referral tidak ditemukan.')}</p>
          <button className="btn btn-primary w-full" onClick={() => router.push('/')}>{t('Kembali ke Beranda')}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="login-page" style={{ padding: '24px 16px', display: 'flex', flexDirection: 'column', minHeight: '100vh', justifyContent: 'space-between' }}>
      
      {/* Header theme switcher */}
      <header className="flex justify-between items-center w-full max-w-6xl mx-auto mb-10">
        <div className="flex items-center gap-3">
          {data.logo ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- tenant-supplied logo URL */}
              <img src={data.logo} alt={t('Logo')} style={{ height: '40px', objectFit: 'contain' }} />
            </>
          ) : (
            <div className="sidebar-brand-icon" style={{ width: '40px', height: '40px', fontSize: '16px', background: data.brandColor }}>⚡</div>
          )}
          <span className="font-bold text-lg tracking-tight">{data.tenantName}</span>
        </div>
        <div className="login-theme-wrapper">
          <LanguageSwitcher />
          <ThemeSwitcher />
        </div>
      </header>

      {/* Background blobs */}
      <div className="login-bg-effect">
        <div className="orb orb-1" style={{ backgroundColor: `${data.brandColor}15` }} />
        <div className="orb orb-2" style={{ backgroundColor: 'rgba(139, 92, 246, 0.1)' }} />
      </div>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col justify-center items-center max-w-4xl mx-auto text-center z-10 py-10">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full mb-5 text-xs font-semibold" style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)' }}>
          <Sparkles style={{ width: '14px', height: '14px', color: 'var(--warning)' }} />
          <span>{t('Undangan Berlangganan Eksklusif')}</span>
        </div>

        <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight mb-5 leading-tight">
          {t('Pasang Internet Rumah dari')} <span style={{ color: data.brandColor }}>{data.tenantName}</span>
        </h1>

        <p className="text-base md:text-lg text-muted max-w-2xl mb-8 leading-relaxed">
          {t('Anda diundang secara khusus oleh mitra resmi kami,')} <strong>{data.resellerName}</strong>{t(', untuk berlangganan internet. Pilih paket yang cocok, isi formulir, lalu tim kami menghubungi Anda untuk pemasangan.')}
        </p>

        {/* CTA Button */}
        <div className="flex justify-center mb-12">
          <button
            onClick={handleCTA}
            className="btn btn-primary flex items-center gap-2 py-4 px-8 text-base font-bold shadow-lg"
            style={{ 
              backgroundColor: data.brandColor, 
              borderColor: data.brandColor,
              transform: 'scale(1.05)',
              transition: 'all 0.2s ease-in-out'
            }}
          >
            <span>{t('Daftar Sekarang')}</span>
            <ArrowRight style={{ width: '20px', height: '20px' }} />
          </button>
        </div>

        {/* Features list */}
        <div className="grid md:grid-cols-3 gap-6 w-full text-left mt-5">
          <div className="card p-6" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <div className="p-2.5 rounded-md w-fit mb-4" style={{ backgroundColor: 'rgba(59, 130, 246, 0.1)', color: data.brandColor }}>
              <Wifi style={{ width: '24px', height: '24px' }} />
            </div>
            <h3 className="text-lg font-bold mb-2">{t('Pilih Paket Sendiri')}</h3>
            <p className="text-sm text-muted mb-0">{t('Kecepatan dan harga setiap paket tertera jelas di formulir pendaftaran.')}</p>
          </div>

          <div className="card p-6" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <div className="p-2.5 rounded-md w-fit mb-4" style={{ backgroundColor: 'rgba(16, 185, 129, 0.1)', color: 'var(--success)' }}>
              <ShieldCheck style={{ width: '24px', height: '24px' }} />
            </div>
            <h3 className="text-lg font-bold mb-2">{t('Tagihan Transparan')}</h3>
            <p className="text-sm text-muted mb-0">{t('Lihat tagihan, riwayat pembayaran, dan pemakaian Anda di portal pelanggan.')}</p>
          </div>

          <div className="card p-6" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <div className="p-2.5 rounded-md w-fit mb-4" style={{ backgroundColor: 'rgba(245, 158, 11, 0.1)', color: 'var(--warning)' }}>
              <HeartHandshake style={{ width: '24px', height: '24px' }} />
            </div>
            <h3 className="text-lg font-bold mb-2">{t('Dukungan Lokal')}</h3>
            <p className="text-sm text-muted mb-0">{t('Laporkan gangguan lewat portal atau WhatsApp; ditangani langsung oleh tim di daerah Anda.')}</p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="text-center py-5 text-xs text-muted w-full max-w-6xl mx-auto" style={{ borderTop: '1px solid var(--glass-border)', marginTop: '40px' }}>
        <p className="mb-0">{t('Powered by')} <strong>{t('Light.Bill')}</strong> © {new Date().getFullYear()} {t('- Solusi Manajemen ISP Terpadu.')}</p>
      </footer>

    </div>
  );
}
