'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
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
  balance: number;
}

export default function ResellerReferralPage() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.slug as string;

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
      const token = localStorage.getItem('lnb_token');
      if (!token) {
        router.push(`/t/${tenantSlug}/login`);
        return;
      }

      // Fetch dashboard api which already has referred customers and transaction logs
      const res = await fetch(`/api/reseller/dashboard`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal memuat data referral.');
        setLoading(false);
        return;
      }

      setReseller({
        name: data.mitra.name,
        slug: data.mitra.slug || '',
        commissionRate: data.mitra.commissionRate,
        balance: data.mitra.balance
      });
      setCustomSlug(data.mitra.slug || '');
      setReferredCustomers(data.stats.referredCustomers || []);
      
      // Filter transactions for commission type
      const commissions = (data.transactions || []).filter((tx: Transaction) => tx.type === 'commission');
      setCommissionTransactions(commissions);

    } catch (err) {
      setError('Kesalahan koneksi saat mengambil data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReferralData();
  }, [tenantSlug, router]);

  const handleCopyLink = () => {
    if (!reseller) return;
    const refLink = `${window.location.origin}/ref/${reseller.slug}`;
    navigator.clipboard.writeText(refLink);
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
      const token = localStorage.getItem('lnb_token');
      const res = await fetch(`/api/reseller/referral-link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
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
    } catch (err) {
      setError('Terjadi kesalahan koneksi.');
    } finally {
      setSavingSlug(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '60vh' }}>
        <div className="card text-center" style={{ padding: '40px' }}>
          <div className="spinner mb-16" style={{ margin: '0 auto' }}></div>
          <p className="text-muted">Memuat data referral...</p>
        </div>
      </div>
    );
  }

  const referralLink = reseller ? `${window.location.origin}/ref/${reseller.slug}` : '';

  return (
    <div className="flex flex-col gap-24">
      {/* Back Button */}
      <div>
        <button className="btn btn-secondary flex items-center gap-8" onClick={() => router.push(`/t/${tenantSlug}/reseller`)}>
          <ArrowLeft style={{ width: '16px', height: '16px' }} />
          <span>Kembali ke Dashboard</span>
        </button>
      </div>

      {error && (
        <div className="alert alert-error flex items-start gap-8">
          <AlertCircle className="flex-shrink-0" style={{ width: '18px', height: '18px' }} />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="alert alert-success flex items-start gap-8">
          <CheckCircle className="flex-shrink-0" style={{ width: '18px', height: '18px', color: 'var(--success)' }} />
          <span>{success}</span>
        </div>
      )}

      {/* Referral Link & Slug Customizer Card */}
      <div className="grid-3 gap-24">
        <div className="col-span-2 card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <h3 className="text-lg font-bold mb-16 flex items-center gap-8">
            <Link style={{ width: '20px', height: '20px', color: 'var(--primary-clr)' }} />
            <span>Link Referral & Promosi Anda</span>
          </h3>

          <p className="text-sm text-muted mb-20">Sebarkan link referral unik Anda ke calon pelanggan. Ketika pelanggan mendaftar melalui link ini dan membayar tagihan pertama mereka, komisi akan otomatis ditambahkan ke saldo deposit Anda.</p>

          <div className="flex items-center gap-12 flex-wrap mb-24">
            <input
              type="text"
              readOnly
              value={referralLink}
              className="form-input font-mono text-sm py-12 flex-1"
              style={{ minWidth: '280px' }}
            />
            <button className="btn btn-primary flex items-center gap-8 py-12 px-20" onClick={handleCopyLink}>
              {copied ? <CheckCircle style={{ width: '16px', height: '16px', color: 'var(--success)' }} /> : <Copy style={{ width: '16px', height: '16px' }} />}
              <span>{copied ? 'Disalin' : 'Copy Link'}</span>
            </button>
          </div>

          {/* Customize Slug Form */}
          <form onSubmit={handleSaveSlug} style={{ borderTop: '1px solid var(--glass-border)', paddingTop: '20px' }}>
            <h4 className="text-sm font-bold mb-8 flex items-center gap-6">
              <Edit3 style={{ width: '16px', height: '16px', color: 'var(--warning)' }} />
              <span>Kustomisasi Slug Referral</span>
            </h4>
            <p className="text-xs text-muted mb-16">Ubah bagian akhir dari link referral Anda (slug) agar lebih personal dan mudah diingat.</p>

            <div className="flex items-end gap-12 flex-wrap">
              <div className="form-group mb-0" style={{ flex: 1, minWidth: '220px' }}>
                <label className="text-xxs text-muted block mb-4">Domain Anda: {window.location.origin}/ref/</label>
                <input
                  type="text"
                  className="form-input text-xs"
                  placeholder="Contoh: sitinet-berkah"
                  value={customSlug}
                  onChange={e => setCustomSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                  required
                />
              </div>
              <button 
                type="submit" 
                className="btn btn-secondary text-xs py-10"
                disabled={savingSlug || !customSlug || customSlug.trim() === reseller?.slug}
              >
                {savingSlug ? 'Menyimpan...' : 'Perbarui Slug'}
              </button>
            </div>
            <span className="text-xxs text-muted block mt-4">Hanya diperbolehkan huruf kecil, angka, dan tanda hubung (-).</span>
          </form>
        </div>

        {/* Info Box */}
        <div className="card h-fit" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <h3 className="text-lg font-bold mb-16 flex items-center gap-8">
            <Gift style={{ width: '20px', height: '20px', color: 'var(--warning)' }} />
            <span>Program Komisi</span>
          </h3>

          <div className="p-16 rounded-md mb-16 text-center" style={{ backgroundColor: 'rgba(245, 158, 11, 0.05)', border: '1px solid rgba(245, 158, 11, 0.1)' }}>
            <span className="text-xs text-muted block mb-4">Persentase Komisi</span>
            <h2 className="text-4xl font-extrabold text-warning">{(reseller ? reseller.commissionRate * 100 : 10).toFixed(0)}%</h2>
            <span className="text-xxs text-muted mt-8 block">Dari total nilai paket bulanan pelanggan yang mendaftar</span>
          </div>

          <div className="text-xs text-muted flex flex-col gap-8">
            <div className="flex gap-8 items-start">
              <span>✅</span>
              <span>Komisi dihitung dari tagihan pertama yang dilunasi oleh pelanggan.</span>
            </div>
            <div className="flex gap-8 items-start">
              <span>✅</span>
              <span>WhatsApp notifikasi akan langsung terkirim saat komisi masuk.</span>
            </div>
            <div className="flex gap-8 items-start">
              <span>✅</span>
              <span>Saldo komisi dapat digunakan langsung untuk membeli stok voucher hotspot.</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid-3 gap-24">
        {/* Left Side: Referred Customers Details */}
        <div className="col-span-2 card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <h3 className="text-lg font-bold mb-16 pb-12 flex items-center gap-8" style={{ borderBottom: '1px solid var(--glass-border)' }}>
            <Users style={{ width: '18px', height: '18px', color: 'var(--primary-clr)' }} />
            <span>Detail Pelanggan Terdaftar ({referredCustomers.length})</span>
          </h3>

          {referredCustomers.length === 0 ? (
            <div className="text-center py-40">
              <p className="text-muted mb-0">Belum ada pelanggan terdaftar menggunakan link referral Anda.</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Nama Pelanggan</th>
                    <th>Nomor Telepon</th>
                    <th>Alamat</th>
                    <th>Paket Layanan</th>
                    <th>Tanggal Disetujui</th>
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
                        <div className="text-xxs text-muted">Rp {cust.package.price.toLocaleString('id-ID')}</div>
                      </td>
                      <td className="text-xs text-muted">
                        {cust.reviewedAt ? new Date(cust.reviewedAt).toLocaleDateString('id-ID') : '-'}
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
          <h3 className="text-lg font-bold mb-16 pb-12 flex items-center gap-8" style={{ borderBottom: '1px solid var(--glass-border)' }}>
            <DollarSign style={{ width: '18px', height: '18px', color: 'var(--success)' }} />
            <span>Mutasi Komisi Masuk</span>
          </h3>

          {commissionTransactions.length === 0 ? (
            <div className="text-center py-40">
              <p className="text-muted text-sm mb-0">Belum ada komisi masuk.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-12" style={{ maxHeight: '450px', overflowY: 'auto' }}>
              {commissionTransactions.map(tx => (
                <div key={tx.id} className="p-12 rounded-md" style={{ backgroundColor: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)' }}>
                  <div className="flex justify-between items-start mb-4">
                    <strong className="text-xs" style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '140px' }} title={tx.description || ''}>
                      {tx.description?.replace('Komisi referral: ', '')}
                    </strong>
                    <span className="font-mono text-sm font-bold text-success">+Rp {tx.amount.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="text-xxs text-muted text-right mt-4">
                    {new Date(tx.createdAt).toLocaleDateString('id-ID', { hour: '2-digit', minute: '2-digit' })}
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
