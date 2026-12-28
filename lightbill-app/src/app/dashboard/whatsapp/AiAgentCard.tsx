'use client';

import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

export interface AiSettings {
  enabled: boolean;
  provider: string;
  model: string;
  hasApiKey: boolean;
  personaName: string;
  info: string;
  hourlyLimit: number;
  dailyLimit: number;
}

/** Settings of the WhatsApp AI agent (replaces the number-menu bot when on). */
export default function AiAgentCard({ ai, onSaved }: { ai: AiSettings | null; onSaved: () => void }) {
  const seeded = useRef(false);
  const [enabled, setEnabled] = useState(false);
  const [provider, setProvider] = useState('openai');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [personaName, setPersonaName] = useState('');
  const [info, setInfo] = useState('');
  const [hourlyLimit, setHourlyLimit] = useState(20);
  const [dailyLimit, setDailyLimit] = useState(1000);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Seed once; the page polls every few seconds and must not overwrite typing.
  useEffect(() => {
    if (!ai || seeded.current) return;
    seeded.current = true;
    setEnabled(ai.enabled);
    setProvider(ai.provider);
    setModel(ai.model);
    setPersonaName(ai.personaName);
    setInfo(ai.info);
    setHourlyLimit(ai.hourlyLimit);
    setDailyLimit(ai.dailyLimit);
  }, [ai]);

  if (!ai) return null; // only messaging managers receive these settings

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'save_ai_settings',
          // An empty key field keeps the saved key.
          ai: { enabled, provider, model, apiKey, personaName, info, hourlyLimit, dailyLimit },
        }),
      });
      const data = await res.json();
      setMessage({ ok: !!data.success, text: data.success ? 'Pengaturan agen AI disimpan.' : data.error || 'Gagal menyimpan.' });
      if (data.success) { setApiKey(''); onSaved(); }
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) || 'Kesalahan sistem.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: 640 }}>
      <form onSubmit={save} className="space-y-3">
        <div className="border-b pb-3">
          <span className="font-bold text-[12px]">Agen AI WhatsApp</span>
          <p className="text-[10px] text-subtle mt-1">
            Pelanggan bertanya dengan bahasa sehari-hari; agen menjawab dari data tagihan dan layanan mereka sendiri, mengirim tautan bayar, dan menyerahkan ke staf bila perlu. Bila nonaktif atau layanan AI gagal, bot menu angka yang menjawab.
          </p>
        </div>

        <div className="form-group flex items-center justify-between bg-dark p-2 rounded-[var(--radius-md)] border">
          <span className="font-bold text-[11px] text-foreground">Aktifkan agen AI</span>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        </div>

        <div className="grid gap-2" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-[11px]">Penyedia AI</label>
            <select value={provider} onChange={(e) => setProvider(e.target.value)} className="form-control w-full text-[11px]">
              <option value="openai">OpenAI</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-[11px]">Nama model</label>
            <input type="text" value={model} onChange={(e) => setModel(e.target.value)} placeholder="nama model dari penyedia" className="form-control w-full text-[11px]" maxLength={100} />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label block mb-1 font-semibold text-[11px]">API key {ai.hasApiKey && <span className="text-subtle">(tersimpan; kosongkan untuk tetap memakainya)</span>}</label>
          <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" placeholder={ai.hasApiKey ? '••••••••' : 'API key penyedia AI'} className="form-control w-full text-[11px]" />
        </div>

        <div className="form-group">
          <label className="form-label block mb-1 font-semibold text-[11px]">Nama asisten</label>
          <input type="text" value={personaName} onChange={(e) => setPersonaName(e.target.value)} placeholder="mis. Lia" className="form-control w-full text-[11px]" maxLength={40} />
          <p className="text-[10px] text-subtle mt-1">Asisten selalu mengaku sebagai asisten otomatis bila ditanya.</p>
        </div>

        <div className="form-group">
          <label className="form-label block mb-1 font-semibold text-[11px]">Info umum ISP yang boleh dijawab</label>
          <textarea value={info} onChange={(e) => setInfo(e.target.value)} rows={4} maxLength={2000} placeholder="Jam kantor, cara pasang baru, daftar paket, rekening resmi..." className="form-control w-full text-[11px]" />
        </div>

        <div className="grid gap-2" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-[11px]">Batas pesan per pelanggan per jam</label>
            <input type="number" min={1} max={200} value={hourlyLimit} onChange={(e) => setHourlyLimit(Number(e.target.value))} className="form-control w-full text-[11px]" />
          </div>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-[11px]">Batas pesan AI per hari (seluruh ISP)</label>
            <input type="number" min={10} max={100000} value={dailyLimit} onChange={(e) => setDailyLimit(Number(e.target.value))} className="form-control w-full text-[11px]" />
          </div>
        </div>

        {message && <p className={`text-[11px] ${message.ok ? 'text-success' : 'text-danger'}`}>{message.text}</p>}

        <button type="submit" className="btn btn-primary btn-sm w-full" disabled={saving}>
          {saving ? 'Menyimpan...' : 'Simpan Pengaturan Agen AI'}
        </button>
      </form>
    </div>
  );
}
