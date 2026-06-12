'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, ArrowRight, ArrowLeft, Sparkles } from 'lucide-react';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import { Plan } from '@/lib/plans';

export default function PricingPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchPlans = async () => {
      try {
        const res = await fetch('/api/public/plans');
        const data = await res.json();
        if (data.success && data.plans) {
          setPlans(data.plans);
        } else {
          setError('Gagal memuat paket harga.');
        }
      } catch (err) {
        setError('Koneksi internet bermasalah.');
      } finally {
        setLoading(false);
      }
    };
    fetchPlans();
  }, []);

  const formatPrice = (price: number) => {
    if (price === 0) return 'Rp 0';
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(price);
  };

  const getPlanDetails = (planId: string) => {
    switch (planId) {
      case 'trial':
        return {
          subtitle: 'Mulai Uji Coba',
          desc: 'Evaluasi fitur lengkap secara gratis selama 14 hari.',
          features: ['Akses seluruh modul inti', 'Konektivitas router tunggal', 'Trial 14 hari penuh'],
          buttonText: 'Coba Sekarang',
          popular: false
        };
      case 'starter':
        return {
          subtitle: 'SaaS Berkembang',
          desc: 'Sempurna untuk ISP lokal skala RT/RW Net.',
          features: ['Support WhatsApp Billing', 'Portal Reseller aktif', 'Laporan laba-rugi otomatis'],
          buttonText: 'Pilih Starter',
          popular: true
        };
      case 'pro':
        return {
          subtitle: 'ISP Profesional',
          desc: 'Untuk bisnis ISP dengan jangkauan wilayah luas.',
          features: ['Monitoring OLT OPM', 'Multi-channel Failover', 'Zero-touch provisioning'],
          buttonText: 'Pilih Pro',
          popular: false
        };
      case 'enterprise':
        return {
          subtitle: 'Kemitraan Korporasi',
          desc: 'Untuk ISP skala besar dengan infrastruktur lengkap.',
          features: ['SLA Handover Aset', 'Support Premium 24/7', 'Kustom API & Integrasi'],
          buttonText: 'Pilih Enterprise',
          popular: false
        };
      default:
        return {
          subtitle: 'Kustomisasi',
          desc: 'Fitur fleksibel untuk kebutuhan Anda.',
          features: [],
          buttonText: 'Hubungi Kami',
          popular: false
        };
    }
  };

  if (loading) {
    return (
      <div className="login-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <div className="card text-center" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)', padding: '40px' }}>
          <div className="spinner mb-16" style={{ margin: '0 auto' }}></div>
          <p className="text-muted text-sm">Memuat paket penawaran...</p>
        </div>
      </div>
    );
  }

  if (error || plans.length === 0) {
    return (
      <div className="login-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: '16px' }}>
        <div className="card text-center" style={{ maxWidth: '400px', background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <div style={{ color: 'var(--danger)', fontSize: '48px', marginBottom: '16px' }}>⚠️</div>
          <h2 className="text-lg font-bold mb-8">Terjadi Kesalahan</h2>
          <p className="text-sm text-muted mb-24">{error || 'Tidak ada data paket.'}</p>
          <button className="btn btn-primary w-full" onClick={() => router.push('/')}>Kembali ke Beranda</button>
        </div>
      </div>
    );
  }

  return (
    <div className="landing-layout" style={{ minHeight: '100vh', backgroundColor: 'var(--body-bg)', color: 'var(--text-main)', paddingBottom: '80px' }}>
      
      {/* Background Orbs */}
      <div className="login-bg-effect" style={{ pointerEvents: 'none' }}>
        <div className="orb orb-1" style={{ backgroundColor: 'rgba(59, 130, 246, 0.06)' }} />
        <div className="orb orb-2" style={{ backgroundColor: 'rgba(139, 92, 246, 0.06)' }} />
      </div>

      {/* Header */}
      <header className="max-w-6xl mx-auto px-16 py-24 flex justify-between items-center">
        <button className="btn btn-ghost flex items-center gap-8 text-sm" onClick={() => router.push('/')}>
          <ArrowLeft className="w-16 h-16" />
          <span>Kembali</span>
        </button>
        <ThemeSwitcher />
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-16 py-40 text-center">
        <div className="inline-flex items-center gap-8 px-12 py-6 rounded-full mb-16 text-xs font-semibold" 
          style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)' }}>
          <Sparkles style={{ width: '12px', height: '12px', color: 'var(--warning)' }} />
          <span>Pricing Plans</span>
        </div>

        <h1 className="text-3xl md:text-5xl font-extrabold mb-16">Pilihan Paket Investasi ISP Anda</h1>
        <p className="text-muted text-base max-w-2xl mx-auto mb-60">
          Semua paket mencakup akses dasar sistem billing, pembuatan voucher hotspot, monitoring MikroTik, dan laporan bookkeeping harian.
        </p>

        {/* Pricing Grid */}
        <div className="grid md:grid-4 gap-24">
          {plans.map((plan) => {
            const details = getPlanDetails(plan.id);
            return (
              <div 
                key={plan.id} 
                className="card p-24 flex flex-col justify-between"
                style={{ 
                  background: 'var(--glass-bg)', 
                  border: details.popular ? '2px solid var(--primary)' : '1px solid var(--glass-border)',
                  transform: details.popular ? 'scale(1.03)' : 'none',
                  position: 'relative',
                  textAlign: 'left'
                }}
              >
                {details.popular && (
                  <div className="absolute top-0 right-24 transform -translate-y-1/2 bg-primary text-white text-xs font-bold px-12 py-4 rounded-full">
                    Terpopuler
                  </div>
                )}
                
                <div>
                  <span className="text-xs font-bold text-muted uppercase tracking-wider">{details.subtitle}</span>
                  <h3 className="text-lg font-extrabold mt-8 mb-4">{plan.name}</h3>
                  <p className="text-xs text-muted mb-20">{details.desc}</p>
                  
                  <div className="my-16">
                    <span className="text-2xl font-black">{formatPrice(plan.price)}</span>
                    <span className="text-xs text-muted">
                      {plan.id === 'trial' ? ' / 14 hari' : ' / bulan'}
                    </span>
                  </div>

                  {/* Limits */}
                  <div className="py-12 my-12" style={{ borderTop: '1px solid var(--border-color)', borderBottom: '1px solid var(--border-color)' }}>
                    <div className="flex justify-between text-xs mb-8">
                      <span className="text-muted">Batas Pelanggan:</span>
                      <strong className="text-main">{plan.maxCustomers}</strong>
                    </div>
                    <div className="flex justify-between text-xs mb-8">
                      <span className="text-muted">Batas Staff:</span>
                      <strong className="text-main">{plan.maxStaff}</strong>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-muted">Batas Router:</span>
                      <strong className="text-main">{plan.maxRouters}</strong>
                    </div>
                  </div>

                  {/* Custom Features */}
                  <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0 0 0', display: 'flex', flexDirection: 'column', gap: '8px' }} className="text-xs text-muted">
                    {details.features.map((f, i) => (
                      <li key={i} className="flex items-center gap-8">
                        <CheckCircle2 className="w-14 h-14 text-success flex-shrink-0" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button 
                  className={`btn ${details.popular ? 'btn-primary' : 'btn-ghost'} w-full mt-24 flex items-center justify-center gap-8`} 
                  onClick={() => router.push(`/register?plan=${plan.id}`)}
                  style={{ border: !details.popular ? '1px solid var(--border-color)' : undefined }}
                >
                  <span>{details.buttonText}</span>
                  <ArrowRight className="w-14 h-14" />
                </button>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
