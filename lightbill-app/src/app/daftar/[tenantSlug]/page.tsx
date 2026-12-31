'use client';

import { ispCountry, phoneExample } from '@/lib/isp-money';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { User, Phone, MapPin, Award, CheckCircle, AlertCircle, Sparkles, Navigation } from 'lucide-react';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useLanguage } from '@/components/LanguageProvider';
import { pppoeUsername } from '@/lib/pppoe-username';

interface PackageInfo {
  id: string;
  name: string;
  price: number;
  speed: string;
}

export default function PublicSelfRegistration() {
  const { t, money, setIsp } = useLanguage();
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;

  const [tenantName, setTenantName] = useState('ISP Partner');
  const [packages, setPackages] = useState<PackageInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  // Form State
  const [form, setForm] = useState({
    nameKtp: '',
    nickname: '',
    phone: '',
    idNumber: '',
    address: '',
    packageId: '',
    referralCode: '',
    lat: '',
    lng: '',
    notes: '',
  });

  // Fetch tenant packages
  useEffect(() => {
    const fetchInitData = async () => {
      try {
        const res = await fetch(`/api/public/${tenantSlug}/register`);
        const data = await res.json();

        if (!res.ok) {
          setError(data.error || 'Gagal memuat data registrasi ISP.');
          setLoading(false);
          return;
        }

        setIsp(data.locale);
        setTenantName(data.tenantName);
        setPackages(data.packages);
        
        // Populate referral code if available
        const urlParams = new URLSearchParams(window.location.search);
        const refParam = urlParams.get('ref') || (localStorage.getItem('lnb_referral_tenant_slug') === tenantSlug && localStorage.getItem('lnb_referral_code')) || '';
        
        setForm(prev => ({ 
          ...prev, 
          packageId: data.packages.length > 0 ? data.packages[0].id : '',
          referralCode: refParam.toUpperCase()
        }));
      } catch {
        setError('Terjadi kesalahan koneksi saat mengambil data ISP.');
      } finally {
        setLoading(false);
      }
    };

    fetchInitData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- changing the language must not reset the form
  }, [tenantSlug]);


  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setForm(prev => ({ ...prev, [name]: value }));
  };

  const handleNicknameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Normalize nickname to letters and numbers only, lowercase
    const normalized = e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '');
    setForm(prev => ({ ...prev, nickname: normalized }));
  };

  const handleIdNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Normalize ID number to digits only
    const normalized = ispCountry() === 'ID' ? e.target.value.replace(/[^0-9]/g, '').slice(0, 16) : e.target.value.slice(0, 40);
    setForm(prev => ({ ...prev, idNumber: normalized }));
  };

  const grabLocation = () => {
    if (!navigator.geolocation) {
      alert(t('Browser Anda tidak mendukung deteksi lokasi.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setForm(prev => ({
          ...prev,
          lat: position.coords.latitude.toFixed(6),
          lng: position.coords.longitude.toFixed(6),
        }));
      },
      () => {
        alert(t('Gagal mendapatkan lokasi. Pastikan izin lokasi telah aktif.'));
      }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    // Validations
    if (!form.nameKtp || !form.nickname || !form.phone || !form.idNumber || !form.address || !form.packageId) {
      setError('Harap isi semua kolom wajib.');
      return;
    }

    if (ispCountry() === 'ID' && form.idNumber.length < 16) {
      setError('Nomor NIK KTP harus 16 digit.');
      return;
    }

    setSubmitLoading(true);

    try {
      const res = await fetch(`/api/public/${tenantSlug}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Terjadi kesalahan saat pendaftaran.');
        setSubmitLoading(false);
        return;
      }

      setSuccess(true);
    } catch {
      setError('Gagal mengirim pendaftaran. Periksa koneksi internet Anda.');
    } finally {
      setSubmitLoading(false);
    }
  };

  // Generate preview of PPPoE Username
  const indonesia = ispCountry() === 'ID';
  const pppoeUserPreview = form.nickname && form.idNumber.length >= (indonesia ? 12 : 3)
    ? pppoeUsername(form.nickname, form.idNumber)
    : 'Isi nama panggilan dan nomor identitas';

  if (loading) {
    return (
      <div className="login-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <div className="card text-center" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)', padding: '40px' }}>
          <div className="spinner mb-4" style={{ margin: '0 auto 16px' }}></div>
          <p className="text-muted">{t('Memuat data registrasi')} {tenantName}...</p>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div className="login-page" style={{ padding: '24px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <div className="login-bg-effect">
          <div className="orb orb-1" />
          <div className="orb orb-2" />
        </div>

        <div className="card text-center" style={{ width: '100%', maxWidth: '500px', background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)', zIndex: 1 }}>
          <CheckCircle className="mb-4" style={{ width: '64px', height: '64px', color: 'var(--success)', margin: '0 auto 16px' }} />
          <h2 className="text-2xl font-bold mb-2">{t('Pendaftaran Berhasil!')}</h2>
          <p className="text-sm text-muted mb-6">
            {t('Pengajuan pendaftaran Anda di')} <strong>{tenantName}</strong> {t('telah diterima dan sedang menunggu persetujuan admin.')}
          </p>

          <div className="p-4 rounded-md mb-6 text-left" style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)' }}>
            <p className="text-xs text-muted mb-1">{t('Nama Pelanggan:')}</p>
            <p className="font-semibold text-sm mb-3">{form.nameKtp}</p>

            <p className="text-xs text-muted mb-1">{t('Rencana Username PPPoE:')}</p>
            <p className="font-mono text-sm mb-3" style={{ color: 'var(--primary-clr)' }}>{pppoeUserPreview}</p>

            <p className="text-xs text-muted mb-1">{t('No. WhatsApp:')}</p>
            <p className="font-semibold text-sm mb-3">{form.phone}</p>

            <p className="text-xs text-muted mb-1">{t('Alamat Pemasangan:')}</p>
            <p className="font-semibold text-sm text-muted mb-0">{form.address}</p>
          </div>

          <div className="flex flex-col gap-2">
            <button
              className="btn btn-primary"
              onClick={() => router.push(`/bayar/${tenantSlug}`)}
              style={{ width: '100%' }}
            >
              {t('Kembali ke Portal Tagihan')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="login-page" style={{ padding: '24px 16px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', minHeight: '100vh', overflowY: 'auto' }}>
      <div className="login-theme-wrapper" style={{ alignSelf: 'flex-end', marginBottom: '16px' }}>
        <LanguageSwitcher />
        <ThemeSwitcher />
      </div>

      <div className="login-bg-effect">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="orb orb-3" />
      </div>

      <div style={{ width: '100%', maxWidth: '600px', zIndex: 1, margin: '0 auto 80px' }}>
        <div className="card" style={{ background: 'var(--glass-bg)', backdropFilter: 'blur(20px)', border: '1px solid var(--glass-border)' }}>
          <div className="flex items-center gap-3 mb-5 pb-4" style={{ borderBottom: '1px solid var(--glass-border)' }}>
            <div className="sidebar-brand-icon" style={{ width: '48px', height: '48px', fontSize: '18px' }}>
              ⚡
            </div>
            <div>
              <h1 className="text-xl font-bold mb-0">{t('Registrasi Mandiri')}</h1>
              <p className="text-xs text-muted">{t('Gabung Sebagai Pelanggan Baru di')} {tenantName}</p>
            </div>
          </div>

          {error && (
            <div className="login-error mb-5 flex items-start gap-2" style={{ margin: '0 0 20px 0' }}>
              <AlertCircle className="shrink-0" style={{ width: '16px', height: '16px', marginTop: '2px' }} />
              <span>{t(error)}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="grid-2 gap-4">
              <div className="form-group">
                <label className="form-label font-semibold flex items-center gap-1.5">
                  <User style={{ width: '14px', height: '14px' }} />
                  <span>{t('Nama Lengkap (Sesuai')} {indonesia ? t('KTP') : t('Identitas')}) <span className="text-danger">*</span></span>
                </label>
                <input
                  name="nameKtp"
                  className="form-input"
                  placeholder={t('Contoh: Budi Santoso')}
                  value={form.nameKtp}
                  onChange={handleInputChange}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label font-semibold flex items-center gap-1.5">
                  <User style={{ width: '14px', height: '14px' }} />
                  <span>{t('Nama Panggilan')} <span className="text-danger">*</span></span>
                </label>
                <input
                  name="nickname"
                  className="form-input"
                  placeholder={t('Contoh: budi')}
                  value={form.nickname}
                  onChange={handleNicknameChange}
                  required
                />
                <span className="text-xxs text-muted block mt-1">{t('Hanya huruf kecil dan angka.')}</span>
              </div>
            </div>

            <div className="grid-2 gap-4">
              <div className="form-group">
                <label className="form-label font-semibold flex items-center gap-1.5">
                  <Phone style={{ width: '14px', height: '14px' }} />
                  <span>{t('Nomor WhatsApp Aktif')} <span className="text-danger">*</span></span>
                </label>
                <input
                  name="phone"
                  className="form-input"
                  placeholder={t('Contoh: {example}', { example: t(phoneExample()) })}
                  value={form.phone}
                  onChange={handleInputChange}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label font-semibold flex items-center gap-1.5">
                  <Award style={{ width: '14px', height: '14px' }} />
                  <span>{indonesia ? t('Nomor NIK KTP') : t('Nomor Identitas')} <span className="text-danger">*</span></span>
                </label>
                <input
                  name="idNumber"
                  className="form-input"
                  placeholder={indonesia ? t('16 Digit Nomor KTP') : t('Nomor identitas resmi')}
                  value={form.idNumber}
                  onChange={handleIdNumberChange}
                  required
                />
                {indonesia && <span className="text-xxs text-muted block mt-1">{t('Harus tepat 16 digit angka.')}</span>}
              </div>
            </div>

            <div className="form-group">
              <label className="form-label font-semibold flex items-center gap-1.5">
                <MapPin style={{ width: '14px', height: '14px' }} />
                <span>{t('Alamat Lengkap Pemasangan')} <span className="text-danger">*</span></span>
              </label>
              <textarea
                name="address"
                className="form-input"
                rows={3}
                placeholder={t('Tuliskan nama jalan, RT/RW, nomor rumah, kelurahan, kecamatan')}
                value={form.address}
                onChange={handleInputChange}
                required
              />
            </div>

            <div className="grid-2 gap-4">
              <div className="form-group">
                <label className="form-label font-semibold">{t('Paket Layanan Yang Diinginkan')} <span className="text-danger">*</span></label>
                <select
                  name="packageId"
                  className="form-input"
                  value={form.packageId}
                  onChange={handleInputChange}
                  required
                >
                  {packages.map(pkg => (
                    <option key={pkg.id} value={pkg.id}>
                      {pkg.name} - {pkg.speed} ({money(pkg.price)}{t('/bln)')}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label font-semibold flex items-center gap-1.5">
                  <Sparkles style={{ width: '14px', height: '14px', color: 'var(--warning)' }} />
                  <span>{t('Kode Referral (Opsional)')}</span>
                </label>
                <input
                  name="referralCode"
                  className="form-input text-primary font-bold"
                  placeholder={t('Contoh: REF-XXXX-YYYY')}
                  value={form.referralCode}
                  onChange={e => setForm(prev => ({ ...prev, referralCode: e.target.value.trim().toUpperCase() }))}
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label font-semibold">{t('Koordinat Lokasi Pemasangan (Opsional)')}</label>
              <div className="flex gap-2">
                <div style={{ flex: 1 }}>
                  <input
                    name="lat"
                    className="form-input"
                    placeholder={t('Latitude (Garis Lintang)')}
                    value={form.lat}
                    onChange={handleInputChange}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <input
                    name="lng"
                    className="form-input"
                    placeholder={t('Longitude (Garis Bujur)')}
                    value={form.lng}
                    onChange={handleInputChange}
                  />
                </div>
                <button
                  type="button"
                  onClick={grabLocation}
                  className="btn btn-secondary flex items-center gap-1.5"
                  style={{ whiteSpace: 'nowrap' }}
                >
                  <Navigation style={{ width: '14px', height: '14px' }} />
                  <span>{t('Dapatkan Lokasi')}</span>
                </button>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label font-semibold">{t('Catatan Tambahan (Opsional)')}</label>
              <textarea
                name="notes"
                className="form-input"
                rows={2}
                placeholder={t('Catatan detail penunjuk arah rumah, warna cat rumah, dsb...')}
                value={form.notes}
                onChange={handleInputChange}
              />
            </div>

            {/* PREVIEW ACCOUNT */}
            <div className="p-4 rounded-md" style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px dashed var(--glass-border)' }}>
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">{t('Informasi Akun Internet Anda Nanti')}</h3>
              <div className="flex justify-between items-center text-xs">
                <span>{t('Rencana Username PPPoE:')}</span>
                <span className="font-mono font-bold text-primary">{pppoeUserPreview}</span>
              </div>
            </div>

            <div className="flex gap-3 mt-3">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => router.push(`/bayar/${tenantSlug}`)}
                style={{ flex: 1 }}
              >
                {t('Batal')}
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitLoading}
                style={{ flex: 2 }}
              >
                {submitLoading ? t('Mengirim Pendaftaran...') : t('Kirim Pendaftaran')}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
