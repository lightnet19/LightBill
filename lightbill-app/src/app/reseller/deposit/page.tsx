'use client';
import MoneyInput from '@/components/MoneyInput';
import { money, moneySymbol } from '@/lib/isp-money';
import { useEffect, useState, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { useRouter } from 'next/navigation';
import { 
  Send, 
  ArrowLeft, 
  CheckCircle2, 
  AlertCircle, 
  CreditCard, 
  Info,
  Clock
} from 'lucide-react';
import { apiFetch, hasSession } from '@/lib/api';
import { zoned } from '@/lib/isp-zone';

interface DepositTransaction {
  id: string;
  amount: number;
  description: string;
  createdAt: string;
}

export default function ResellerDepositPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [deposits, setDeposits] = useState<DepositTransaction[]>([]);
  const [contact, setContact] = useState<{ name: string; phone: string | null } | null>(null);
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
      if (!hasSession()) {
        router.push('/login');
        return;
      }

      const res = await apiFetch(`/api/reseller/deposit`, {
        credentials: 'same-origin'
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal memuat data deposit.');
        setLoading(false);
        return;
      }

      setDeposits(data.deposits);
      setContact(data.contact ?? null);
    } catch {
      setError('Kesalahan koneksi internet.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setConfirmLoading(true);

    try {
      const res = await apiFetch(`/api/reseller/deposit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(form)
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal mengirim konfirmasi.');
        setConfirmLoading(false);
        return;
      }

      setSuccess('Konfirmasi transfer berhasil dikirim. Saldo bertambah setelah admin menyetujuinya.');
      setForm({
        amount: '',
        senderBank: '',
        senderName: '',
        notes: ''
      });
      // Refresh list
      await fetchDepositData();
    } catch {
      setError('Terjadi kesalahan jaringan.');
    } finally {
      setConfirmLoading(false);
    }
  };

  const reloadOnRouter = useEffectEvent(() => {
    fetchDepositData();
  });
  useEffect(() => afterEffect(reloadOnRouter), [router]);

  return (
    <div className="flex flex-col gap-6">
      {/* Top Navigation */}
      <div>
        <button className="btn btn-secondary flex items-center gap-2" onClick={() => router.push('/reseller')}>
          <ArrowLeft style={{ width: '16px', height: '16px' }} />
          <span>Kembali ke Dashboard</span>
        </button>
      </div>

      {error && (
        <div className="alert alert-error flex items-start gap-2">
          <AlertCircle className="shrink-0" style={{ width: '18px', height: '18px' }} />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="alert alert-success flex items-start gap-2">
          <CheckCircle2 className="shrink-0" style={{ width: '18px', height: '18px', color: 'var(--success)' }} />
          <span>{success}</span>
        </div>
      )}

      <div className="grid-3 gap-6">
        {/* Left Col: Instructions & Bank details */}
        <div className="col-span-2 flex flex-col gap-6">
          <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <CreditCard style={{ width: '20px', height: '20px', color: 'var(--primary-clr)' }} />
              <span>Rekening Pembayaran / Transfer</span>
            </h3>
            
            <p className="text-sm text-muted">
              Minta nomor rekening tujuan langsung ke admin{contact ? <> <strong>{contact.name}</strong></> : ' ISP Anda'}
              {contact?.phone ? <> di nomor <strong>{contact.phone}</strong></> : ''}, lalu transfer dan isi form konfirmasi.
              Jangan transfer ke rekening yang tidak dikonfirmasi admin.
            </p>

            <div className="p-3 rounded-md mt-5 flex gap-3 items-start" style={{ backgroundColor: 'rgba(59, 130, 246, 0.05)', border: '1px solid rgba(59, 130, 246, 0.1)' }}>
              <Info style={{ width: '16px', height: '16px', color: 'var(--primary-clr)', marginTop: '2px' }} />
              <div className="text-xs text-muted">
                <strong>Penting:</strong> Setelah melakukan transfer bank, pastikan Anda mengisi form konfirmasi di sebelah kanan. Admin akan memverifikasi mutasi bank dan saldo Anda akan terisi otomatis.
              </div>
            </div>
          </div>

          {/* Deposit History */}
          <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <Clock style={{ width: '20px', height: '20px', color: 'var(--success)' }} />
              <span>Riwayat Top-Up Saldo</span>
            </h3>

            {loading ? (
              <div className="text-center py-5 text-muted">Memuat data riwayat...</div>
            ) : deposits.length === 0 ? (
              <div className="text-center py-7.5 text-muted">Belum ada riwayat top-up.</div>
            ) : (
              <div className="table-responsive">
                <table>
                  <thead>
                    <tr>
                      <th>Tanggal</th>
                      <th>Keterangan</th>
                      <th className="text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deposits.map(dep => {
                      const isPending = dep.description?.startsWith('[PENDING]');
                      const isRejected = dep.description?.startsWith('[DITOLAK]');
                      return (
                        <tr key={dep.id}>
                          <td className="text-xs text-muted">{new Date(dep.createdAt).toLocaleDateString('id-ID', zoned({ hour: '2-digit', minute: '2-digit' }))}</td>
                          <td>
                            <span className="text-sm font-medium block">{dep.description}</span>
                          </td>
                          <td className="text-right font-mono font-bold" style={{ color: isPending ? 'var(--warning)' : isRejected ? 'var(--danger)' : 'var(--success)' }}>
                            {isPending ? 'Pending' : isRejected ? 'Ditolak' : `+${money(dep.amount)}`}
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
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
            <Send style={{ width: '20px', height: '20px', color: 'var(--primary-clr)' }} />
            <span>Konfirmasi Transfer</span>
          </h3>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="form-group">
              <label className="form-label font-semibold">Nominal Transfer ({moneySymbol()})</label>
              <MoneyInput
                className="form-input"
                placeholder="Contoh: 100000"
                value={form.amount}
                onChange={amount => setForm(prev => ({ ...prev, amount }))}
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
                placeholder="Misal: Sudah ditransfer jam 10:15"
                value={form.notes}
                onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary w-full mt-3 flex justify-center items-center gap-2"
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
