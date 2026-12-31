'use client';
import MoneyInput from '@/components/MoneyInput';
import { moneySymbol } from '@/lib/isp-money';
import { useLanguage } from '@/components/LanguageProvider';
import { ledgerState, ledgerText } from '@/lib/partner-ledger';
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

interface DepositTransaction {
  id: string;
  amount: number;
  description: string;
  createdAt: string;
}

export default function ResellerDepositPage() {
  const router = useRouter();
  const { t, money, date, setIsp } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [deposits, setDeposits] = useState<DepositTransaction[]>([]);
  const [contact, setContact] = useState<{ name: string; phone: string | null; manualTransferInfo?: string | null } | null>(null);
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
      setIsp(data.locale);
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
          <CheckCircle2 className="shrink-0" style={{ width: '18px', height: '18px', color: 'var(--success)' }} />
          <span>{t(success)}</span>
        </div>
      )}

      <div className="grid-3 gap-6">
        {/* Left Col: Instructions & Bank details */}
        <div className="col-span-2 flex flex-col gap-6">
          <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <CreditCard style={{ width: '20px', height: '20px', color: 'var(--primary-clr)' }} />
              <span>{t('Rekening Pembayaran / Transfer')}</span>
            </h3>
            
            {contact?.manualTransferInfo ? (
              <div className="text-sm">
                <p className="text-muted">{t('Transfer ke rekening berikut, lalu isi form konfirmasi.')}</p>
                <p style={{ whiteSpace: 'pre-line' }}><strong>{contact.manualTransferInfo}</strong></p>
                {contact.phone && <p className="text-muted">{t('Pertanyaan: WhatsApp {isp} di {phone}', { isp: contact.name, phone: contact.phone })}</p>}
              </div>
            ) : (
              <p className="text-sm text-muted">
                {t('Minta nomor rekening tujuan langsung ke admin {isp}, lalu transfer dan isi form konfirmasi. Jangan transfer ke rekening yang tidak dikonfirmasi admin.', { isp: contact?.name ?? 'ISP' })}
                {contact?.phone && <>{' '}{t('WhatsApp:')}{' '}<strong>{contact.phone}</strong></>}
              </p>
            )}

            <div className="p-3 rounded-md mt-5 flex gap-3 items-start" style={{ backgroundColor: 'rgba(59, 130, 246, 0.05)', border: '1px solid rgba(59, 130, 246, 0.1)' }}>
              <Info style={{ width: '16px', height: '16px', color: 'var(--primary-clr)', marginTop: '2px' }} />
              <div className="text-xs text-muted">
                <strong>{t('Penting:')}</strong> {t('Setelah transfer, isi form konfirmasi. Saldo bertambah setelah admin memeriksa mutasi bank.')}
              </div>
            </div>
          </div>

          {/* Deposit History */}
          <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <Clock style={{ width: '20px', height: '20px', color: 'var(--success)' }} />
              <span>{t('Riwayat Top-Up Saldo')}</span>
            </h3>

            {loading ? (
              <div className="text-center py-5 text-muted">{t('Memuat data riwayat...')}</div>
            ) : deposits.length === 0 ? (
              <div className="text-center py-7.5 text-muted">{t('Belum ada riwayat top-up.')}</div>
            ) : (
              <div className="table-responsive">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Tanggal')}</th>
                      <th>{t('Keterangan')}</th>
                      <th className="text-right">{t('Nominal')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deposits.map(dep => {
                      const state = ledgerState(dep.description);
                      return (
                        <tr key={dep.id}>
                          <td className="text-xs text-muted">{date(dep.createdAt, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                          <td>
                            <span className="text-sm font-medium block">{t(ledgerText(dep.description))}</span>
                          </td>
                          <td className="text-right font-mono font-bold" style={{ color: state === 'pending' ? 'var(--warning)' : state === 'rejected' ? 'var(--danger)' : 'var(--success)' }}>
                            {state ? t(state === 'pending' ? 'Menunggu' : 'Ditolak') : `+${money(dep.amount)}`}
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
            <span>{t('Konfirmasi Transfer')}</span>
          </h3>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="form-group">
              <label className="form-label font-semibold">{t('Nominal Transfer')} ({moneySymbol()})</label>
              <MoneyInput
                className="form-input"
                placeholder={t('Contoh: 100000')}
                value={form.amount}
                onChange={amount => setForm(prev => ({ ...prev, amount }))}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label font-semibold">{t('Bank Pengirim Anda')}</label>
              <input
                type="text"
                className="form-input"
                placeholder={t('Contoh: BCA / Mandiri / Cash')}
                value={form.senderBank}
                onChange={e => setForm(prev => ({ ...prev, senderBank: e.target.value }))}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label font-semibold">{t('Nama Rekening Pengirim')}</label>
              <input
                type="text"
                className="form-input"
                placeholder={t('Contoh: Siti Aminah')}
                value={form.senderName}
                onChange={e => setForm(prev => ({ ...prev, senderName: e.target.value }))}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label font-semibold">{t('Catatan Tambahan (Opsional)')}</label>
              <textarea
                className="form-input"
                rows={3}
                placeholder={t('Misal: Sudah ditransfer jam 10:15')}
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
              <span>{t(confirmLoading ? 'Mengirim...' : 'Kirim Konfirmasi')}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
