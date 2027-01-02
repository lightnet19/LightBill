'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

type Kind = 'chat' | 'gangguan' | 'tagihan' | 'lainnya';
interface Recipient { name: string; channel: 'whatsapp' | 'telegram'; to: string; kinds: Kind[]; escalation: boolean }

const KINDS: [Kind, string][] = [['chat', 'Chat menunggu'], ['gangguan', 'Tiket gangguan'], ['tagihan', 'Tiket tagihan'], ['lainnya', 'Tiket lain']];
const NUMBER_EXAMPLE = '0812… / …@g.us';
const CHAT_ID_EXAMPLE = '-1001234567890';

/** Who is told when something waits for staff who do not have the app open. */
export default function StaffAlertsCard() {
  const { t } = useLanguage();
  const [list, setList] = useState<Recipient[] | null>(null);
  const [minutes, setMinutes] = useState(0);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [telegramReady, setTelegramReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    apiFetch('/api/settings/staff-alerts').then((res) => res.json()).then((data) => {
      if (!data.success) return setMessage({ ok: false, text: data.error || 'Gagal memuat.' });
      setList(data.config.recipients);
      setMinutes(data.config.escalateMinutes);
      setGroups(data.groups);
      setTelegramReady(data.telegramReady);
    }).catch((err) => setMessage({ ok: false, text: errorMessage(err) }));
  }, []);

  if (!list) return message ? <p className="text-xs text-danger">{t(message.text)}</p> : null;

  const change = (index: number, patch: Partial<Recipient>) => setList(list.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const send = async (method: 'PUT' | 'POST', body: unknown, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch('/api/settings/staff-alerts', { method, body: JSON.stringify(body) });
      const data = await res.json();
      setMessage({ ok: !!data.success, text: data.success ? done : data.error || 'Gagal menyimpan.' });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) || 'Kesalahan sistem.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form style={{ maxWidth: 640 }} className="space-y-3" onSubmit={(e) => { e.preventDefault(); send('PUT', { recipients: list, escalateMinutes: minutes }, 'Pemberitahuan staf disimpan.'); }}>
      <div className="border-b pb-3">
        <span className="font-bold text-sm">{t('Pemberitahuan staf')}</span>
        <p className="text-xxs text-muted mt-1">
          {t('Staf tidak selalu membuka aplikasi. Pilih nomor atau grup yang diberi tahu saat ada chat yang menunggu atau tiket baru. Teknisi yang ditugasi diberi tahu lewat nomor di data karyawannya.')}
        </p>
        <p className="text-xxs text-muted mt-1">
          {t('Notifikasi di HP staf tidak perlu diatur di sini: tiap staf menekan “Aktifkan notifikasi” di beranda, dan menerima sesuai perannya.')}
        </p>
        <p className="text-xxs text-muted mt-1">
          {t('Untuk Telegram: masukkan bot ke grup (atau mulai chat dengannya), lalu kirim /idchat untuk mendapatkan ID-nya.')}
          {!telegramReady && <>{' '}<span className="text-danger">{t('Bot Telegram belum diatur di Pengaturan.')}</span></>}
        </p>
      </div>

      {list.map((r, i) => (
        <fieldset key={i} className="bg-dark p-2 rounded-lg border space-y-2">
          <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
            <input className="form-control w-full text-xs" aria-label={t('Nama penerima')} placeholder={t('Nama penerima')} value={r.name} maxLength={60} onChange={(e) => change(i, { name: e.target.value })} required />
            <select className="form-control w-full text-xs" aria-label={t('Saluran')} value={r.channel} onChange={(e) => change(i, { channel: e.target.value as Recipient['channel'], to: '' })}>
              <option value="whatsapp">{t('WhatsApp')}</option>
              <option value="telegram">{t('Telegram')}</option>
            </select>
            <input className="form-control w-full text-xs" aria-label={t('Tujuan')} placeholder={r.channel === 'telegram' ? CHAT_ID_EXAMPLE : NUMBER_EXAMPLE} value={r.to} onChange={(e) => change(i, { to: e.target.value })} required />
            {r.channel === 'whatsapp' && groups.length > 0 && (
              <select className="form-control w-full text-xs" aria-label={t('Pilih grup WhatsApp')} value={groups.some((g) => g.id === r.to) ? r.to : ''} onChange={(e) => change(i, { to: e.target.value })}>
                <option value="">{t('Pilih grup WhatsApp')}</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            )}
          </div>
          <div className="flex gap-2 text-xs" style={{ flexWrap: 'wrap' }}>
            {KINDS.map(([kind, label]) => (
              <label key={kind} className="flex items-center gap-1">
                <input type="checkbox" checked={r.kinds.includes(kind)} onChange={(e) => change(i, { kinds: e.target.checked ? [...r.kinds, kind] : r.kinds.filter((k) => k !== kind) })} />{' '}{t(label)}
              </label>
            ))}
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={r.escalation} onChange={(e) => change(i, { escalation: e.target.checked })} />{' '}{t('Eskalasi')}
            </label>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !r.to} onClick={() => send('POST', { channel: r.channel, to: r.to }, 'Pesan uji terkirim.')}>{t('Kirim uji')}</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setList(list.filter((_, j) => j !== i))}>{t('Hapus')}</button>
          </div>
        </fieldset>
      ))}

      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setList([...list, { name: '', channel: 'whatsapp', to: '', kinds: ['chat', 'gangguan'], escalation: false }])}>{t('Tambah penerima')}</button>

      <div className="form-group">
        <label className="form-label block mb-1 font-semibold text-xs" htmlFor="escalate-minutes">{t('Eskalasi bila belum ditanggapi (menit)')}</label>
        <input id="escalate-minutes" type="number" min={0} max={1440} className="form-control w-full text-xs" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
        <p className="text-xxs text-muted mt-1">{t('0 = tanpa eskalasi. Dikirim ke penerima yang dicentang Eskalasi, atau ke nomor ISP bila tidak ada. Memerlukan cron network-ping.')}</p>
      </div>

      {message && <p className={`text-xs ${message.ok ? 'text-success' : 'text-danger'}`} role="status">{t(message.text)}</p>}
      <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{t('Simpan pemberitahuan')}</button>
    </form>
  );
}
