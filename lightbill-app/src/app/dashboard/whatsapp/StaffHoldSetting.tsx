'use client';

import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const OPTIONS = [
  [15, '15 menit'], [30, '30 menit'], [60, '1 jam'], [120, '2 jam'], [240, '4 jam'], [720, '12 jam'],
  [0, 'Hanya setelah chat ditutup'],
] as const;

/** How long the bot stays quiet after staff reply in a chat. Saved on change. */
export default function StaffHoldSetting({ minutes, onSaved }: { minutes: number; onSaved: () => void }) {
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async (value: number) => {
    setPending(value);
    setError(null);
    try {
      const res = await apiFetch('/api/whatsapp', { method: 'POST', body: JSON.stringify({ action: 'save_settings', settings: { staffHoldMinutes: value } }) });
      const data = await res.json();
      if (data.success) await onSaved();
      else setError(data.error || 'Gagal menyimpan.');
    } catch (err) {
      setError(errorMessage(err) || 'Kesalahan sistem.');
    } finally {
      setPending(null);
    }
  };

  const value = pending ?? minutes;
  return (
    <div className="border-b pb-3">
      <label htmlFor="staff-hold" className="font-bold text-xs text-foreground block mb-1">Bot aktif lagi setelah staf tidak membalas</label>
      <select id="staff-hold" className="form-control w-full text-xs" value={value} disabled={pending !== null} onChange={(e) => save(Number(e.target.value))}>
        {!OPTIONS.some(([m]) => m === value) && <option value={value}>{value} menit</option>}
        {OPTIONS.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
      </select>
      <p className="text-xxs text-muted mt-1">Bot berhenti menjawab begitu staf membalas di Live Chat. Waktu dihitung dari balasan staf terakhir.</p>
      {error && <p className="text-xs text-danger mt-1">{error}</p>}
    </div>
  );
}
