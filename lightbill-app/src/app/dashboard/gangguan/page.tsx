'use client';

import { useStoredUser } from '@/lib/use-stored-user';
import { Action, can } from '@/lib/permissions';
import { useLanguage } from '@/components/LanguageProvider';
import { zonedTime } from '@/lib/time';
import { ispZone, zoned } from '@/lib/isp-zone';
import { useEffect, useEffectEvent, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

type Scope = 'router' | 'odc' | 'odp';
interface Incident {
  id: string;
  scope: Scope;
  title: string;
  description: string | null;
  startedAt: string;
  estimatedEnd: string | null;
  resolvedAt: string | null;
  noticeAt: string | null;
  noticeCount: number;
  resolvedNoticeAt: string | null;
  resolvedNoticeCount: number;
  affected?: number;
  router: { name: string } | null;
  odc: { name: string } | null;
  odp: { name: string } | null;
}
interface Suggestion { scope: Scope; targetId: string; targetName: string; title: string; reason: string; affected: number }
type Targets = Record<Scope, { id: string; name: string }[]>;
type NoticeKind = 'start' | 'resolved';
interface NoticePreview {
  recipients: number; skippedNoPhone: number; skippedInactive: number;
  whatsappReady: boolean; max: number; tooMany: boolean; sample: string;
}
interface NoticeDraft { incident: Incident; kind: NoticeKind; preview: NoticePreview }

const SCOPE_LABEL: Record<Scope, string> = { router: 'Router', odc: 'ODC', odp: 'ODP' };
const where = (i: Incident) => `${SCOPE_LABEL[i.scope]} ${i.router?.name ?? i.odc?.name ?? i.odp?.name ?? ''}`.trim();
/** "YYYY-MM-DDTHH:mm" of an instant as the ISP's clock shows it, for a datetime field. */
const toIspInput = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat('sv-SE', zoned({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })).format(new Date(iso)).replace(' ', 'T') : '';
/** The instant of what staff typed, read on the ISP's clock; null if it is not a date. */
const fromIspInput = (value: string) => {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2})[:.](\d{2})$/.exec(value.trim());
  return m ? zonedTime(+m[1], +m[2], +m[3], [+m[4], +m[5]], ispZone()) : null;
};

