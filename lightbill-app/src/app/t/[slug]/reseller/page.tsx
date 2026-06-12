'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { 
  Wallet, 
  Ticket, 
  Users, 
  TrendingUp, 
  ArrowUpRight, 
  ArrowDownRight, 
  PlusCircle, 
  Gift, 
  Copy, 
  CheckCircle,
  FileText,
  UserCheck
} from 'lucide-react';

interface Transaction {
  id: string;
  type: 'deposit' | 'purchase' | 'commission';
  amount: number;
  description: string;
  createdAt: string;
}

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

interface MitraData {
  id: string;
  name: string;
  phone: string;
  balance: number;
  commissionRate: number;
  slug: string;
  tenant: {
    name: string;
  };
}

interface Stats {
  activeVouchers: number;
  usedVouchers: number;
  referralCount: number;
  referredCustomers: ReferredCustomer[];
}

export default function ResellerDashboard() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.slug as string;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mitra, setMitra] = useState<MitraData | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        const token = localStorage.getItem('lnb_token');
        if (!token) {
          router.push(`/t/${tenantSlug}/login`);
          return;
        }

        const res = await fetch(`/api/reseller/dashboard`, {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });

        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Gagal mengambil data dashboard.');
          setLoading(false);
          return;
        }

        setMitra(data.mitra);
        setStats(data.stats);
        setTransactions(data.transactions);
      } catch (err) {
        setError('Terjadi kesalahan koneksi saat memuat data.');
      } finally {
        setLoading(false);
      }
    };

    fetchDashboardData();
  }, [tenantSlug, router]);

  const handleCopyLink = () => {
    if (!mitra) return;
    const appUrl = window.location.origin;
    const refLink = `${appUrl}/ref/${mitra.slug}`;
    navigator.clipboard.writeText(refLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '60vh' }}>
        <div className="card text-center" style={{ padding: '40px' }}>
          <div className="spinner mb-16" style={{ margin: '0 auto' }}></div>
          <p className="text-muted">Memuat data portal reseller...</p>
        </div>
      </div>
    );
  }

  if (error || !mitra || !stats) {
    return (
      <div className="alert alert-error">
        <span>⚠️ {error || 'Gagal memuat data reseller.'}</span>
      </div>
    );
  }

  const referralLink = `${window.location.origin}/ref/${mitra.slug}`;

  return (
    <div className="flex flex-col gap-24">
      {/* Welcome Banner */}
      <div className="card relative overflow-hidden" style={{ background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.15) 0%, rgba(168, 85, 247, 0.15) 100%)', border: '1px solid var(--glass-border)' }}>
        <div className="flex justify-between items-center flex-wrap gap-16">
          <div>
            <h3 className="text-2xl font-bold mb-4">Selamat Datang, {mitra.name}!</h3>
            <p className="text-sm text-muted mb-0">Kelola deposit voucher, referral komisi, dan pantau bisnis reseller Anda bersama {mitra.tenant.name}.</p>
          </div>
          <div className="flex gap-12">
            <button className="btn btn-primary flex items-center gap-8" onClick={() => router.push(`/t/${tenantSlug}/reseller/vouchers`)}>
              <Ticket style={{ width: '16px', height: '16px' }} />
              <span>Beli Voucher</span>
            </button>
            <button className="btn btn-secondary flex items-center gap-8" onClick={() => router.push(`/t/${tenantSlug}/reseller/deposit`)}>
              <PlusCircle style={{ width: '16px', height: '16px' }} />
              <span>Top-Up Saldo</span>
            </button>
          </div>
        </div>
      </div>

      {/* Grid Stats */}
      <div className="grid-4 gap-16">
        <div className="card flex flex-col justify-between" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <div className="flex justify-between items-start mb-16">
            <div>
              <span className="text-xs text-muted uppercase tracking-wider block mb-4">Saldo Anda</span>
              <h3 className="text-2xl font-extrabold" style={{ color: 'var(--primary-clr)' }}>Rp {mitra.balance.toLocaleString('id-ID')}</h3>
            </div>
            <div className="p-8 rounded-md" style={{ backgroundColor: 'rgba(59, 130, 246, 0.1)', color: 'var(--primary-clr)' }}>
              <Wallet style={{ width: '24px', height: '24px' }} />
            </div>
          </div>
          <div className="text-xs text-muted flex items-center gap-4">
            <PlusCircle style={{ width: '12px', height: '12px', color: 'var(--success)' }} />
            <span>Gunakan untuk stok voucher hotspot</span>
          </div>
        </div>

        <div className="card flex flex-col justify-between" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <div className="flex justify-between items-start mb-16">
            <div>
              <span className="text-xs text-muted uppercase tracking-wider block mb-4">Voucher Aktif (Stok)</span>
              <h3 className="text-2xl font-extrabold">{stats.activeVouchers} <span className="text-sm font-normal text-muted">pcs</span></h3>
            </div>
            <div className="p-8 rounded-md" style={{ backgroundColor: 'rgba(16, 185, 129, 0.1)', color: 'var(--success)' }}>
              <Ticket style={{ width: '24px', height: '24px' }} />
            </div>
          </div>
          <div className="text-xs text-muted flex items-center gap-4">
            <span>Sudah digunakan: <strong>{stats.usedVouchers} pcs</strong></span>
          </div>
        </div>

        <div className="card flex flex-col justify-between" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <div className="flex justify-between items-start mb-16">
            <div>
              <span className="text-xs text-muted uppercase tracking-wider block mb-4">Referral Terdaftar</span>
              <h3 className="text-2xl font-extrabold">{stats.referralCount} <span className="text-sm font-normal text-muted">user</span></h3>
            </div>
            <div className="p-8 rounded-md" style={{ backgroundColor: 'rgba(245, 158, 11, 0.1)', color: 'var(--warning)' }}>
              <Users style={{ width: '24px', height: '24px' }} />
            </div>
          </div>
          <div className="text-xs text-muted flex items-center gap-4">
            <TrendingUp style={{ width: '12px', height: '12px', color: 'var(--warning)' }} />
            <span>Komisi: <strong>{(mitra.commissionRate * 100).toFixed(0)}%</strong> dari paket bulanan</span>
          </div>
        </div>

        <div className="card flex flex-col justify-between" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <div className="flex justify-between items-start mb-16">
            <div>
              <span className="text-xs text-muted uppercase tracking-wider block mb-4">Referral Link Anda</span>
              <div className="flex items-center gap-8 mt-4">
                <input
                  type="text"
                  readOnly
                  value={referralLink}
                  className="form-input text-xs font-mono py-4"
                  style={{ width: '120px', textOverflow: 'ellipsis' }}
                />
                <button className="btn btn-secondary py-4 px-8 flex items-center gap-4" onClick={handleCopyLink} title="Salin Link">
                  {copied ? <CheckCircle style={{ width: '12px', height: '12px', color: 'var(--success)' }} /> : <Copy style={{ width: '12px', height: '12px' }} />}
                  <span className="text-xxs">{copied ? 'Disalin' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <div className="p-8 rounded-md" style={{ backgroundColor: 'rgba(139, 92, 246, 0.1)', color: 'var(--purple)' }}>
              <Gift style={{ width: '24px', height: '24px' }} />
            </div>
          </div>
          <div className="text-xs text-muted">
            Sebarkan link untuk dapatkan komisi bulanan
          </div>
        </div>
      </div>

      <div className="grid-3 gap-24">
        {/* Left Side: Recent Transactions */}
        <div className="col-span-2 card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <div className="flex justify-between items-center mb-16 pb-12" style={{ borderBottom: '1px solid var(--glass-border)' }}>
            <h3 className="text-lg font-bold flex items-center gap-8">
              <FileText style={{ width: '18px', height: '18px', color: 'var(--primary-clr)' }} />
              <span>Riwayat Transaksi Terbaru</span>
            </h3>
            <button className="btn btn-ghost btn-sm" onClick={() => router.push(`/t/${tenantSlug}/reseller/deposit`)}>Detail Deposito</button>
          </div>

          {transactions.length === 0 ? (
            <div className="text-center py-40">
              <p className="text-muted mb-0">Belum ada riwayat transaksi.</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Tipe</th>
                    <th>Keterangan</th>
                    <th className="text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map(tx => {
                    const isCredit = tx.amount > 0;
                    return (
                      <tr key={tx.id}>
                        <td className="text-xs text-muted">{new Date(tx.createdAt).toLocaleDateString('id-ID', { hour: '2-digit', minute: '2-digit' })}</td>
                        <td>
                          <span className={`badge ${tx.type === 'deposit' ? 'badge-success' : tx.type === 'commission' ? 'badge-warning' : 'badge-error'}`} style={{ textTransform: 'capitalize' }}>
                            {tx.type}
                          </span>
                        </td>
                        <td className="text-sm font-semibold">{tx.description}</td>
                        <td className="text-right font-mono font-bold" style={{ color: isCredit ? 'var(--success)' : 'var(--danger)' }}>
                          {isCredit ? '+' : ''}Rp {tx.amount.toLocaleString('id-ID')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Side: Reffered Customers */}
        <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <div className="flex justify-between items-center mb-16 pb-12" style={{ borderBottom: '1px solid var(--glass-border)' }}>
            <h3 className="text-lg font-bold flex items-center gap-8">
              <UserCheck style={{ width: '18px', height: '18px', color: 'var(--warning)' }} />
              <span>Pelanggan Referral</span>
            </h3>
            <span className="badge badge-warning font-bold">{stats.referralCount} Aktif</span>
          </div>

          {stats.referredCustomers.length === 0 ? (
            <div className="text-center py-40">
              <p className="text-muted text-sm mb-8">Belum ada pelanggan terdaftar lewat link Anda.</p>
              <button className="btn btn-secondary btn-xs" onClick={handleCopyLink}>Bagikan Link Referral</button>
            </div>
          ) : (
            <div className="flex flex-col gap-12" style={{ maxHeight: '450px', overflowY: 'auto' }}>
              {stats.referredCustomers.slice(0, 8).map(customer => (
                <div key={customer.id} className="p-12 rounded-md" style={{ backgroundColor: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)' }}>
                  <div className="flex justify-between items-start mb-4">
                    <strong className="text-sm">{customer.nameKtp}</strong>
                    <span className="text-xxs text-success bg-success-light px-6 py-2 rounded-full font-bold">Approved</span>
                  </div>
                  <div className="flex justify-between items-center text-xs text-muted mb-4">
                    <span>{customer.package.name}</span>
                    <span className="font-mono text-primary-clr">Rp {customer.package.price.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="text-xxs text-muted text-right">
                    Aktif: {new Date(customer.reviewedAt).toLocaleDateString('id-ID')}
                  </div>
                </div>
              ))}
              {stats.referredCustomers.length > 8 && (
                <button className="btn btn-ghost btn-sm w-full mt-4" onClick={() => router.push(`/t/${tenantSlug}/reseller/referral`)}>Tampilkan Semua</button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
