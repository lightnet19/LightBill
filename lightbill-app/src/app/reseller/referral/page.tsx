'use client';
import { useLanguage } from '@/components/LanguageProvider';
import { ledgerText } from '@/lib/partner-ledger';
import { useEffect, useState, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { useRouter } from 'next/navigation';
import { 
  Gift, 
  Copy, 
  CheckCircle, 
  ArrowLeft, 
  Users, 
  DollarSign, 
  Link,
  Edit3,
  AlertCircle
} from 'lucide-react';
import { apiFetch, hasSession } from '@/lib/api';
import { ratePercent } from '@/lib/rate-percent';
import { COMMISSION_TEXT, commissionBasisOf, type CommissionBasis } from '@/lib/commission';
import { copyText } from '@/lib/clipboard';

interface ReferredCustomer {
  id: string;
  nameKtp: string;
  phone: string;
  address: string;
  status: string;
  reviewedAt: string;
  package: {
    name: string;
    price: number;
  };
}

interface Transaction {
  id: string;
  type: string;
  amount: number;
  description: string;
  createdAt: string;
}

interface ResellerInfo {
  name: string;
  slug: string;
  commissionRate: number;
  commissionBasis: CommissionBasis;
  balance: number;
}
export default function ResellerReferralPage() {
  const router = useRouter();
  const { t, money, date, setIsp } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  
  // Data State
  const [reseller, setReseller] = useState<ResellerInfo | null>(null);
  const [referredCustomers, setReferredCustomers] = useState<ReferredCustomer[]>([]);
  const [commissionTransactions, setCommissionTransactions] = useState<Transaction[]>([]);

  // Edit slug form
  const [customSlug, setCustomSlug] = useState('');
  const [savingSlug, setSavingSlug] = useState(false);

  const fetchReferralData = async () => {
    try {
      if (!hasSession()) {
        router.push('/login');
        return;
      }

      // Fetch dashboard api which already has referred customers and transaction logs
      const res = await apiFetch(`/api/reseller/dashboard`, {
        credentials: 'same-origin'
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal memuat data referral.');
        setLoading(false);
        return;
      }

      setIsp(data.mitra.tenant);
      setReseller({
        name: data.mitra.name,
        slug: data.mitra.slug || '',
        commissionRate: data.mitra.commissionRate,
        commissionBasis: commissionBasisOf(data.mitra.tenant.commissionBasis),
        balance: data.mitra.balance
      });
      setCustomSlug(data.mitra.slug || '');
      setReferredCustomers(data.stats.referredCustomers || []);
      
      setCommissionTransactions(data.commissions || []);

    } catch {
      setError('Kesalahan koneksi saat mengambil data.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyLink = async () => {
    if (!reseller) return;
    const refLink = `${window.location.origin}/ref/${reseller.slug}`;
    if (!(await copyText(refLink))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveSlug = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customSlug || customSlug.trim() === reseller?.slug) return;

    setError('');
    setSuccess('');
    setSavingSlug(true);

    try {
      const res = await apiFetch(`/api/reseller/referral-link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ slug: customSlug })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal mengubah slug.');
        setSavingSlug(false);
        return;
      }

      setSuccess(data.message || 'Slug referral berhasil diperbarui!');
      setReseller(prev => prev ? { ...prev, slug: data.slug } : null);
      setCustomSlug(data.slug);
    } catch {
      setError('Terjadi kesalahan koneksi.');
    } finally {
      setSavingSlug(false);
    }
  };

  const reloadOnRouter = useEffectEvent(() => {
    fetchReferralData();
  });
  useEffect(() => afterEffect(reloadOnRouter), [router]);

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '60vh' }}>
        <div className="card text-center" style={{ padding: '40px' }}>
          <div className="spinner mb-4" style={{ margin: '0 auto' }}></div>
          <p className="text-muted">{t('Memuat data referral...')}</p>
        </div>
      </div>
    );
  }

  const referralLink = reseller ? `${window.location.origin}/ref/${reseller.slug}` : '';

  return (
    <div className="flex flex-col gap-6">
      {/* Back Button */}
      <div>
        <button className="btn btn-secondary flex items-center gap-2" onClick={() => router.push('/reseller')}>
          <ArrowLeft style={{ width: '16px', height: '16px' }} />
          <span>{t('Kembali ke Dashboard')}</span>
        </button>
      </div>

      {error && (
        <div className="alert alert-error flex items-start gap-2">
          <AlertCircle className="shrink-0" style={{ width: '18px', height: '18px' }} />
          <span>{t(error)}</span>
        </div>
      )}

      {success && (
        <div className="alert alert-success flex items-start gap-2">
          <CheckCircle className="shrink-0" style={{ width: '18px', height: '18px', color: 'var(--success)' }} />
          <span>{t(success)}</span>
        </div>
      )}

      {/* Referral Link & Slug Customizer Card */}
      <div className="grid-3 gap-6">
        <div className="col-span-2 card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
            <Link style={{ width: '20px', height: '20px', color: 'var(--primary-clr)' }} />
            <span>{t('Link Referral & Promosi Anda')}</span>
          </h3>

          <p className="text-sm text-muted mb-5">{t('Sebarkan link referral unik Anda ke calon pelanggan. Ketika pelanggan mendaftar melalui link ini dan membayar tagihannya, komisi akan otomatis ditambahkan ke saldo deposit Anda.')}</p>

          <div className="flex items-center gap-3 flex-wrap mb-6">
            <input
              type="text"
              readOnly
              value={referralLink}
              className="form-input font-mono text-sm py-3 flex-1"
              style={{ minWidth: '280px' }}
            />
            <button className="btn btn-primary flex items-center gap-2 py-3 px-5" onClick={handleCopyLink}>
              {copied ? <CheckCircle style={{ width: '16px', height: '16px', color: 'var(--success)' }} /> : <Copy style={{ width: '16px', height: '16px' }} />}
              <span>{t(copied ? 'Disalin' : 'Salin Link')}</span>
            </button>
          </div>

          {/* Customize Slug Form */}
          <form onSubmit={handleSaveSlug} style={{ borderTop: '1px solid var(--glass-border)', paddingTop: '20px' }}>
            <h4 className="text-sm font-bold mb-2 flex items-center gap-1.5">
              <Edit3 style={{ width: '16px', height: '16px', color: 'var(--warning)' }} />
              <span>{t('Kustomisasi Slug Referral')}</span>
            </h4>
            <p className="text-xs text-muted mb-4">{t('Ubah bagian akhir dari link referral Anda (slug) agar lebih personal dan mudah diingat.')}</p>

            <div className="flex items-end gap-3 flex-wrap">
              <div className="form-group mb-0" style={{ flex: 1, minWidth: '220px' }}>
                <label className="text-xxs text-muted block mb-1">{t('Alamat link Anda:')} {window.location.origin}{t('/ref/')}</label>
                <input
                  type="text"
                  className="form-input text-xs"
                  placeholder={t('Contoh: sitinet-berkah')}
                  value={customSlug}
                  onChange={e => setCustomSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                  required
                />
              </div>
              <button 
                type="submit" 
                className="btn btn-secondary text-xs py-2.5"
                disabled={savingSlug || !customSlug || customSlug.trim() === reseller?.slug}
              >
                {t(savingSlug ? 'Menyimpan...' : 'Perbarui Slug')}
              </button>
            </div>
            <span className="text-xxs text-muted block mt-1">{t('Hanya huruf kecil, angka, dan tanda hubung (-). Link lama berhenti berfungsi setelah slug diganti.')}</span>
          </form>
        </div>

        {/* Info Box */}
        <div className="card h-fit" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
            <Gift style={{ width: '20px', height: '20px', color: 'var(--warning)' }} />
            <span>{t('Program Komisi')}</span>
          </h3>

          <div className="p-4 rounded-md mb-4 text-center" style={{ backgroundColor: 'rgba(245, 158, 11, 0.05)', border: '1px solid rgba(245, 158, 11, 0.1)' }}>
            <span className="text-xs text-muted block mb-1">{t('Persentase Komisi')}</span>
            <h2 className="text-4xl font-extrabold text-warning">{reseller ? ratePercent(reseller.commissionRate) : '-'}%</h2>
            <span className="text-xxs text-muted mt-2 block">{t(COMMISSION_TEXT[reseller?.commissionBasis ?? 'bill'].from)}</span>
          </div>

          <div className="text-xs text-muted flex flex-col gap-2">
            <div className="flex gap-2 items-start">
              <span>✅</span>
              <span>{t(COMMISSION_TEXT[reseller?.commissionBasis ?? 'bill'].rule)}</span>
            </div>
            <div className="flex gap-2 items-start">
              <span>✅</span>
              <span>{t('Anda mendapat pesan WhatsApp saat komisi masuk.')}</span>
            </div>
            <div className="flex gap-2 items-start">
              <span>✅</span>
              <span>{t('Saldo komisi dapat digunakan langsung untuk membeli stok voucher hotspot.')}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid-3 gap-6">
        {/* Left Side: Referred Customers Details */}
        <div className="col-span-2 card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <h3 className="text-lg font-bold mb-4 pb-3 flex items-center gap-2" style={{ borderBottom: '1px solid var(--glass-border)' }}>
            <Users style={{ width: '18px', height: '18px', color: 'var(--primary-clr)' }} />
            <span>{t('Detail Pelanggan Terdaftar ({n})', { n: referredCustomers.length })}</span>
          </h3>

          {referredCustomers.length === 0 ? (
            <div className="text-center py-10">
              <p className="text-muted mb-0">{t('Belum ada pelanggan terdaftar menggunakan link referral Anda.')}</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table>
                <thead>
                  <tr>
                    <th>{t('Nama Pelanggan')}</th>
                    <th>{t('Nomor Telepon')}</th>
                    <th>{t('Alamat')}</th>
                    <th>{t('Paket Layanan')}</th>
                    <th>{t('Tanggal Disetujui')}</th>
                  </tr>
                </thead>
                <tbody>
                  {referredCustomers.map(cust => (
                    <tr key={cust.id}>
                      <td className="font-semibold text-sm">{cust.nameKtp}</td>
                      <td className="text-xs text-muted">{cust.phone}</td>
                      <td className="text-xs text-muted" style={{ maxWidth: '180px', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }} title={cust.address}>
                        {cust.address}
                      </td>
                      <td>
                        <div className="font-semibold text-xs">{cust.package.name}</div>
                        <div className="text-xxs text-muted">{money(cust.package.price)}</div>
                      </td>
                      <td className="text-xs text-muted">
                        {cust.reviewedAt ? date(cust.reviewedAt) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Side: Commission Transaction History */}
        <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <h3 className="text-lg font-bold mb-4 pb-3 flex items-center gap-2" style={{ borderBottom: '1px solid var(--glass-border)' }}>
            <DollarSign style={{ width: '18px', height: '18px', color: 'var(--success)' }} />
            <span>{t('Mutasi Komisi Masuk')}</span>
          </h3>

          {commissionTransactions.length === 0 ? (
            <div className="text-center py-10">
              <p className="text-muted text-sm mb-0">{t('Belum ada komisi masuk.')}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3" style={{ maxHeight: '450px', overflowY: 'auto' }}>
              {commissionTransactions.map(tx => (
                <div key={tx.id} className="p-3 rounded-md" style={{ backgroundColor: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)' }}>
                  <div className="flex justify-between items-start mb-1">
                    <strong className="text-xs" style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '140px' }} title={ledgerText(tx.description)}>
                      {ledgerText(tx.description).replace(/^Komisi referral( pelanggan baru)?: /, '')}
                    </strong>
                    <span className="font-mono text-sm font-bold text-success">+{money(tx.amount)}</span>
                  </div>
                  <div className="text-xxs text-muted text-right mt-1">
                    {date(tx.createdAt, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