export default function GangguanPage() {
  const { t, date } = useLanguage();
  const [active, setActive] = useState<Incident[]>([]);
  const [recent, setRecent] = useState<Incident[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [targets, setTargets] = useState<Targets>({ router: [], odc: [], odp: [] });
  // Who may only look (a technician) is not offered buttons the server refuses.
  const staff = useStoredUser();
  const [refused, setRefused] = useState(false);
  const canManage = !refused && !!staff && can(staff, Action.MANAGE_NETWORK);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<NoticeDraft | null>(null);

  const [scope, setScope] = useState<Scope>('odp');
  const [targetId, setTargetId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [estimatedEnd, setEstimatedEnd] = useState('');

  const fmt = (value: string | null) => (value ? date(value, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

  const load = async () => {
    try {
      const res = await apiFetch('/api/network/incidents');
      const data = await res.json();
      if (!data.success) { setMessage({ ok: false, text: t(data.error || 'Gagal memuat data gangguan.') }); return; }
      setActive(data.active);
      setRecent(data.recent);
      setSuggestions(data.suggestions);
      setTargets(data.targets);
      // A network without ODPs starts at the router.
      if (data.targets.odp.length === 0) setScope((s) => (s === 'odp' ? 'router' : s));
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) || 'Kesalahan sistem.' });
    }
  };
  const loadOnMount = useEffectEvent(() => load());
  useEffect(() => { Promise.resolve().then(loadOnMount); }, []);

  const send = async (body: Record<string, unknown>, okText: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch('/api/network/incidents', { method: 'POST', body: JSON.stringify(body) });
      const data = await res.json();
      if (res.status === 403) setRefused(true);
      setMessage({ ok: !!data.success, text: data.success ? t(okText) : t(data.error || 'Gagal menyimpan.') });
      if (data.success) await load();
      return !!data.success;
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) || 'Kesalahan sistem.' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await send(
      { action: 'create', scope, targetId, title, description, estimatedEnd: estimatedEnd ? fromIspInput(estimatedEnd)?.toISOString() ?? null : null },
      'Gangguan dicatat. Pelanggan yang bertanya lewat WhatsApp akan diberi tahu.',
    );
    if (ok) { setTitle(''); setDescription(''); setEstimatedEnd(''); setTargetId(''); }
  };

  /** Shows who would be told and the exact message; nothing is sent until staff confirm. */
  const openNotice = async (incident: Incident, kind: NoticeKind) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch('/api/network/incidents', { method: 'POST', body: JSON.stringify({ action: 'notice_preview', id: incident.id, kind }) });
      const data = await res.json();
      if (res.status === 403) setRefused(true);
      if (!data.success) { setMessage({ ok: false, text: t(data.error || 'Gagal menyiapkan pesan.') }); return; }
      setNotice({ incident, kind, preview: data });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) || 'Kesalahan sistem.' });
    } finally {
      setBusy(false);
    }
  };

  const confirmNotice = async () => {
    if (!notice) return;
    const ok = await send(
      { action: 'notice_send', id: notice.incident.id, kind: notice.kind },
      'Pesan masuk antrean dan dikirim bertahap supaya nomor WhatsApp aman.',
    );
    if (ok) setNotice(null);
  };

  const prefill = (s: Suggestion) => {
    setScope(s.scope);
    setTargetId(s.targetId);
    setTitle(s.title);
    setDescription(s.reason);
    document.getElementById('form-gangguan')?.scrollIntoView({ behavior: 'smooth' });
  };

  const setEnd = (i: Incident) => {
    const v = window.prompt(t('Perkiraan selesai (format: 2026-12-20 18:00). Kosongkan bila belum ada perkiraan.'), toIspInput(i.estimatedEnd).replace('T', ' '));
    if (v === null) return;
    const trimmed = v.trim();
    const d = trimmed ? fromIspInput(trimmed) : null;
    if (trimmed && !d) { setMessage({ ok: false, text: t('Format tanggal tidak dikenali.') }); return; }
    send({ action: 'update', id: i.id, estimatedEnd: d ? d.toISOString() : null }, 'Perkiraan selesai diperbarui.');
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">{t('Gangguan Jaringan')}</h1>
        <p className="text-xs text-muted mt-1">
          {t('Catat gangguan pada router, ODC, atau ODP. Pelanggan di bawahnya yang bertanya lewat WhatsApp diberi tahu bahwa ada gangguan beserta perkiraan selesai. Hanya gangguan yang Bapak/Ibu catat di sini yang dikabarkan; tidak ada yang dicatat otomatis.')}
        </p>
      </div>

      {message && <p className={`text-xs ${message.ok ? 'text-success' : 'text-danger'}`}>{t(message.text)}</p>}

      {suggestions.length > 0 && (
        <div className="card">
          <span className="font-bold text-sm">{t('Usulan dari pemantauan')}</span>
          <p className="text-[10px] text-muted mt-1">{t('Sistem mendeteksi tanda-tanda gangguan berikut. Periksa dulu, lalu catat bila memang benar.')}</p>
          <div className="space-y-2 mt-2">
            {suggestions.map((s) => (
              <div key={`${s.scope}-${s.targetId}`} className="flex items-center justify-between gap-2 border rounded-lg p-2">
                <div>
                  <p className="text-xs font-bold">{s.title}</p>
                  <p className="text-[10px] text-muted">{t('{reason} Terdampak sekitar {affected} pelanggan.', { reason: t(s.reason || ''), affected: s.affected })}</p>
                </div>
                {canManage && <button type="button" className="btn btn-ghost btn-sm" onClick={() => prefill(s)}>{t('Catat')}</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <span className="font-bold text-sm">{t('Gangguan aktif ({n})', { n: active.length })}</span>
        {active.length === 0 && <p className="text-xs text-muted mt-2">{t('Tidak ada gangguan yang tercatat.')}</p>}
        <div className="space-y-2 mt-2">
          {active.map((i) => (
            <div key={i.id} className="border rounded-lg p-2 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold">{i.title}</p>
                <span className="text-[10px] text-muted">{t('{i} · {affected} pelanggan', { i: where(i), affected: i.affected ?? 0 })}</span>
              </div>
              {i.description && <p className="text-[10px] text-muted">{i.description}</p>}
              <p className="text-[10px] text-muted">{t('Sejak {startedAt} · {selesai}', { startedAt: fmt(i.startedAt), selesai: i.estimatedEnd ? t('perkiraan selesai {estimatedEnd}', { estimatedEnd: fmt(i.estimatedEnd) }) : t('belum ada perkiraan selesai') })}
              </p>
              {i.noticeAt && <p className="text-[10px] text-muted">{t('Sudah dikabari ke {noticeCount} pelanggan pada {noticeAt}.', { noticeCount: i.noticeCount, noticeAt: fmt(i.noticeAt) })}</p>}
              {canManage && (
                <div className="flex gap-2 flex-wrap">
                  {!i.noticeAt && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => openNotice(i, 'start')}>{t('Kabari pelanggan')}</button>}
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEnd(i)}>{t('Ubah perkiraan')}</button>
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => window.confirm(t('Tandai selesai: {title}?', { title: i.title })) && send({ action: 'resolve', id: i.id }, 'Gangguan ditandai selesai.')}>{t('Tandai selesai')}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {notice && canManage && (
        <div className="card space-y-2" role="dialog" aria-label={t('Konfirmasi pesan gangguan')}>
          <span className="font-bold text-sm">
            {notice.kind === 'start' ? t('Kabari pelanggan tentang gangguan') : t('Kabari pelanggan bahwa layanan sudah pulih')}
          </span>
          <p className="text-xs">
            {notice.incident.title} · {where(notice.incident)}
          </p>
          <p className="text-xs">
            {t('Dikirim ke')}{' '}<b>{notice.preview.recipients}</b>{' '}{t('pelanggan aktif yang punya nomor WhatsApp')}
            {notice.preview.skippedInactive > 0 && t('; {skippedInactive} dilewati karena layanannya tidak aktif', { skippedInactive: notice.preview.skippedInactive })}
            {notice.preview.skippedNoPhone > 0 && t('; {skippedNoPhone} dilewati karena tidak punya nomor', { skippedNoPhone: notice.preview.skippedNoPhone })}.
          </p>
          <div>
            <p className="text-[10px] text-muted mb-1">{t('Contoh pesan (isi tetap, tidak bisa diubah; nama diganti per pelanggan):')}</p>
            <pre className="text-xs border rounded-lg p-2 whitespace-pre-wrap">{notice.preview.sample}</pre>
          </div>
          {!notice.preview.whatsappReady && <p className="text-xs text-danger">{t('WhatsApp belum terhubung. Hubungkan dulu di halaman WhatsApp.')}</p>}
          {notice.preview.tooMany && <p className="text-xs text-danger">{t('Penerima melebihi sisa kuota WhatsApp hari ini ({max} pesan). Persempit gangguan ke ODP yang terdampak saja.', { max: notice.preview.max })}</p>}
          <p className="text-[10px] text-muted">{t('Pesan dikirim bertahap dengan jeda acak, jadi butuh beberapa menit. Setiap jenis pesan hanya bisa dikirim sekali untuk satu gangguan.')}</p>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setNotice(null)}>{t('Batal')}</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy || !notice.preview.whatsappReady || notice.preview.tooMany || notice.preview.recipients === 0}
              onClick={confirmNotice}
            >
              {busy ? t('Mengirim...') : t('Kirim ke {recipients} pelanggan', { recipients: notice.preview.recipients })}
            </button>
          </div>
        </div>
      )}

      {canManage && (
        <form id="form-gangguan" onSubmit={submit} className="card space-y-3">
          <span className="font-bold text-sm">{t('Catat gangguan baru')}</span>
          <div className="grid gap-2" style={{ gridTemplateColumns: '1fr 2fr' }}>
            <div className="form-group">
              <label className="form-label block mb-1 font-semibold text-xs">{t('Tingkat')}</label>
              <select value={scope} onChange={(e) => { setScope(e.target.value as Scope); setTargetId(''); }} className="form-control w-full text-xs">
                {targets.odp.length > 0 && <option value="odp">{t('ODP')}</option>}
                {targets.odc.length > 0 && <option value="odc">{t('ODC')}</option>}
                <option value="router">{t('Router')}</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label block mb-1 font-semibold text-xs">{t('{scope} yang terdampak', { scope: SCOPE_LABEL[scope] })}</label>
              <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="form-control w-full text-xs" required>
                <option value="">{t('Pilih...')}</option>
                {targets[scope].map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">{t('Judul')}</label>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={t('mis. Kabel feeder putus')} className="form-control w-full text-xs" required />
          </div>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">{t('Keterangan (opsional)')}</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={500} className="form-control w-full text-xs" />
          </div>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">{t('Perkiraan selesai (opsional)')}</label>
            <input type="datetime-local" value={estimatedEnd} onChange={(e) => setEstimatedEnd(e.target.value)} className="form-control w-full text-xs" />
          </div>
          <button type="submit" className="btn btn-primary btn-sm w-full" disabled={busy || !targetId}>{busy ? t('Menyimpan...') : t('Catat Gangguan')}</button>
        </form>
      )}

      {recent.length > 0 && (
        <div className="card">
          <span className="font-bold text-sm">{t('Riwayat terakhir')}</span>
          <div className="space-y-1 mt-2">
            {recent.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-2">
                <p className="text-[10px] text-muted">
                  {t('{title} · {i} · {startedAt} sampai {resolvedAt}{pelanggan}{resolvedNoticeCount}', { title: i.title, i: where(i), startedAt: fmt(i.startedAt), resolvedAt: fmt(i.resolvedAt), pelanggan: i.noticeAt ? t(' · dikabari {noticeCount} pelanggan', { noticeCount: i.noticeCount }) : '', resolvedNoticeCount: i.resolvedNoticeAt ? t(', pulih dikabari {resolvedNoticeCount}', { resolvedNoticeCount: i.resolvedNoticeCount }) : '' })}
                </p>
                {canManage && i.noticeAt && !i.resolvedNoticeAt && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => openNotice(i, 'resolved')}>{t('Kabari sudah pulih')}</button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
