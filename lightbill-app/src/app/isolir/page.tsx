'use client';
import { useState, useEffect, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useLanguage } from '@/components/LanguageProvider';

interface CustomerData {
  id: string;
  name: string;
  packageName: string;
  packageSpeed: string;
  /** Stopped at their own request, not for unpaid bills. */
  paused: boolean;
}

interface TenantData {
  name: string;
  phone: string | null;
}

interface InvoiceData {
  id: string;
  period: string;
  amount: number;
  dueDate: string;
  paymentUrl: string | null;
  status: string;
}

export default function IsolirPage() {
  const { t, money, period, date, setIsp } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [clientIp, setClientIp] = useState('');
  const [customer, setCustomer] = useState<CustomerData | null>(null);
  const [tenant, setTenant] = useState<TenantData | null>(null);
  const [invoices, setInvoices] = useState<InvoiceData[]>([]);
  const [totalUnpaid, setTotalUnpaid] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [phone4, setPhone4] = useState('');
  const [searchError, setSearchError] = useState('');
  const [searching, setSearching] = useState(false);

  const fetchIsolirData = async (query?: string) => {
    if (query) {
      setSearching(true);
      setSearchError('');
    } else {
      setLoading(true);
    }

    try {
      const url = query 
        ? `/api/isolir/lookup?query=${encodeURIComponent(query)}&phone4=${encodeURIComponent(phone4)}`
        : '/api/isolir/lookup';

      const res = await fetch(url);
      const data = await res.json();

      if (res.ok && data.found) {
        setIsp(data.tenant);
        setCustomer(data.customer);
        setTenant(data.tenant);
        setInvoices(data.invoices);
        setTotalUnpaid(data.totalUnpaid);
        setClientIp(data.ip || '');
        return;
      }
      if (data.tenant) {
        setIsp(data.tenant);
        setTenant(data.tenant);
      }
      if (query) {
        setSearchError(data.error || data.message || 'Pelanggan tidak ditemukan.');
      } else {
        setClientIp(data.ip || '');
      }
    } catch (err) {
      console.error(err);
      if (query) {
        setSearchError('Terjadi kesalahan koneksi.');
      }
    } finally {
      setLoading(false);
      setSearching(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    if (phone4.length !== 4) {
      setSearchError('Masukkan 4 digit terakhir nomor HP yang terdaftar.');
      return;
    }
    fetchIsolirData(searchQuery.trim());
  };

  const getWaLink = () => {
    if (!tenant?.phone) return null;
    const message = customer
      ? t(customer.paused
        ? 'Halo Admin {isp}, saya ingin mengaktifkan kembali internet untuk pelanggan atas nama {name} (ID: {id}).'
        : 'Halo Admin {isp}, saya ingin konfirmasi pembayaran internet untuk pelanggan atas nama {name} (ID: {id}).', { isp: tenant.name, name: customer.name, id: customer.id })
      : t('Halo Admin {isp}, saya ingin bertanya tentang status isolir internet saya.', { isp: tenant.name });

    return `https://wa.me/${tenant.phone}?text=${encodeURIComponent(message)}`;
  };

  const waLink = getWaLink();

  const loadOnMount = useEffectEvent(() => {
    fetchIsolirData();
  });
  useEffect(() => afterEffect(loadOnMount), []);

  return (
    <div className="login-page" style={{ paddingTop: '72px' }}>
      <div className="login-theme-wrapper" style={{ position: 'absolute', top: '24px', right: '24px', zIndex: 50 }}>
        <LanguageSwitcher />
        <ThemeSwitcher />
      </div>

      <div className="login-bg-effect">
        <div className="orb orb-1" style={{ background: 'var(--danger)', opacity: 0.15 }} />
        <div className="orb orb-2" style={{ background: 'var(--warning)', opacity: 0.12 }} />
        <div className="orb orb-3" style={{ background: 'var(--primary)', opacity: 0.08 }} />
      </div>

      <div className="login-card" style={{ maxWidth: '600px', width: '92%' }}>
        {/* Banner Status Isolir */}
        <div className="login-logo" style={{ marginBottom: '24px' }}>
          <div className="login-logo-icon" style={{ background: 'linear-gradient(135deg, var(--danger), var(--warning))', fontSize: '32px' }}>
            ⛔
          </div>
          <h1 style={{ color: 'var(--danger)', fontWeight: '700', letterSpacing: '-0.5px', marginTop: '16px' }}>
            {customer?.paused ? t('Layanan Berhenti Sementara') : t('Akses Internet Terisolir')}
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--text-muted)' }}>
            {customer?.paused
              ? t('Layanan internet Anda sedang dihentikan sementara atas permintaan. Hubungi admin untuk mengaktifkannya kembali.')
              : t('Layanan internet Anda dinonaktifkan sementara karena ada tagihan yang belum terselesaikan.')}
          </p>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: '40px 0' }}>
            <div className="spinner" style={{ borderTopColor: 'var(--danger)' }} />
            <p style={{ marginTop: '16px', color: 'var(--text-muted)' }}>{t('Mendeteksi koneksi Anda...')}</p>
          </div>
        ) : customer ? (
          /* Tampilan Rincian Tagihan Pelanggan */
          <div>
            <div style={{
              background: 'var(--card-hover-bg, rgba(255, 255, 255, 0.03))',
              border: '1px solid var(--border-color)',
              borderRadius: '12px',
              padding: '16px',
              marginBottom: '20px'
            }}>
              <h3 style={{ fontSize: '14px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '12px' }}>
                {t('Informasi Pelanggan')}
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px', fontSize: '14px' }}>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>{t('Nama:')}</span>
                  <p style={{ fontWeight: '600', margin: 0 }}>{customer.name}</p>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>{t('Paket:')}</span>
                  <p style={{ fontWeight: '600', margin: 0 }}>{customer.packageName} ({customer.packageSpeed})</p>
                </div>
                <div style={{ gridColumn: 'span 2', marginTop: '4px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('IP Address:')}</span>
                  <p style={{ fontFamily: 'monospace', margin: 0 }}>{clientIp || '-'}</p>
                </div>
              </div>
            </div>

            {/* List Invoice */}
            <div style={{ marginBottom: '24px' }}>
              <h3 style={{ fontSize: '14px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '12px' }}>
                {t('Rincian Tunggakan (')}{invoices.length})
              </h3>
              
              {invoices.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '16px', color: 'var(--text-muted)', border: '1px dashed var(--border-color)', borderRadius: '8px' }}>
                  {t('Tidak ada tagihan tertunggak terdeteksi. Silakan konfirmasi ke admin.')}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {invoices.map((inv) => (
                    <div key={inv.id} style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '14px',
                      background: 'rgba(255, 0, 0, 0.03)',
                      border: '1px solid rgba(255, 0, 0, 0.1)',
                      borderRadius: '8px'
                    }}>
                      <div>
                        <p style={{ fontWeight: '600', fontSize: '14px', margin: 0 }}>
                          {t('Tagihan Bulan')} {period(inv.period)}
                        </p>
                        <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
                          {t('Jatuh Tempo:')} {date(inv.dueDate, { day: 'numeric', month: 'long', year: 'numeric' })}
                        </p>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span style={{ fontWeight: '700', color: 'var(--danger)', fontSize: '15px' }}>
                          {money(inv.amount)}
                        </span>
                        {inv.paymentUrl && (
                          <div style={{ marginTop: '4px' }}>
                            <a 
                              href={inv.paymentUrl} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="btn btn-sm"
                              style={{
                                display: 'inline-block',
                                padding: '4px 10px',
                                fontSize: '11px',
                                background: 'var(--danger)',
                                color: 'white',
                                borderRadius: '4px',
                                textDecoration: 'none',
                                fontWeight: '600'
                              }}
                            >
                              {t('Bayar Instan 💳')}
                            </a>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}

                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '14px',
                    borderTop: '2px solid var(--border-color)',
                    marginTop: '8px'
                  }}>
                    <span style={{ fontWeight: '600' }}>{t('Total Tagihan:')}</span>
                    <span style={{ fontSize: '18px', fontWeight: '800', color: 'var(--danger)' }}>
                      {money(totalUnpaid)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Aksi & Tombol Kontak */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              {waLink && <a 
                href={waLink} 
                target="_blank" 
                rel="noopener noreferrer"
                className="login-btn"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: '#25D366',
                  color: 'white',
                  textDecoration: 'none',
                  fontSize: '14px',
                  fontWeight: '600',
                  gap: '8px',
                  margin: 0
                }}
              >
                {t('💬 Hubungi CS WhatsApp')}
              </a>}

              <a 
                href="/client/login"
                className="login-btn"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
                  color: 'white',
                  textDecoration: 'none',
                  fontSize: '14px',
                  fontWeight: '600',
                  margin: 0
                }}
              >
                {t('🔑 Portal Pelanggan')}
              </a>
            </div>

            <div style={{ textAlign: 'center', marginTop: '20px' }}>
              <button 
                onClick={() => {
                  setCustomer(null);
                  setInvoices([]);
                  setTotalUnpaid(0);
                }} 
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  fontSize: '12px',
                  textDecoration: 'underline',
                  cursor: 'pointer'
                }}
              >
                {t('Cari pelanggan lain')}
              </button>
            </div>
          </div>
        ) : (
          /* Form Pencarian Manual jika IP tidak terdeteksi otomatis */
          <div>
            <div className="login-error" style={{ background: 'rgba(255, 165, 0, 0.08)', border: '1px solid rgba(255, 165, 0, 0.2)', color: 'var(--warning)', marginBottom: '20px' }}>
              {clientIp && <>{t('IP Anda ({ip}) tidak dikenali sebagai pelanggan yang terisolir.', { ip: clientIp })} </>}
              {t('Silakan masukkan data pelanggan Anda di bawah untuk mengecek tagihan.')}
            </div>

            {searchError && <div className="login-error" style={{ marginBottom: '16px' }}>{t(searchError)}</div>}

            <form onSubmit={handleSearch} className="login-form">
              <div className="form-group">
                <label className="form-label">{t('ID Pelanggan / PPPoE Username')}</label>
                <input 
                  className="form-input" 
                  type="text" 
                  placeholder={t('Contoh: cust-008 atau pppoe-username')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">{t('4 Digit Terakhir No. HP Terdaftar')}</label>
                <input
                  className="form-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder={t('Contoh: 7001')}
                  value={phone4}
                  onChange={(e) => setPhone4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  required
                />
              </div>
              <button 
                className="login-btn" 
                type="submit" 
                disabled={searching}
                style={{ background: 'linear-gradient(135deg, var(--danger), var(--warning))' }}
              >
                {searching ? t('Mencari...') : t('Cari Data Tagihan')}
              </button>
            </form>

            {waLink && <div style={{ textAlign: 'center', marginTop: '24px', borderTop: '1px solid var(--border-color)', paddingTop: '16px' }}>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                {t('Butuh bantuan reaktivasi?')}
              </p>
              <a 
                href={waLink} 
                target="_blank" 
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  background: '#25D366',
                  color: 'white',
                  padding: '8px 16px',
                  borderRadius: '6px',
                  textDecoration: 'none',
                  fontSize: '13px',
                  fontWeight: '600',
                  marginTop: '8px',
                  gap: '6px'
                }}
              >
                {t('💬 WhatsApp Customer Service')}
              </a>
            </div>}
          </div>
        )}
      </div>
    </div>
  );
}
