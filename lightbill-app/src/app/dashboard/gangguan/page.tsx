'use client';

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
const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);
/** <input type="datetime-local"> value for an ISO date, in the browser's own zone. */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export default function GangguanPage() {
  const [active, setActive] = useState<Incident[]>([]);
  const [recent, setRecent] = useState<Incident[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [targets, setTargets] = useState<Targets>({ router: [], odc: [], odp: [] });
  const [canManage, setCanManage] = useState(true);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<NoticeDraft | null>(null);

  const [scope, setScope] = useState<Scope>('odp');
  const [targetId, setTargetId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [estimatedEnd, setEstimatedEnd] = useState('');

  const load = async () => {
    try {
      const res = await apiFetch('/api/network/incidents');
      const data = await res.json();
      if (!data.success) { setMessage({ ok: false, text: data.error || 'Gagal memuat data gangguan.' }); return; }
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
      if (res.status === 403) setCanManage(false);
      setMessage({ ok: !!data.success, text: data.success ? okText : data.error || 'Gagal menyimpan.' });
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
      { action: 'create', scope, targetId, title, description, estimatedEnd: estimatedEnd ? new Date(estimatedEnd).toISOString() : null },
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
      if (res.status === 403) setCanManage(false);
      if (!data.success) { setMessage({ ok: false, text: data.error || 'Gagal menyiapkan pesan.' }); return; }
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
    const v = window.prompt('Perkiraan selesai (format: 2026-12-20 18:00). Kosongkan bila belum ada perkiraan.', toLocalInput(i.estimatedEnd).replace('T', ' '));
    if (v === null) return;
    const trimmed = v.trim();
    const d = trimmed ? new Date(trimmed.replace(' ', 'T')) : null;
    if (d && Number.isNaN(d.getTime())) { setMessage({ ok: false, text: 'Format tanggal tidak dikenali.' }); return; }
    send({ action: 'update', id: i.id, estimatedEnd: d ? d.toISOString() : null }, 'Perkiraan selesai diperbarui.');
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Gangguan Jaringan</h1>
        <p className="text-xs text-muted mt-1">
          Catat gangguan pada router, ODC, atau ODP. Pelanggan di bawahnya yang bertanya lewat WhatsApp diberi tahu bahwa ada gangguan beserta perkiraan selesai. Hanya gangguan yang Bapak/Ibu catat di sini yang dikabarkan; tidak ada yang dicatat otomatis.
        </p>
      </div>

      {message && <p className={`text-xs ${message.ok ? 'text-success' : 'text-danger'}`}>{message.text}</p>}

      {suggestions.length > 0 && (
        <div className="card">
          <span className="font-bold text-sm">Usulan dari pemantauan</span>
          <p className="text-[10px] text-muted mt-1">Sistem mendeteksi tanda-tanda gangguan berikut. Periksa dulu, lalu catat bila memang benar.</p>
          <div className="space-y-2 mt-2">
            {suggestions.map((s) => (
              <div key={`${s.scope}-${s.targetId}`} className="flex items-center justify-between gap-2 border rounded-lg p-2">
                <div>
                  <p className="text-xs font-bold">{s.title}</p>
                  <p className="text-[10px] text-muted">{s.reason} Terdampak sekitar {s.affected} pelanggan.</p>
                </div>
                {canManage && <button type="button" className="btn btn-ghost btn-sm" onClick={() => prefill(s)}>Catat</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <span className="font-bold text-sm">Gangguan aktif ({active.length})</span>
        {active.length === 0 && <p className="text-xs text-muted mt-2">Tidak ada gangguan yang tercatat.</p>}
        <div className="space-y-2 mt-2">
          {active.map((i) => (
            <div key={i.id} className="border rounded-lg p-2 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold">{i.title}</p>
                <span className="text-[10px] text-muted">{where(i)} · {i.affected ?? 0} pelanggan</span>
              </div>
              {i.description && <p className="text-[10px] text-muted">{i.description}</p>}
              <p className="text-[10px] text-muted">
                Sejak {fmt(i.startedAt)} · {i.estimatedEnd ? `perkiraan selesai ${fmt(i.estimatedEnd)}` : 'belum ada perkiraan selesai'}
              </p>
              {i.noticeAt && <p className="text-[10px] text-muted">Sudah dikabari ke {i.noticeCount} pelanggan pada {fmt(i.noticeAt)}.</p>}
              {canManage && (
                <div className="flex gap-2 flex-wrap">
                  {!i.noticeAt && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => openNotice(i, 'start')}>Kabari pelanggan</button>}
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEnd(i)}>Ubah perkiraan</button>
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => window.confirm(`Tandai selesai: ${i.title}?`) && send({ action: 'resolve', id: i.id }, 'Gangguan ditandai selesai.')}>Tandai selesai</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {notice && canManage && (
        <div className="card space-y-2" role="dialog" aria-label="Konfirmasi pesan gangguan">
          <span className="font-bold text-sm">
            {notice.kind === 'start' ? 'Kabari pelanggan tentang gangguan' : 'Kabari pelanggan bahwa layanan sudah pulih'}
          </span>
          <p className="text-xs">
            {notice.incident.title} · {where(notice.incident)}
          </p>
          <p className="text-xs">
            Dikirim ke <b>{notice.preview.recipients}</b> pelanggan aktif yang punya nomor WhatsApp
            {notice.preview.skippedInactive > 0 && `; ${notice.preview.skippedInactive} dilewati karena layanannya tidak aktif`}
            {notice.preview.skippedNoPhone > 0 && `; ${notice.preview.skippedNoPhone} dilewati karena tidak punya nomor`}.
          </p>
          <div>
            <p className="text-[10px] text-muted mb-1">Contoh pesan (isi tetap, tidak bisa diubah; nama diganti per pelanggan):</p>
            <pre className="text-xs border rounded-lg p-2 whitespace-pre-wrap">{notice.preview.sample}</pre>
          </div>
          {!notice.preview.whatsappReady && <p className="text-xs text-danger">WhatsApp belum terhubung. Hubungkan dulu di halaman WhatsApp.</p>}
          {notice.preview.tooMany && <p className="text-xs text-danger">Penerima melebihi sisa kuota WhatsApp hari ini ({notice.preview.max} pesan). Persempit gangguan ke ODP yang terdampak saja.</p>}
          <p className="text-[10px] text-muted">Pesan dikirim bertahap dengan jeda acak, jadi butuh beberapa menit. Setiap jenis pesan hanya bisa dikirim sekali untuk satu gangguan.</p>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setNotice(null)}>Batal</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy || !notice.preview.whatsappReady || notice.preview.tooMany || notice.preview.recipients === 0}
              onClick={confirmNotice}
            >
              {busy ? 'Mengirim...' : `Kirim ke ${notice.preview.recipients} pelanggan`}
            </button>
          </div>
        </div>
      )}

      {canManage && (
        <form id="form-gangguan" onSubmit={submit} className="card space-y-3">
          <span className="font-bold text-sm">Catat gangguan baru</span>
          <div className="grid gap-2" style={{ gridTemplateColumns: '1fr 2fr' }}>
            <div className="form-group">
              <label className="form-label block mb-1 font-semibold text-xs">Tingkat</label>
              <select value={scope} onChange={(e) => { setScope(e.target.value as Scope); setTargetId(''); }} className="form-control w-full text-xs">
                {targets.odp.length > 0 && <option value="odp">ODP</option>}
                {targets.odc.length > 0 && <option value="odc">ODC</option>}
                <option value="router">Router</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label block mb-1 font-semibold text-xs">{SCOPE_LABEL[scope]} yang terdampak</label>
              <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="form-control w-full text-xs" required>
                <option value="">Pilih...</option>
                {targets[scope].map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">Judul</label>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="mis. Kabel feeder putus" className="form-control w-full text-xs" required />
          </div>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">Keterangan (opsional)</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={500} className="form-control w-full text-xs" />
          </div>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">Perkiraan selesai (opsional)</label>
            <input type="datetime-local" value={estimatedEnd} onChange={(e) => setEstimatedEnd(e.target.value)} className="form-control w-full text-xs" />
          </div>
          <button type="submit" className="btn btn-primary btn-sm w-full" disabled={busy || !targetId}>{busy ? 'Menyimpan...' : 'Catat Gangguan'}</button>
        </form>
      )}

      {recent.length > 0 && (
        <div className="card">
          <span className="font-bold text-sm">Riwayat terakhir</span>
          <div className="space-y-1 mt-2">
            {recent.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-2">
                <p className="text-[10px] text-muted">
                  {i.title} · {where(i)} · {fmt(i.startedAt)} sampai {fmt(i.resolvedAt)}
                  {i.noticeAt && ` · dikabari ${i.noticeCount} pelanggan`}
                  {i.resolvedNoticeAt && `, pulih dikabari ${i.resolvedNoticeCount}`}
                </p>
                {canManage && i.noticeAt && !i.resolvedNoticeAt && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => openNotice(i, 'resolved')}>Kabari sudah pulih</button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
