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
    <div className="card mt-16">
      <form onSubmit={save} className="space-y-12">
        <div className="border-b pb-12">
          <span className="font-bold text-sm">Agen AI WhatsApp</span>
          <p className="text-[10px] text-muted mt-4">
            Pelanggan bertanya dengan bahasa sehari-hari; agen menjawab dari data tagihan dan layanan mereka sendiri, mengirim tautan bayar, dan menyerahkan ke staf bila perlu. Bila nonaktif atau layanan AI gagal, bot menu angka yang menjawab.
          </p>
        </div>

        <div className="form-group flex items-center justify-between bg-dark p-8 rounded-lg border">
          <span className="font-bold text-xs text-slate-200">Aktifkan agen AI</span>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        </div>

        <div className="grid gap-8" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="form-group">
            <label className="form-label block mb-4 font-semibold text-xs">Penyedia AI</label>
            <select value={provider} onChange={(e) => setProvider(e.target.value)} className="form-control w-full text-xs">
              <option value="openai">OpenAI</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label block mb-4 font-semibold text-xs">Nama model</label>
            <input type="text" value={model} onChange={(e) => setModel(e.target.value)} placeholder="nama model dari penyedia" className="form-control w-full text-xs" maxLength={100} />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label block mb-4 font-semibold text-xs">API key {ai.hasApiKey && <span className="text-muted">(tersimpan; kosongkan untuk tetap memakainya)</span>}</label>
          <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" placeholder={ai.hasApiKey ? '••••••••' : 'API key penyedia AI'} className="form-control w-full text-xs" />
        </div>

        <div className="form-group">
          <label className="form-label block mb-4 font-semibold text-xs">Nama asisten</label>
          <input type="text" value={personaName} onChange={(e) => setPersonaName(e.target.value)} placeholder="mis. Lia" className="form-control w-full text-xs" maxLength={40} />
          <p className="text-[10px] text-muted mt-4">Asisten selalu mengaku sebagai asisten otomatis bila ditanya.</p>
        </div>

        <div className="form-group">
          <label className="form-label block mb-4 font-semibold text-xs">Info umum ISP yang boleh dijawab</label>
          <textarea value={info} onChange={(e) => setInfo(e.target.value)} rows={4} maxLength={2000} placeholder="Jam kantor, cara pasang baru, daftar paket, rekening resmi..." className="form-control w-full text-xs" />
        </div>

        <div className="grid gap-8" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="form-group">
            <label className="form-label block mb-4 font-semibold text-xs">Batas pesan per pelanggan per jam</label>
            <input type="number" min={1} max={200} value={hourlyLimit} onChange={(e) => setHourlyLimit(Number(e.target.value))} className="form-control w-full text-xs" />
          </div>
          <div className="form-group">
            <label className="form-label block mb-4 font-semibold text-xs">Batas pesan AI per hari (seluruh ISP)</label>
            <input type="number" min={10} max={100000} value={dailyLimit} onChange={(e) => setDailyLimit(Number(e.target.value))} className="form-control w-full text-xs" />
          </div>
        </div>

        {message && <p className={`text-xs ${message.ok ? 'text-success' : 'text-danger'}`}>{message.text}</p>}

        <button type="submit" className="btn btn-primary btn-sm w-full" disabled={saving}>
          {saving ? 'Menyimpan...' : 'Simpan Pengaturan Agen AI'}
        </button>
      </form>
    </div>
  );
}
