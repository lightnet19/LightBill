'use client';
import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Sparkles, ArrowRight, ArrowLeft, Check, AlertTriangle, Loader2 } from 'lucide-react';
import ThemeSwitcher from '@/components/ThemeSwitcher';

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const planParam = searchParams.get('plan') || 'trial';

  // Form State
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [selectedPlan, setSelectedPlan] = useState(planParam);

  // Validation States
  const [slugChecking, setSlugChecking] = useState(false);
  const [slugAvailable, setSlugAvailable] = useState<boolean | null>(null);
  const [slugMessage, setSlugMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  // Debounce slug availability check
  useEffect(() => {
    if (!slug) {
      setSlugAvailable(null);
      setSlugMessage('');
      return;
    }

    const clean = slug.toLowerCase().replace(/[^a-z0-9-]/g, '').trim();
    if (clean !== slug) {
      setSlug(clean);
      return;
    }

    if (clean.length < 3) {
      setSlugAvailable(false);
      setSlugMessage('Minimal 3 karakter alfanumerik');
      return;
    }

    const checkTimeout = setTimeout(async () => {
      setSlugChecking(true);
      try {
        const res = await fetch(`/api/public/check-slug?slug=${clean}`);
        const data = await res.json();
        setSlugAvailable(data.available);
        setSlugMessage(data.available ? 'Slug tersedia!' : 'Slug sudah digunakan ISP lain.');
      } catch (err) {
        setSlugAvailable(null);
        setSlugMessage('');
      } finally {
        setSlugChecking(false);
      }
    }, 500);

    return () => clearTimeout(checkTimeout);
  }, [slug]);

  // Synchronize plan state if url parameter changes
  useEffect(() => {
    if (planParam) {
      setSelectedPlan(planParam);
    }
  }, [planParam]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormSuccess('');

    if (slugAvailable === false) {
      setFormError('Silakan pilih slug unik lainnya.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/platform/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          slug,
          phone,
          adminName,
          adminUsername,
          adminPassword,
          plan: selectedPlan
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setFormError(data.error || 'Gagal mendaftarkan ISP Anda.');
        setLoading(false);
        return;
      }

      setFormSuccess('Registrasi Berhasil! Mengalihkan ke halaman masuk...');
      
      // Store referral code if it exists in local storage
      const savedRef = localStorage.getItem('lnb_referral_code');
      if (savedRef) {
        localStorage.removeItem('lnb_referral_code');
      }

      setTimeout(() => {
        router.push(data.redirectUrl || `/t/${slug}/login`);
      }, 2000);

    } catch (err) {
      setFormError('Terjadi kesalahan koneksi internet.');
      setLoading(false);
    }
  };

  const autoSuggestSlug = (val: string) => {
    const formatted = val.toLowerCase().replace(/[^a-z0-9-]/g, '').trim();
    setSlug(formatted);
  };

  return (
    <div className="login-page" style={{ padding: '40px 16px', display: 'flex', flexDirection: 'column', minHeight: '100vh', justifyContent: 'center' }}>
      
      {/* Theme Switcher Wrapper */}
      <div style={{ position: 'absolute', top: '24px', right: '24px', zIndex: 50 }}>
        <ThemeSwitcher />
      </div>

      <div className="login-bg-effect" style={{ pointerEvents: 'none' }}>
        <div className="orb orb-1" style={{ backgroundColor: 'rgba(59, 130, 246, 0.08)' }} />
        <div className="orb orb-2" style={{ backgroundColor: 'rgba(139, 92, 246, 0.08)' }} />
      </div>

      {/* Main card container */}
      <div className="card" style={{ 
        maxWidth: '600px', 
        width: '100%', 
        margin: '0 auto', 
        background: 'var(--glass-bg)', 
        border: '1px solid var(--glass-border)', 
        backdropFilter: 'blur(20px)',
        padding: '32px'
      }}>
        
        {/* Back Link */}
        <button className="btn btn-ghost flex items-center gap-8 text-xs mb-20" onClick={() => router.push('/pricing')} style={{ paddingLeft: 0 }}>
          <ArrowLeft className="w-14 h-14" />
          <span>Kembali ke Pilihan Paket</span>
        </button>

        {/* Brand Header */}
        <div className="text-center mb-28">
          <img src="/Logo Light.Bill.png" alt="Light.Bill Logo" style={{ width: '48px', height: '48px', objectFit: 'contain', margin: '0 auto 12px auto' }} />
          <h2 className="text-2xl font-bold tracking-tight">Daftarkan ISP Baru Anda</h2>
          <p className="text-sm text-muted">Mulai operasional ISP modern dengan manajemen otomatis.</p>
        </div>

        {formError && (
          <div className="alert alert-danger mb-20 flex items-center gap-8 text-sm py-12 px-16 rounded-lg" style={{ background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)', color: 'var(--danger)' }}>
            <AlertTriangle className="w-16 h-16 flex-shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {formSuccess && (
          <div className="alert alert-success mb-20 flex items-center gap-8 text-sm py-12 px-16 rounded-lg" style={{ background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.2)', color: 'var(--success)' }}>
            <Check className="w-16 h-16 flex-shrink-0" />
            <span>{formSuccess}</span>
          </div>
        )}

        <form onSubmit={handleRegister} className="flex flex-col gap-16">
          
          {/* Plan selector (Visual Badge) */}
          <div className="form-group">
            <label className="form-label text-xs font-bold text-muted uppercase">Paket Langganan Terpilih</label>
            <div className="flex gap-12 mt-4">
              {['trial', 'starter', 'pro', 'enterprise'].map((p) => (
                <button 
                  key={p} 
                  type="button"
                  className={`btn btn-sm ${selectedPlan === p ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setSelectedPlan(p)}
                  style={{ 
                    flex: 1, 
                    fontSize: '11px', 
                    textTransform: 'uppercase', 
                    fontWeight: 700,
                    border: selectedPlan !== p ? '1px solid var(--border-color)' : undefined
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="grid md:grid-2 gap-16">
            {/* ISP Name */}
            <div className="form-group">
              <label className="form-label">Nama ISP / Tenant</label>
              <input 
                className="form-input" 
                type="text" 
                placeholder="misal: NetSpeed Indonesia" 
                value={name} 
                onChange={(e) => {
                  setName(e.target.value);
                  if (!slug) autoSuggestSlug(e.target.value);
                }} 
                required 
              />
            </div>

            {/* Slug */}
            <div className="form-group">
              <label className="form-label">URL Slug ISP</label>
              <input 
                className="form-input" 
                type="text" 
                placeholder="misal: netspeed" 
                value={slug} 
                onChange={(e) => autoSuggestSlug(e.target.value)} 
                required 
              />
              <div className="flex justify-between items-center mt-4" style={{ minHeight: '16px' }}>
                <span className="text-xs text-muted">
                  Alamat URL: <strong>/{slug || '...'}</strong>
                </span>
                
                {slugChecking && (
                  <span className="text-xs text-muted flex items-center gap-4">
                    <Loader2 className="w-12 h-12 animate-spin" />
                    <span>Mengecek...</span>
                  </span>
                )}
                
                {!slugChecking && slugAvailable !== null && (
                  <span className={`text-xs ${slugAvailable ? 'text-success' : 'text-danger'}`} style={{ fontWeight: 600 }}>
                    {slugMessage}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid md:grid-2 gap-16">
            {/* Owner Name */}
            <div className="form-group">
              <label className="form-label">Nama Lengkap Pemilik (Owner)</label>
              <input 
                className="form-input" 
                type="text" 
                placeholder="Nama Anda" 
                value={adminName} 
                onChange={(e) => setAdminName(e.target.value)} 
                required 
              />
            </div>

            {/* Owner Phone */}
            <div className="form-group">
              <label className="form-label">Nomor WhatsApp Aktif</label>
              <input 
                className="form-input" 
                type="tel" 
                placeholder="misal: 081234567890" 
                value={phone} 
                onChange={(e) => setPhone(e.target.value)} 
                required 
              />
            </div>
          </div>

          <div className="grid md:grid-2 gap-16">
            {/* Owner Username */}
            <div className="form-group">
              <label className="form-label">Username Login Owner</label>
              <input 
                className="form-input" 
                type="text" 
                placeholder="Username login admin" 
                value={adminUsername} 
                onChange={(e) => setAdminUsername(e.target.value)} 
                required 
              />
            </div>

            {/* Owner Password */}
            <div className="form-group">
              <label className="form-label">Password Login Owner</label>
              <input 
                className="form-input" 
                type="password" 
                placeholder="Password aman" 
                value={adminPassword} 
                onChange={(e) => setAdminPassword(e.target.value)} 
                required 
              />
            </div>
          </div>

          {/* URL Preview Box */}
          <div className="p-16 rounded-lg" style={{ background: 'rgba(0,0,0,0.15)', border: '1px dashed var(--border-color)' }}>
            <h4 style={{ margin: '0 0 4px 0', fontSize: '12px', fontWeight: 'bold' }}>Situs Login ISP Anda:</h4>
            <code style={{ fontSize: '13px', color: 'var(--primary-light)' }}>
              lightbill.my.id/t/{slug || 'nama-isp-anda'}/login
            </code>
          </div>

          {/* Submit Button */}
          <button 
            type="submit" 
            className="btn btn-primary w-full py-16 font-bold flex items-center justify-center gap-8 mt-12"
            disabled={loading || slugChecking || slugAvailable === false}
          >
            <span>{loading ? 'Mendaftarkan Layanan...' : 'Daftar & Mulai Sekarang'}</span>
            {!loading && <ArrowRight className="w-18 h-18" />}
          </button>

        </form>

        <div className="text-center mt-24 text-xs text-muted">
          Sudah punya akun platform? <a href="/login" style={{ color: 'var(--primary)', fontWeight: 600 }}>Masuk Platform Admin</a>
        </div>

      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={
      <div className="login-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <div className="card text-center" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)', padding: '40px' }}>
          <div className="spinner mb-16" style={{ margin: '0 auto' }}></div>
          <p className="text-muted text-sm">Menyiapkan form pendaftaran...</p>
        </div>
      </div>
    }>
      <RegisterForm />
    </Suspense>
  );
}
