'use client';
import { useLanguage } from '@/components/LanguageProvider';
import { translate } from '@/lib/i18n';
import MoneyInput from '@/components/MoneyInput';
import { ispCurrency, moneySymbol, rupiahDefault } from '@/lib/isp-money';
import Image from 'next/image';
import { useEffect, useState, useEffectEvent } from 'react';
import { useStoredUser } from '@/lib/use-stored-user';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, formatDateTime } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { ratePercent } from '@/lib/rate-percent';

interface Router {
  id: string;
  name: string;
}

interface Package {
  id: string;
  name: string;
  price: number;
  profileName: string;
  validDays: number;
  speed: string;
}

interface Mitra {
  id: string;
  name: string;
  phone: string;
  balance: number;
  commissionRate: number;
  area: string;
  _count: { batches: number };
  transactions: Array<{
    id: string;
    type: string;
    amount: number;
    description: string;
    createdAt: string;
  }>;
}

interface DepositRequest { id: string; mitraName: string; amount: number | null; description: string; createdAt: string }

interface VoucherBatch {
  id: string;
  name: string;
  profileName: string;
  price: number;
  qty: number;
  comment: string;
  createdAt: string;
  package?: Package;
  router: Router;
  mitra?: Mitra;
  _count: { vouchers: number };
  /** Vouchers the router has not received yet. */
  routerPending?: number;
}

interface BatchVoucher { id: string; username: string; password: string }
type VoucherBatchDetail = VoucherBatch & { vouchers?: BatchVoucher[] };

