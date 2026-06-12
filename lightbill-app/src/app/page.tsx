'use client';
import { useRouter } from 'next/navigation';
import { 
  Zap, Wifi, Users, BarChart3, ShieldCheck, HeartHandshake, 
  ArrowRight, Shield, Layers, RefreshCw, Sparkles, CheckCircle2 
} from 'lucide-react';
import ThemeSwitcher from '@/components/ThemeSwitcher';

export default function LandingPage() {
  const router = useRouter();

  const features = [
    {
      icon: <Wifi className="w-24 h-24" style={{ color: 'var(--primary)' }} />,
      title: 'Radius & Hotspot Voucher',
      desc: 'Kelola voucher hotspot dengan bandwidth manager terintegrasi MikroTik secara otomatis.'
    },
    {
      icon: <Layers className="w-24 h-24" style={{ color: 'var(--success)' }} />,
      title: 'Integrasi OLT GPON/EPON',
      desc: 'Pantau redaman OLT, status ONT, hingga zero-touch provisioning langsung dari sistem.'
    },
    {
      icon: <Users className="w-24 h-24" style={{ color: 'var(--warning)' }} />,
      title: 'Portal Reseller & Mitra',
      desc: 'Beri akses reseller untuk top-up deposit secara mandiri dan menjual voucher dengan komisi.'
    },
    {
      icon: <BarChart3 className="w-24 h-24" style={{ color: 'var(--info)' }} />,
      title: 'Keuangan & Bookkeeping',
      desc: 'Laporan laba-rugi otomatis, pencatatan kas masuk/keluar, dan integrasi tagihan bulanan.'
    },
    {
      icon: <Shield className="w-24 h-24" style={{ color: 'var(--danger)' }} />,
      title: 'Multi-Channel Failover',
      desc: 'Monitoring router dengan failover cerdas via VPN, Tunnel, dan IP publik dinamis.'
    },
    {
      icon: <RefreshCw className="w-24 h-24" style={{ color: 'var(--primary-light)' }} />,
      title: 'Isolir Otomatis',
      desc: 'Sistem pengingat tagihan otomatis lewat WhatsApp dan penonaktifan internet pelanggan telat bayar.'
    }
  ];

  return (
    <div className="landing-layout" style={{ 
      minHeight: '100vh', 
      backgroundColor: 'var(--body-bg)', 
      color: 'var(--text-main)', 
      position: 'relative', 
      overflow: 'hidden' 
    }}>
      
      {/* Background Orbs */}
      <div className="login-bg-effect" style={{ pointerEvents: 'none' }}>
        <div className="orb orb-1" style={{ backgroundColor: 'rgba(59, 130, 246, 0.08)' }} />
        <div className="orb orb-2" style={{ backgroundColor: 'rgba(139, 92, 246, 0.08)' }} />
        <div className="orb orb-3" style={{ backgroundColor: 'rgba(16, 185, 129, 0.05)' }} />
      </div>

      {/* Header / Navbar */}
      <header style={{ 
        borderBottom: '1px solid var(--border-color)', 
        backdropFilter: 'blur(16px)', 
        backgroundColor: 'rgba(15, 23, 42, 0.6)', 
        position: 'sticky', 
        top: 0, 
        zIndex: 50 
      }}>
        <div className="max-w-6xl mx-auto px-16 py-12 flex justify-between items-center">
          <div className="flex items-center gap-12">
            <img src="/Logo Light.Bill.png" alt="Light.Bill Logo" style={{ height: '36px', width: '36px', objectFit: 'contain' }} />
            <span style={{ fontSize: '18px', fontWeight: 800, letterSpacing: '-0.5px' }}>
              Light<span style={{ color: 'var(--primary)' }}>.Bill</span>
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-24 text-sm font-semibold">
            <a href="#fitur" style={{ color: 'var(--text-muted)', textDecoration: 'none', transition: 'color 0.2s' }}>Fitur</a>
            <a href="#pricing" style={{ color: 'var(--text-muted)', textDecoration: 'none', transition: 'color 0.2s' }}>Harga</a>
            <a href="https://lightbill.my.id/docs" style={{ color: 'var(--text-muted)', textDecoration: 'none', transition: 'color 0.2s' }}>Dokumentasi</a>
          </nav>

          <div className="flex items-center gap-12">
            <ThemeSwitcher />
            <button 
              className="btn btn-ghost btn-sm" 
              onClick={() => router.push('/login')}
              style={{ fontWeight: 600 }}
            >
              Masuk
            </button>
            <button 
              className="btn btn-primary btn-sm" 
              onClick={() => router.push('/register')}
              style={{ fontWeight: 700 }}
            >
              Coba Gratis
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-6xl mx-auto px-16 pt-80 pb-60 text-center relative z-10">
        <div className="inline-flex items-center gap-8 px-12 py-6 rounded-full mb-24 text-xs font-semibold" 
          style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)' }}>
          <Sparkles style={{ width: '14px', height: '14px', color: 'var(--warning)' }} />
          <span>Solusi Billing ISP SaaS Modern Nomor 1 di Indonesia</span>
        </div>

        <h1 className="text-4xl md:text-6xl font-extrabold tracking-tight mb-24 leading-tight" style={{ maxWidth: '900px', margin: '0 auto 24px auto' }}>
          Kelola ISP Anda Lebih Mudah, <span style={{ 
            background: 'linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%)', 
            WebkitBackgroundClip: 'text', 
            WebkitTextFillColor: 'transparent' 
          }}>Otomatis & Terpusat</span>
        </h1>

        <p className="text-lg text-muted mb-36" style={{ maxWidth: '650px', margin: '0 auto 36px auto', lineHeight: 1.6 }}>
          Sistem SaaS manajemen ISP billing terintegrasi MikroTik & OLT. Dilengkapi portal reseller, notifikasi isolir WhatsApp, payment gateway otomatis, dan pembukuan kasir.
        </p>

        <div className="flex flex-wrap justify-center gap-16">
          <button 
            className="btn btn-primary btn-lg flex items-center gap-8 py-16 px-32" 
            onClick={() => router.push('/register')}
            style={{ fontSize: '16px', fontWeight: 700 }}
          >
            <span>Mulai 14 Hari Trial Gratis</span>
            <ArrowRight className="w-18 h-18" />
          </button>
          <a href="#fitur" className="btn btn-ghost btn-lg py-16 px-32" style={{ fontSize: '16px', fontWeight: 600, border: '1px solid var(--border-color)' }}>
            Lihat Fitur Lengkap
          </a>
        </div>

        {/* Dashboard Mockup */}
        <div className="mt-60 rounded-xl p-8" style={{ 
          background: 'rgba(255,255,255,0.02)', 
          border: '1px solid var(--border-color)', 
          backdropFilter: 'blur(8px)',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)'
        }}>
          <img 
            src="/dashboard-mockup.png" 
            alt="Light.Bill Dashboard Mockup" 
            style={{ width: '100%', borderRadius: '8px', display: 'block' }}
            onError={(e) => {
              // Fallback if image doesn't exist
              e.currentTarget.style.display = 'none';
            }}
          />
          <div className="p-40 text-center text-sm text-muted" style={{ border: '2px dashed var(--border-color)', borderRadius: '8px', background: 'rgba(0,0,0,0.2)' }}>
            ⚡ <strong>Konektivitas Handal & Cerdas</strong> — Mengelola ribuan pelanggan PPPoE & Hotspot secara real-time.
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section id="fitur" className="max-w-6xl mx-auto px-16 py-80 relative z-10" style={{ borderTop: '1px solid var(--border-color)' }}>
        <div className="text-center mb-60">
          <h2 className="text-3xl font-extrabold mb-12">Fitur Unggulan Terbaik</h2>
          <p className="text-muted" style={{ maxWidth: '500px', margin: '0 auto' }}>
            Segala yang Anda butuhkan untuk menjalankan bisnis ISP skala RT/RW Net maupun Corporate.
          </p>
        </div>

        <div className="grid md:grid-3 gap-24">
          {features.map((feat, index) => (
            <div key={index} className="card p-24" style={{ 
              background: 'var(--glass-bg)', 
              border: '1px solid var(--glass-border)', 
              backdropFilter: 'blur(20px)',
              transition: 'transform 0.2s',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div className="p-12 rounded-lg w-fit" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border-color)' }}>
                {feat.icon}
              </div>
              <h3 className="text-lg font-bold" style={{ margin: '8px 0 0 0' }}>{feat.title}</h3>
              <p className="text-sm text-muted mb-0" style={{ lineHeight: 1.5 }}>{feat.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing Section */}
      <section id="pricing" className="max-w-6xl mx-auto px-16 py-80 relative z-10" style={{ borderTop: '1px solid var(--border-color)' }}>
        <div className="text-center mb-60">
          <h2 className="text-3xl font-extrabold mb-12">Pilihan Paket Fleksibel</h2>
          <p className="text-muted" style={{ maxWidth: '500px', margin: '0 auto' }}>
            Pilih paket yang paling sesuai dengan kapasitas jaringan dan target pertumbuhan ISP Anda.
          </p>
        </div>

        <div className="grid md:grid-3 gap-32 max-w-5xl mx-auto">
          {/* Plan 1: Trial */}
          <div className="card p-32 flex flex-col justify-between" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <div>
              <span className="text-xs font-bold text-muted uppercase tracking-wider">Mulai Eksplorasi</span>
              <h3 className="text-xl font-extrabold mt-8 mb-4">Trial Gratis</h3>
              <p className="text-sm text-muted">Evaluasi fitur lengkap selama 14 hari.</p>
              <div className="my-24">
                <span className="text-3xl font-black">Rp 0</span>
                <span className="text-xs text-muted"> / 14 hari</span>
              </div>
              <ul style={{ listStyle: 'none', padding: 0, margin: '24px 0 0 0', display: 'flex', flexDirection: 'column', gap: '12px' }} className="text-sm text-muted">
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Maks. 50 Pelanggan</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Maks. 3 Akun Staff</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Maks. 2 Router MikroTik</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Layanan Hotspot & OLT</li>
              </ul>
            </div>
            <button className="btn btn-ghost w-full mt-32" onClick={() => router.push('/register')} style={{ border: '1px solid var(--border-color)' }}>
              Coba Gratis
            </button>
          </div>

          {/* Plan 2: Starter */}
          <div className="card p-32 flex flex-col justify-between" style={{ 
            background: 'var(--glass-bg)', 
            border: '2px solid var(--primary)', 
            position: 'relative',
            transform: 'scale(1.03)'
          }}>
            <div className="absolute top-0 right-32 transform -translate-y-1/2 bg-primary text-white text-xs font-bold px-12 py-4 rounded-full">
              Terpopuler
            </div>
            <div>
              <span className="text-xs font-bold text-primary uppercase tracking-wider">Tumbuh Bersama</span>
              <h3 className="text-xl font-extrabold mt-8 mb-4">Starter Pack</h3>
              <p className="text-sm text-muted">Sempurna untuk ISP lokal berkembang.</p>
              <div className="my-24">
                <span className="text-3xl font-black">Rp 200.000</span>
                <span className="text-xs text-muted"> / bulan</span>
              </div>
              <ul style={{ listStyle: 'none', padding: 0, margin: '24px 0 0 0', display: 'flex', flexDirection: 'column', gap: '12px' }} className="text-sm">
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Maks. 200 Pelanggan</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Maks. 5 Akun Staff</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Maks. 3 Router MikroTik</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Support WhatsApp Billing</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Portal Reseller Aktif</li>
              </ul>
            </div>
            <button className="btn btn-primary w-full mt-32" onClick={() => router.push('/register')}>
              Daftar Starter
            </button>
          </div>

          {/* Plan 3: Pro */}
          <div className="card p-32 flex flex-col justify-between" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <div>
              <span className="text-xs font-bold text-muted uppercase tracking-wider">Skala Besar</span>
              <h3 className="text-xl font-extrabold mt-8 mb-4">Pro Plan</h3>
              <p className="text-sm text-muted">Untuk ISP korporasi dan jaringan luas.</p>
              <div className="my-24">
                <span className="text-3xl font-black">Rp 500.000</span>
                <span className="text-xs text-muted"> / bulan</span>
              </div>
              <ul style={{ listStyle: 'none', padding: 0, margin: '24px 0 0 0', display: 'flex', flexDirection: 'column', gap: '12px' }} className="text-sm text-muted">
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Maks. 1.000 Pelanggan</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Maks. 15 Akun Staff</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Maks. 10 Router MikroTik</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> Monitoring OLT Tingkat Tinggi</li>
                <li className="flex items-center gap-8"><CheckCircle2 className="w-16 h-16 text-success" /> API Webhook Kustom</li>
              </ul>
            </div>
            <button className="btn btn-ghost w-full mt-32" onClick={() => router.push('/register')} style={{ border: '1px solid var(--border-color)' }}>
              Daftar Pro
            </button>
          </div>
        </div>
      </section>

      {/* CTA Footer */}
      <section className="text-center py-80 px-16 relative z-10" style={{ 
        borderTop: '1px solid var(--border-color)',
        background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(59,130,246,0.02) 100%)'
      }}>
        <h2 className="text-3xl font-extrabold mb-16">Siap Mengembangkan ISP Anda?</h2>
        <p className="text-muted mb-32" style={{ maxWidth: '600px', margin: '0 auto 32px' }}>
          Dapatkan uji coba gratis selama 14 hari penuh tanpa kartu kredit. Batalkan kapan saja.
        </p>
        <button className="btn btn-primary btn-lg py-16 px-40 font-bold" onClick={() => router.push('/register')}>
          Mulai Uji Coba Sekarang
        </button>
      </section>

      {/* Footer */}
      <footer className="text-center py-32 text-xs text-muted" style={{ borderTop: '1px solid var(--border-color)' }}>
        <p className="mb-0">© {new Date().getFullYear()} Light.Bill. Seluruh Hak Cipta Dilindungi Undang-Undang.</p>
      </footer>

    </div>
  );
}
