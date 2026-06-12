'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { 
  Wallet, 
  Send, 
  ArrowLeft, 
  CheckCircle2, 
  AlertCircle, 
  CreditCard, 
  Info,
  Clock
} from 'lucide-react';

interface DepositTransaction {
  id: string;
  amount: number;
  description: string;
  createdAt: string;
}

interface PaymentMethod {
  bank: string;
  accountNo: string;
  holder: string;
}

export default function ResellerDepositPage() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.slug as string;

  const [loading, setLoading] = useState(true);
  const [balance, setBalance] = useState<number>(0);
  const [deposits, setDeposits] = useState<DepositTransaction[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Form State
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [form, setForm] = useState({
    amount: '',
    senderBank: '',
    senderName: '',
    notes: ''
  });

  const fetchDepositData = async () => {
    try {
      const token = localStorage.getItem('lnb_token');
      if (!token) {
        router.push(`/t/${tenantSlug}/login`);
        return;
      }

      const res = await fetch(`/api/reseller/deposit`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal memuat data deposit.');
        setLoading(false);
        return;
      }

      setBalance(data.balance);
      setDeposits(data.deposits);
      setPaymentMethods(data.paymentMethods);
    } catch (err) {
      setError('Kesalahan koneksi internet.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDepositData();
  }, [tenantSlug, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setConfirmLoading(true);

    try {
      const token = localStorage.getItem('lnb_token');
      const res = await fetch(`/api/reseller/deposit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(form)
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal mengirim konfirmasi.');
        setConfirmLoading(false);
        return;
      }

      setSuccess('Konfirmasi transfer berhasil dikirim. WhatsApp notifikasi telah terkirim ke admin.');
      setForm({
        amount: '',
        senderBank: '',
        senderName: '',
        notes: ''
      });
      // Refresh list
      await fetchDepositData();
    } catch (err) {
      setError('Terjadi kesalahan jaringan.');
    } finally {
      setConfirmLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-24">
      {/* Top Navigation */}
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
          <CheckCircle2 className="flex-shrink-0" style={{ width: '18px', height: '18px', color: 'var(--success)' }} />
          <span>{success}</span>
        </div>
      )}

      <div className="grid-3 gap-24">
        {/* Left Col: Instructions & Bank details */}
        <div className="col-span-2 flex flex-col gap-24">
          <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <h3 className="text-lg font-bold mb-16 flex items-center gap-8">
              <CreditCard style={{ width: '20px', height: '20px', color: 'var(--primary-clr)' }} />
              <span>Rekening Pembayaran / Transfer</span>
            </h3>
            
            <p className="text-sm text-muted mb-20">Silakan lakukan transfer ke salah satu rekening resmi di bawah ini untuk mengisi ulang saldo deposit reseller Anda.</p>

            <div className="grid-3 gap-16">
              {loading ? (
                <div className="col-span-3 text-center py-20 text-muted">Memuat rekening tujuan...</div>
              ) : paymentMethods.map((method, idx) => (
                <div key={idx} className="p-16 rounded-md flex flex-col justify-between" style={{ backgroundColor: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)' }}>
                  <div>
                    <strong className="text-primary-clr text-sm block mb-8">{method.bank}</strong>
                    <h4 className="text-base font-mono font-bold tracking-wider mb-4">{method.accountNo}</h4>
                  </div>
                  <span className="text-xs text-muted mt-8">a/n {method.holder}</span>
                </div>
              ))}
            </div>

            <div className="p-12 rounded-md mt-20 flex gap-12 items-start" style={{ backgroundColor: 'rgba(59, 130, 246, 0.05)', border: '1px solid rgba(59, 130, 246, 0.1)' }}>
              <Info style={{ width: '16px', height: '16px', color: 'var(--primary-clr)', marginTop: '2px' }} />
              <div className="text-xs text-muted">
                <strong>Penting:</strong> Setelah melakukan transfer bank, pastikan Anda mengisi form konfirmasi di sebelah kanan. Admin akan memverifikasi mutasi bank dan saldo Anda akan terisi otomatis.
              </div>
            </div>
          </div>

          {/* Deposit History */}
          <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <h3 className="text-lg font-bold mb-16 flex items-center gap-8">
              <Clock style={{ width: '20px', height: '20px', color: 'var(--success)' }} />
              <span>Riwayat Top-Up Saldo</span>
            </h3>

            {loading ? (
              <div className="text-center py-20 text-muted">Memuat data riwayat...</div>
            ) : deposits.length === 0 ? (
              <div className="text-center py-30 text-muted">Belum ada riwayat top-up.</div>
            ) : (
              <div className="table-responsive">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Tanggal</th>
                      <th>Keterangan</th>
                      <th className="text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deposits.map(dep => {
                      const isPending = dep.description?.includes('[PENDING]');
                      return (
                        <tr key={dep.id}>
                          <td className="text-xs text-muted">{new Date(dep.createdAt).toLocaleDateString('id-ID', { hour: '2-digit', minute: '2-digit' })}</td>
                          <td>
                            <span className="text-sm font-medium block">{dep.description}</span>
                          </td>
                          <td className="text-right font-mono font-bold" style={{ color: isPending ? 'var(--warning)' : 'var(--success)' }}>
                            {isPending ? 'Pending' : `+Rp ${dep.amount.toLocaleString('id-ID')}`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right Col: Confirmation Form */}
        <div className="card h-fit" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
          <h3 className="text-lg font-bold mb-16 flex items-center gap-8">
            <Send style={{ width: '20px', height: '20px', color: 'var(--primary-clr)' }} />
            <span>Konfirmasi Transfer</span>
          </h3>

          <form onSubmit={handleSubmit} className="flex flex-col gap-16">
            <div className="form-group">
              <label className="form-label font-semibold">Nominal Transfer (Rp)</label>
              <input
                type="number"
                min="10000"
                className="form-input"
                placeholder="Contoh: 100000"
                value={form.amount}
                onChange={e => setForm(prev => ({ ...prev, amount: e.target.value }))}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label font-semibold">Bank Pengirim Anda</label>
              <input
                type="text"
                className="form-input"
                placeholder="Contoh: BCA / Mandiri / Cash"
                value={form.senderBank}
                onChange={e => setForm(prev => ({ ...prev, senderBank: e.target.value }))}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label font-semibold">Nama Rekening Pengirim</label>
              <input
                type="text"
                className="form-input"
                placeholder="Contoh: Siti Aminah"
                value={form.senderName}
                onChange={e => setForm(prev => ({ ...prev, senderName: e.target.value }))}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label font-semibold">Catatan Tambahan (Opsional)</label>
              <textarea
                className="form-input"
                rows={3}
                placeholder="Misal: Sudah ditransfer jam 10:15 WIB"
                value={form.notes}
                onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary w-full mt-12 flex justify-center items-center gap-8"
              disabled={confirmLoading}
            >
              <Send style={{ width: '16px', height: '16px' }} />
              <span>{confirmLoading ? 'Mengirim...' : 'Kirim Konfirmasi'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