export default function HotspotPage() {
  const { lang, t, money, date, ispLanguage } = useLanguage();
  const ispName = useStoredUser()?.tenantName || 'Hotspot';
  const [activeTab, setActiveTab] = useState<'batches' | 'generate' | 'mitra'>('batches');
  const [loading, setLoading] = useState(true);
  // A batch takes as long as the router does; a second click would buy a second batch.
  const [generating, setGenerating] = useState(false);
  
  // Data lists
  const [batches, setBatches] = useState<VoucherBatch[]>([]);
  const [packages, setPackages] = useState<Package[]>([]);
  const [routers, setRouters] = useState<Router[]>([]);
  const [mitras, setMitras] = useState<Mitra[]>([]);
  const [depositRequests, setDepositRequests] = useState<DepositRequest[]>([]);

  // Selected details
  const [selectedBatch, setSelectedBatch] = useState<VoucherBatchDetail | null>(null);
  const [printMode, setPrintMode] = useState<'card' | 'thermal'>('card');

  // Generator form state
  const [form, setForm] = useState({
    routerId: '',
    packageId: '',
    name: '',
    profileName: '',
    price: rupiahDefault(5000),
    qty: 50,
    userMode: 'vc', // vc = Voucher (User=Pass), up = User & Pass
    userLength: 6,
    prefix: 'LN-',
    charType: 'mix',
    timeLimit: '1d',
    dataLimit: '',
    comment: '',
    mitraId: '',
  });

  // Mitra form state
  const [mitraForm, setMitraForm] = useState({
    name: '',
    phone: '',
    address: '',
    commissionRate: 0.10,
    area: '',
    username: '',
    password: '',
  });
  const [mitraActionLoading, setMitraActionLoading] = useState(false);
  const [depositModalMitra, setDepositModalMitra] = useState<Mitra | null>(null);
  const [depositAmount, setDepositAmount] = useState(() => rupiahDefault(50000));

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/hotspot');
      if (res.ok) {
        const json = await res.json();
        setBatches(json.batches || []);
        setPackages(json.hotspotPackages || []);
        setRouters(json.routers || []);
        setMitras(json.mitras || []);
        setDepositRequests(json.depositRequests || []);

        // Prepopulate defaults in form
        if (json.routers?.length > 0 && !form.routerId) {
          setForm(prev => ({
            ...prev,
            routerId: json.routers[0].id,
            packageId: json.hotspotPackages[0]?.id || '',
            profileName: json.hotspotPackages[0]?.profileName || 'default',
            price: json.hotspotPackages[0]?.price || rupiahDefault(5000),
            timeLimit: json.hotspotPackages[0]?.validDays ? `${json.hotspotPackages[0].validDays}d` : prev.timeLimit,
          }));
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handlePackageChange = (pkgId: string) => {
    const pkg = packages.find(p => p.id === pkgId);
    if (pkg) {
      setForm(prev => ({
        ...prev,
        packageId: pkgId,
        profileName: pkg.profileName,
        price: pkg.price,
        timeLimit: pkg.validDays ? `${pkg.validDays}d` : '30d',
      }));
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (generating) return;
    setGenerating(true);
    setLoading(true);
    try {
      const res = await apiFetch('/api/hotspot', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message || 'Voucher sukses dibuat!'));
        // Reset generator states
        setForm(prev => ({
          ...prev,
          name: '',
          qty: 50,
          comment: '',
        }));
        await loadData();
        setActiveTab('batches');
      } else {
        alert(t('Gagal: {error}', { error: t(data.error || '') }));
      }
    } catch (err) {
      alert(t('Gagal: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setLoading(false);
      setGenerating(false);
    }
  };

  const handleViewBatch = async (batchId: string) => {
    try {
      const res = await apiFetch(`/api/hotspot/${batchId}`);
      if (res.ok) {
        const json = await res.json();
        setSelectedBatch(json.batch);
      } else {
        alert(t('Gagal mengambil data detail batch.'));
      }
    } catch (err) {
      alert(t('Gagal: {err}', { err: t(errorMessage(err)) }));
    } finally {
    }
  };

  const handleAddMitra = async (e: React.FormEvent) => {
    e.preventDefault();
    setMitraActionLoading(true);
    try {
      const res = await apiFetch('/api/mitra', {
        method: 'POST',
        body: JSON.stringify({
          action: 'create',
          ...mitraForm,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message));
        setMitraForm({ name: '', phone: '', address: '', commissionRate: 0.10, area: '', username: '', password: '' });
        await loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(data.error || '') }));
      }
    } catch (err) {
      alert(t('Gagal: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setMitraActionLoading(false);
    }
  };

  const handleMitraDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depositModalMitra) return;
    setMitraActionLoading(true);
    try {
      const res = await apiFetch('/api/mitra', {
        method: 'POST',
        body: JSON.stringify({
          action: 'deposit',
          id: depositModalMitra.id,
          amount: depositAmount,
          description: translate('Deposit cash saldo reseller / mitra: {name}', ispLanguage, { name: depositModalMitra.name }),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        alert(t(data.message));
        setDepositModalMitra(null);
        await loadData();
      } else {
        alert(t('Gagal: {error}', { error: t(data.error || '') }));
      }
    } catch (err) {
      alert(t('Gagal: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setMitraActionLoading(false);
    }
  };

  const answerDeposit = async (r: DepositRequest, approve: boolean) => {
    const nominal = r.amount ? money(r.amount) : t('nominal tidak terbaca');
    if (!confirm(approve
      ? t('Uang {nominal} dari {mitraName} sudah masuk rekening? Saldonya akan ditambah.', { nominal, mitraName: r.mitraName })
      : t('Tolak konfirmasi deposit {nominal} dari {mitraName}?', { nominal, mitraName: r.mitraName }))) return;
    setMitraActionLoading(true);
    try {
      const res = await apiFetch('/api/mitra', {
        method: 'POST',
        body: JSON.stringify({ action: approve ? 'approve_deposit' : 'reject_deposit', id: r.id }),
      });
      const data = await res.json();
      alert(res.ok ? t(data.message) : t('Gagal: {error}', { error: t(data.error || '') }));
      await loadData();
    } catch (err) {
      alert(t('Gagal: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setMitraActionLoading(false);
    }
  };


  // Helper stats for Vouchers
  const totalVouchersSum = batches.reduce((acc, curr) => acc + curr.qty, 0);
  const totalResellersCount = mitras.length;
  const totalOutstandingVoucherValue = batches.reduce((acc, curr) => acc + (curr.qty * curr.price), 0);

  const loadOnMount = useEffectEvent(() => {
    loadData();
  });
  useEffect(() => afterEffect(loadOnMount), []);

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header & Page Title */}
      <div className="toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 900, color: 'var(--foreground)' }}>{t('📶 Hotspot & Voucher Manager')}</h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>
            {t('Kelola pembuatan voucher massal dengan template premium, pembagian area, deposit saldo, serta portal reseller mitra.')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="btn btn-ghost" onClick={loadData} disabled={loading}>{t('🔄 Segarkan')}</button>
        </div>
      </div>

      {/* Metrics Row (Google Stitch Styling) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '20px' }}>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px', borderLeft: '4px solid var(--primary)' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(99, 102, 241, 0.15)', color: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>🎟️</div>
          <div>
            <div className="text-xs text-muted">{t('Total Voucher Dicetak')}</div>
            <div style={{ fontSize: '22px', fontWeight: 900, color: 'var(--foreground)', marginTop: '2px' }}>{t('{totalVouchersSum} Lembar', { totalVouchersSum })}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px', borderLeft: '4px solid var(--success)' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(16, 185, 129, 0.15)', color: 'var(--success)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>🤝</div>
          <div>
            <div className="text-xs text-muted">{t('Mitra Reseller Aktif')}</div>
            <div style={{ fontSize: '22px', fontWeight: 900, color: 'var(--foreground)', marginTop: '2px' }}>{t('{totalResellersCount} Orang', { totalResellersCount })}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px', borderLeft: '4px solid var(--warning)' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(245, 158, 11, 0.15)', color: 'var(--warning)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>💰</div>
          <div>
            <div className="text-xs text-muted">{t('Estimasi Nilai Voucher')}</div>
            <div style={{ fontSize: '22px', fontWeight: 900, color: 'var(--foreground)', marginTop: '2px' }}>{money(totalOutstandingVoucherValue)}</div>
          </div>
        </div>
      </div>

      {/* Tabs Layout */}
      <div className="tabs" style={{ display: 'flex', borderBottom: '1px solid var(--border)', gap: '8px', paddingBottom: '2px' }}>
        <button className={`tab-btn ${activeTab === 'batches' ? 'active' : ''}`} onClick={() => setActiveTab('batches')}>{t('📦 Daftar Batch Voucher ({n})', { n: batches.length })}</button>
        <button className={`tab-btn ${activeTab === 'generate' ? 'active' : ''}`} onClick={() => setActiveTab('generate')}>
          {t('⚡ Generate Voucher Baru')}
        </button>
        <button className={`tab-btn ${activeTab === 'mitra' ? 'active' : ''}`} onClick={() => setActiveTab('mitra')}>{t('👥 Manajemen Mitra & Reseller ({n}){deposit}', { n: mitras.length, deposit: depositRequests.length > 0 ? t(' · 🔔 {n} deposit', { n: depositRequests.length }) : '' })}
        </button>
      </div>

      {/* TAB 1: Batches List */}
      {activeTab === 'batches' && (
        <div className="card">
          <h3 style={{ margin: '0 0 16px 0', fontSize: '16px', fontWeight: 800 }}>{t('Daftar Riwayat Cetak Voucher')}</h3>
          {batches.length === 0 ? (
            <div className="text-center text-muted" style={{ padding: '60px 0' }}>{t('Belum ada batch voucher yang digenerate. Klik tab "Generate" untuk mencetak!')}</div>
          ) : (
            <div className="table-container">
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>{t('Nama Batch')}</th>
                    <th>{t('Router Gateway')}</th>
                    <th>{t('Profil MikroTik')}</th>
                    <th>{t('Estimasi Nilai')}</th>
                    <th>{t('Jumlah Voucher')}</th>
                    <th>{t('Distribusi Mitra')}</th>
                    <th>{t('Tanggal Dibuat')}</th>
                    <th style={{ textAlign: 'right' }}>{t('Aksi')}</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map(batch => (
                    <tr key={batch.id}>
                      <td style={{ fontWeight: 700, color: 'var(--foreground)' }}>
                        🎟️ {batch.name}
                        {batch.comment && <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{batch.comment}</div>}
                      </td>
                      <td>{batch.router.name}</td>
                      <td><span className="badge badge-pppoe">{batch.profileName}</span></td>
                      <td style={{ fontWeight: 'bold' }}>{money(batch.price * batch.qty)}</td>
                      <td>
                        <span className="badge badge-info">{t('{qty} Voucher', { qty: batch.qty })}</span>
                        {!!batch.routerPending && <div className="text-xs text-warning mt-1">{t('{routerPending} belum masuk router', { routerPending: batch.routerPending })}</div>}
                      </td>
                      <td>
                        {batch.mitra ? (
                          <span className="badge badge-active" style={{ background: 'rgba(16, 185, 129, 0.15)', color: 'var(--success)' }}>
                            🤝 {batch.mitra.name}
                          </span>
                        ) : (
                          <span className="badge badge-draft" style={{ background: 'rgba(148, 163, 184, 0.15)' }}>{t('Internal / Kasir')}</span>
                        )}
                      </td>
                      <td>{date(batch.createdAt)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn btn-primary btn-sm" onClick={() => handleViewBatch(batch.id)}>
                          {t('👁️ Lihat & Cetak Vouchers')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Generate Vouchers (Stitch Rich Interactive Builder) */}
      {activeTab === 'generate' && (
        <div style={{ display: 'grid', gridTemplateColumns: '7fr 5fr', gap: '24px' }}>
          {/* Form Card */}
          <div className="card">
            <h3 style={{ margin: '0 0 16px 0', fontSize: '16px', fontWeight: 800 }}>{t('🛠️ Konfigurasi Voucher Massal')}</h3>
            <form onSubmit={handleGenerate} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">{t('Nama Batch *')}</label>
                  <input className="form-input" placeholder={t('misal: Batch 5K - Juni 2026')} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Target Router MikroTik *')}</label>
                  <select className="form-select" value={form.routerId} onChange={e => setForm({ ...form, routerId: e.target.value })} required>
                    {routers.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">{t('Gunakan Template Paket Tarif')}</label>
                  <select className="form-select" value={form.packageId} onChange={e => handlePackageChange(e.target.value)}>
                    <option value="">{t('-- Custom Profile --')}</option>
                    {packages.map(p => <option key={p.id} value={p.id}>{p.name} ({money(p.price)})</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Profil Hotspot MikroTik *')}</label>
                  <input className="form-input" placeholder={t('misal: HS-5K')} value={form.profileName} onChange={e => setForm({ ...form, profileName: e.target.value })} required />
                </div>
              </div>

              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">{t('Harga Satuan ({moneySymbol}) *', { moneySymbol: moneySymbol() })}</label>
                  <MoneyInput className="form-input" value={form.price} onChange={amount => setForm({ ...form, price: Number(amount) })} required />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Jumlah Voucher Dicetak *')}</label>
                  <input className="form-input" type="number" min="1" max="1000" value={form.qty} onChange={e => setForm({ ...form, qty: parseInt(e.target.value) || 0 })} required />
                </div>
              </div>

              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">{t('Mode Kredensial *')}</label>
                  <select className="form-select" value={form.userMode} onChange={e => setForm({ ...form, userMode: e.target.value })}>
                    <option value="vc">{t('Kode Voucher Saja (User = Password)')}</option>
                    <option value="up">{t('Username & Password Berbeda')}</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Kombinasi Karakter *')}</label>
                  <select className="form-select" value={form.charType} onChange={e => setForm({ ...form, charType: e.target.value })}>
                    <option value="mix">{t('Campur Huruf & Angka (23456789abcdefgh...)')}</option>
                    <option value="num">{t('Angka Saja (1234567890)')}</option>
                    <option value="lower">{t('Huruf Kecil Saja (abcd...)')}</option>
                    <option value="upper">{t('Huruf Kapital Saja (ABCD...)')}</option>
                    <option value="upplow">{t('Campuran Kapital & Kecil (aBcD...)')}</option>
                  </select>
                </div>
              </div>

              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">{t('Panjang Kode (Karakter) *')}</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <input type="range" min="4" max="12" value={form.userLength} onChange={e => setForm({ ...form, userLength: parseInt(e.target.value) })} style={{ flex: 1, cursor: 'pointer' }} />
                    <span style={{ fontSize: '14px', fontWeight: 'bold', width: '30px' }}>{form.userLength}</span>
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Prefix Kode Voucher (Opsional)')}</label>
                  <input className="form-input" placeholder={t('misal: LN-')} value={form.prefix} onChange={e => setForm({ ...form, prefix: e.target.value })} />
                </div>
              </div>

              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">{t('Limit Waktu (Time Limit)')}</label>
                  <input className="form-input" placeholder={t('misal: 1d, 12h, 30m')} value={form.timeLimit} onChange={e => setForm({ ...form, timeLimit: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Limit Kuota Data (Data Limit)')}</label>
                  <input className="form-input" placeholder={t('misal: 500MB, 2GB, kosongkan jika unlimited')} value={form.dataLimit} onChange={e => setForm({ ...form, dataLimit: e.target.value })} />
                </div>
              </div>

              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">{t('Mitra Penerima (Opsional)')}</label>
                  <select className="form-select" value={form.mitraId} onChange={e => setForm({ ...form, mitraId: e.target.value })}>
                    <option value="">{t('Bukan Distribusi Mitra (Internal Kasir)')}</option>
                    {mitras.map(m => (
                      <option key={m.id} value={m.id}>
                        {t('{name} (Saldo: {balance}, Komisi: {commissionRate}%)', { name: m.name, balance: money(m.balance), commissionRate: ratePercent(m.commissionRate) })}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Keterangan / Kategori Batch')}</label>
                  <input className="form-input" placeholder={t('misal: Titip Warung Kopi Bude')} value={form.comment} onChange={e => setForm({ ...form, comment: e.target.value })} />
                </div>
              </div>

              <div className="form-actions">
                <button className="btn btn-primary" type="submit" disabled={generating} style={{ width: '100%', padding: '12px' }}>
                  {generating ? t('⏳ Membuat voucher…') : t('⚡ Jalankan Batch Generator Sekarang')}
                </button>
              </div>
            </form>
          </div>

          {/* Interactive Google Stitch Styled Live Preview Card */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div className="card" style={{ background: 'var(--glass-bg)', borderColor: 'var(--primary)', boxShadow: 'var(--shadow-glow)' }}>
              <h3 style={{ margin: '0 0 16px 0', fontSize: '14px', fontWeight: 800, color: 'var(--primary)', textAlign: 'center' }}>{t('👀 Live Preview Voucher Fisik')}</h3>
              
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <div style={{
                  width: '230px',
                  background: '#ffffff',
                  color: '#0f172a',
                  border: '2px solid #0f172a',
                  borderRadius: '8px',
                  padding: '12px',
                  fontFamily: 'system-ui, -apple-system, sans-serif',
                  boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.3)',
                  position: 'relative',
                }}>
                  {/* Voucher Logo Header */}
                  <div style={{ display: 'flex', alignItems: 'center', borderBottom: '2px dashed #94a3b8', paddingBottom: '8px', marginBottom: '8px', gap: '8px' }}>
                    <Image src="/Logo Light.Net.png" alt={t('Logo')} width={28} height={28} style={{ objectFit: 'contain' }} />
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{ispName}</div>
                      <div style={{ fontSize: '8px', color: '#64748b' }}>{t('ISP Hotspot Portal')}</div>
                    </div>
                  </div>

                  {/* Credentials View */}
                  <div style={{ textAlign: 'center', margin: '12px 0' }}>
                    {form.userMode === 'vc' ? (
                      <>
                        <div style={{ fontSize: '9px', textTransform: 'uppercase', color: '#64748b', fontWeight: 'bold' }}>{t('Kode Voucher / Sandi')}</div>
                        <div style={{ fontSize: '16px', fontWeight: 900, background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '6px', borderRadius: '4px', letterSpacing: '2px', margin: '4px 0' }}>
                          {t('{prefix}xxxxxx', { prefix: form.prefix })}</div>
                      </>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <div>
                          <div style={{ fontSize: '8px', color: '#64748b', fontWeight: 'bold' }}>{t('USERNAME')}</div>
                          <div style={{ fontSize: '11px', fontWeight: 'bold', background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '4px', borderRadius: '4px' }}>
                            {t('{prefix}xxx', { prefix: form.prefix })}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: '8px', color: '#64748b', fontWeight: 'bold' }}>{t('PASSWORD')}</div>
                          <div style={{ fontSize: '11px', fontWeight: 'bold', background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '4px', borderRadius: '4px' }}>
                            {t('xxxxxx')}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Pricing / Limits */}
                  <div style={{ background: '#f8fafc', padding: '6px', borderRadius: '4px', textAlign: 'center', border: '1px solid #e2e8f0', marginBottom: '8px' }}>
                    <div style={{ fontSize: '14px', fontWeight: '900', color: '#1e293b' }}>
                      {money(form.price)}
                    </div>
                    <div style={{ fontSize: '8px', fontWeight: 'bold', color: '#059669', display: 'flex', justifyContent: 'center', gap: '8px', marginTop: '2px' }}>
                      {form.timeLimit && <span>{t('⏱️ Limit: {timeLimit}', { timeLimit: form.timeLimit })}</span>}
                      {form.dataLimit && <span>{t('💾 Kuota: {dataLimit}', { dataLimit: form.dataLimit })}</span>}
                    </div>
                  </div>

                  {/* QR code simulated placeholder */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginTop: '10px', borderTop: '1px dashed #cbd5e1', paddingTop: '8px' }}>
                    <div style={{ width: '40px', height: '40px', border: '1px solid #cbd5e1', background: '#f1f5f9', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px' }}>📱</div>
                    <div style={{ textAlign: 'left' }}>
                      <div style={{ fontSize: '8px', color: '#64748b', fontWeight: 'bold' }}>{t('HUBUNGKAN:')}</div>
                      <div style={{ fontSize: '9px', fontWeight: 'bold', color: '#475569' }}>{t('http://light.bill.hotspot')}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <h4 style={{ margin: '0 0 10px 0', fontSize: '13px', fontWeight: 'bold' }}>{t('💡 Informasi Pembatasan Kecepatan')}</h4>
              <p className="text-xs text-muted" style={{ lineHeight: '1.6' }}>
                {t('Generator voucher massal ini secara cerdas mencatat credentials ke dalam database Light.Bill serta router MikroTik. Saat voucher diaktifkan oleh pengguna melalui captive portal, router MikroTik akan langsung mengikat masa aktif voucher sesuai setup profil.')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Reseller / Mitra Management */}
      {activeTab === 'mitra' && (
        <div style={{ display: 'grid', gridTemplateColumns: '4fr 8fr', gap: '24px' }}>
          {/* Add Mitra Form */}
          <div className="card">
            <h3 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 800 }}>{t('➕ Tambah Mitra / Reseller Baru')}</h3>
            <form onSubmit={handleAddMitra} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label">{t('Nama Reseller / Warung *')}</label>
                <input className="form-input" placeholder={t('misal: Kios Warnet Pak Budi')} value={mitraForm.name} onChange={e => setMitraForm({ ...mitraForm, name: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">{t('Nomor WhatsApp')}</label>
                <input className="form-input" placeholder={t('misal: 08123456789')} value={mitraForm.phone} onChange={e => setMitraForm({ ...mitraForm, phone: e.target.value })} />
              </div>
              <div className="form-group">
                <label className="form-label">{t('Wilayah / Area Penjualan')}</label>
                <input className="form-input" placeholder={t('misal: Dusun Krajan Selatan')} value={mitraForm.area} onChange={e => setMitraForm({ ...mitraForm, area: e.target.value })} />
              </div>
              <div className="form-group">
                <label className="form-label">{t('Persentase Komisi (%)')}</label>
                <input className="form-input" type="number" step="0.01" min="0" max="1" placeholder={'0.10'} value={mitraForm.commissionRate} onChange={e => setMitraForm({ ...mitraForm, commissionRate: parseFloat(e.target.value) || 0 })} />
                <span className="text-xs text-muted" style={{ display: 'block', marginTop: '4px' }}>
                  {t('Nilai 0.10 berarti komisi reseller 10% dari setiap penjualan batch voucher.')}
                </span>
              </div>
              <div className="form-group">
                <label className="form-label">{t('Alamat Lengkap')}</label>
                <textarea className="form-input" rows={2} placeholder={t('Masukkan alamat warung/lokasi...')} value={mitraForm.address} onChange={e => setMitraForm({ ...mitraForm, address: e.target.value })} />
              </div>
              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Username Reseller (Opsional)')}</label>
                  <input className="form-input" placeholder={t('User untuk login portal')} value={mitraForm.username} onChange={e => setMitraForm({ ...mitraForm, username: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Password Reseller (Opsional)')}</label>
                  <input className="form-input" type="password" placeholder={t('Sandi login portal')} value={mitraForm.password} onChange={e => setMitraForm({ ...mitraForm, password: e.target.value })} />
                </div>
              </div>
              <button className="btn btn-primary" type="submit" disabled={mitraActionLoading}>
                {mitraActionLoading ? t('Memproses...') : t('✓ Simpan Mitra Baru')}
              </button>
            </form>
          </div>

          {/* Mitras List */}
          <div className="card">
            {depositRequests.length > 0 && (
              <div style={{ marginBottom: '20px' }}>
                <h3 style={{ margin: '0 0 4px 0', fontSize: '15px', fontWeight: 800 }}>{t('🔔 Konfirmasi Deposit Menunggu ({n})', { n: depositRequests.length })}</h3>
                <p className="text-xs text-muted" style={{ margin: '0 0 12px 0' }}>{t('Cocokkan dengan mutasi rekening. Tolak yang saldonya sudah pernah ditambah lewat Top Up.')}</p>
                {depositRequests.map((r) => (
                  <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                    <div>
                      <strong className="text-sm">{r.mitraName}</strong>
                      <div className="text-xs text-muted">{r.description.replace('[PENDING] ', '')}</div>
                      <div className="text-xs text-muted">{formatDateTime(r.createdAt, lang)}</div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button className="btn btn-success btn-sm" disabled={mitraActionLoading || !r.amount} onClick={() => answerDeposit(r, true)}>{t('Setujui')}</button>
                      <button className="btn btn-ghost btn-sm" disabled={mitraActionLoading} onClick={() => answerDeposit(r, false)}>{t('Tolak')}</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <h3 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 800 }}>{t('👥 Daftar Mitra Aktif & Saldo Reseller')}</h3>
            {mitras.length === 0 ? (
              <div className="text-center text-muted" style={{ padding: '60px 0' }}>{t('Belum ada mitra terdaftar. Tambahkan mitra di formulir sebelah kiri.')}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {mitras.map(mitra => (
                  <div key={mitra.id} className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', border: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 'bold' }}>🤝 {mitra.name}</h4>
                        <div style={{ display: 'flex', gap: '12px', marginTop: '4px' }}>
                          {mitra.phone && <span className="text-xs text-muted">📞 {mitra.phone}</span>}
                          {mitra.area && <span className="text-xs text-muted">{t('📍 Area: {area}', { area: mitra.area })}</span>}
                          <span className="text-xs text-muted">{t('📈 Komisi: {commissionRate}%', { commissionRate: ratePercent(mitra.commissionRate) })}</span>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="text-xs text-muted">{t('Saldo Deposit')}</div>
                        <div style={{ fontSize: '18px', fontWeight: '900', color: 'var(--success)' }}>{money(mitra.balance)}</div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {t('Sudah Membeli:')}{' '}<strong>{t('{batches} Batch Voucher', { batches: mitra._count?.batches ?? 0 })}</strong>
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button className="btn btn-success btn-sm" onClick={() => { setDepositAmount(50000); setDepositModalMitra(mitra); }}>
                          {t('💰 Top Up Saldo')}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 1: View batch vouchers & print preview */}
      {selectedBatch && (
        <div className="modal-overlay" onClick={() => setSelectedBatch(null)}>
          <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>{t('🎟️ Detail Batch: {name}', { name: selectedBatch.name })}</h3>
                <span className="text-xs text-muted">{t('Router: {name} | Profile: {profileName} | Tarif: {price}', { name: selectedBatch.router.name, profileName: selectedBatch.profileName, price: money(selectedBatch.price) })}</span>
              </div>
              <button className="modal-close" onClick={() => setSelectedBatch(null)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              
              {/* Actions & Print Options */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', justifyContent: 'space-between', alignItems: 'center', background: 'var(--glass-bg)', padding: '12px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                  <span className="text-sm font-semibold">{t('Format Cetak:')}</span>
                  <button className={`btn btn-sm ${printMode === 'card' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setPrintMode('card')}>{t('🗂️ Voucher Card Grid')}</button>
                  <button className={`btn btn-sm ${printMode === 'thermal' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setPrintMode('thermal')}>{t('🖨️ Thermal Strip (58mm)')}</button>
                </div>
                <button className="btn btn-success btn-sm" onClick={() => window.print()}>
                  {t('🖨️ Print Batch Ini')}
                </button>
              </div>

              {/* Printable Grid Area */}
              <div id="voucher-print-area" className={`print-area print-colors ${printMode === 'thermal' ? 'thermal-mode' : 'card-mode'}`} style={{
                maxHeight: '450px',
                overflowY: 'auto',
                padding: printMode === 'thermal' ? '20px 10px' : '16px',
                background: printMode === 'thermal' ? '#ffffff' : '#f8fafc',
                borderRadius: 'var(--radius-md)',
                border: '1px solid #cbd5e1',
                display: 'grid',
                gridTemplateColumns: printMode === 'thermal' ? '1fr' : 'repeat(auto-fill, minmax(200px, 1fr))',
                gap: printMode === 'thermal' ? '0px' : '12px',
                justifyItems: 'center',
                maxWidth: printMode === 'thermal' ? '300px' : '100%',
                margin: '0 auto',
                boxShadow: printMode === 'thermal' ? '0 10px 25px -5px rgba(0, 0, 0, 0.1)' : 'none',
              }}>
                {selectedBatch.vouchers?.map((v, idx: number) => (
                  <div key={v.id} style={{
                    width: '100%',
                    maxWidth: printMode === 'thermal' ? '250px' : '200px',
                    background: '#ffffff',
                    color: '#0f172a',
                    border: printMode === 'thermal' ? 'none' : '1px solid #0f172a',
                    borderBottom: printMode === 'thermal' ? '2px dashed #cbd5e1' : '1px solid #0f172a',
                    borderRadius: printMode === 'thermal' ? '0' : '6px',
                    breakInside: 'avoid', // never half a code on each page
                    padding: '12px 10px',
                    fontFamily: 'monospace',
                    boxShadow: printMode === 'thermal' ? 'none' : '0 2px 4px rgba(0,0,0,0.05)',
                  }}>
                    <div style={{ borderBottom: '1px dashed #cbd5e1', paddingBottom: '4px', marginBottom: '6px', fontSize: '9px', fontWeight: 'bold', display: 'flex', justifyContent: 'space-between' }}>
                      <span>⚡ {ispName}</span>
                      <span>#{idx + 1}</span>
                    </div>

                    <div style={{ textAlign: 'center', padding: '4px 0' }}>
                      {selectedBatch.price && (
                        <div style={{ fontSize: '13px', fontWeight: 'bold', background: '#f1f5f9', padding: '3px', borderRadius: '3px', marginBottom: '6px' }}>
                          {money(selectedBatch.price)}
                        </div>
                      )}
                      
                      <div style={{ fontSize: '9px', color: '#64748b' }}>{t('KODE VOUCHER')}</div>
                      <div style={{ fontSize: '15px', fontWeight: 'bold', letterSpacing: '1px', color: '#1e293b' }}>
                        {v.username}
                      </div>

                      {v.password !== v.username && (
                        <>
                          <div style={{ fontSize: '9px', color: '#64748b', marginTop: '4px' }}>{t('PASSWORD')}</div>
                          <div style={{ fontSize: '15px', fontWeight: 'bold', color: '#1e293b' }}>
                            {v.password}
                          </div>
                        </>
                      )}
                    </div>

                    <div style={{ borderTop: '1px dashed #cbd5e1', paddingTop: '4px', marginTop: '6px', fontSize: '8px', color: '#64748b', textAlign: 'center' }}>
                      {t('Profile:')}{' '}{selectedBatch.profileName}
                      {selectedBatch.comment && <div style={{ fontWeight: 'bold' }}>{selectedBatch.comment}</div>}
                    </div>
                  </div>
                ))}
              </div>

            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setSelectedBatch(null)}>{t('Tutup')}</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Deposit Top Up modal */}
      {depositModalMitra && (
        <div className="modal-overlay" onClick={() => setDepositModalMitra(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '400px' }}>
            <div className="modal-header">
              <h3>{t('💰 Top Up Deposit Saldo')}</h3>
              <button className="modal-close" onClick={() => setDepositModalMitra(null)}>✕</button>
            </div>
            <form onSubmit={handleMitraDeposit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <p className="text-sm text-muted">
                  {t('Tambah saldo reseller untuk mitra')}{' '}<strong>{depositModalMitra.name}</strong>{t('. Reseller dapat membeli batch voucher otomatis memotong saldo ini.')}
                </p>
                <div className="form-group">
                  <label className="form-label">{t('Nama Reseller')}</label>
                  <input className="form-input" value={depositModalMitra.name} disabled style={{ background: 'var(--border)' }} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Jumlah Top Up Deposit ({moneySymbol}) *', { moneySymbol: moneySymbol() })}</label>
                  <MoneyInput className="form-input" list="deposit-amounts" value={depositAmount} onChange={amount => setDepositAmount(Number(amount))} required />
                  <datalist id="deposit-amounts">
                    {(ispCurrency() === 'IDR' ? [50000, 100000, 200000, 500000, 1000000] : []).map((amount) => <option key={amount} value={amount} />)}
                  </datalist>
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-ghost" type="button" onClick={() => setDepositModalMitra(null)}>{t('Batal')}</button>
                <button className="btn btn-success" type="submit" disabled={mitraActionLoading}>
                  {mitraActionLoading ? t('Memproses...') : t('✓ Tambah Deposit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
