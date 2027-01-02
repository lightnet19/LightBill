'use client';

import { useLanguage } from '@/components/LanguageProvider';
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
  baseUrl: string;
  /** Replies the AI could not give in the last 24 hours (the menu bot answered). */
  failures: number;
  lastFailure: string;
}

const OFFICIAL_ADDRESS = 'https://api.openai.com/v1';

/** Settings of the WhatsApp AI agent (replaces the number-menu bot when on). */
export default function AiAgentCard({ ai, onSaved }: { ai: AiSettings | null; onSaved: () => void }) {
  const { t } = useLanguage();
  const seeded = useRef(false);
  const [enabled, setEnabled] = useState(false);
  const [provider, setProvider] = useState('openai');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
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
    setBaseUrl(ai.baseUrl);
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
          ai: { enabled, provider, model, apiKey, baseUrl, personaName, info, hourlyLimit, dailyLimit },
        }),
      });
      const data = await res.json();
      setMessage({ ok: !!data.success, text: data.success ? t('Pengaturan agen AI disimpan.') : t(data.error || 'Gagal menyimpan.') });
      if (data.success) { setApiKey(''); onSaved(); }
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) || t('Kesalahan sistem.') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: 640 }}>
      <form onSubmit={save} className="space-y-3">
        <div className="border-b pb-3">
          <span className="font-bold text-sm">{t('Agen AI WhatsApp')}</span>
          <p className="text-xxs text-muted mt-1">
            {t('Pelanggan bertanya dengan bahasa sehari-hari; agen menjawab dari data tagihan dan layanan mereka sendiri, mengirim tautan bayar, dan menyerahkan ke staf bila perlu. Bila nonaktif atau layanan AI gagal, bot menu angka yang menjawab.')}
          </p>
        </div>

        {ai.failures > 0 && (
          <p className="text-xs text-danger" role="alert">
            {t('AI gagal menjawab {count} pesan dalam 24 jam terakhir; bot menu yang membalas.', { count: ai.failures })}{' '}{t(ai.lastFailure)}
          </p>
        )}

        <div className="form-group flex items-center justify-between bg-dark p-2 rounded-lg border">
          <span className="font-bold text-xs text-foreground">{t('Aktifkan agen AI')}</span>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        </div>

        <div className="grid gap-2" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">{t('Penyedia AI')}</label>
            <select value={provider} onChange={(e) => setProvider(e.target.value)} className="form-control w-full text-xs">
              <option value="openai">{t('OpenAI')}</option>
              <option value="gemini">{t('Google Gemini')}</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">{t('Nama model')}</label>
            <input type="text" value={model} onChange={(e) => setModel(e.target.value)} placeholder={t('nama model dari penyedia')} className="form-control w-full text-xs" maxLength={100} />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label block mb-1 font-semibold text-xs">{t('API key')}{' '}{ai.hasApiKey && <span className="text-muted">{t('(tersimpan; kosongkan untuk tetap memakainya)')}</span>}</label>
          <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" placeholder={ai.hasApiKey ? '••••••••' : t('API key penyedia AI')} className="form-control w-full text-xs" />
        </div>

        {provider === 'openai' && (
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">{t('Alamat API (opsional)')}</label>
            <input type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={OFFICIAL_ADDRESS} className="form-control w-full text-xs" maxLength={300} />
            <p className="text-xxs text-muted mt-1">{t('Isi hanya bila memakai layanan lain yang kompatibel dengan OpenAI. Kosong berarti OpenAI resmi. Mengganti alamat berarti mengisi ulang API key.')}</p>
          </div>
        )}

        <div className="form-group">
          <label className="form-label block mb-1 font-semibold text-xs">{t('Nama asisten')}</label>
          <input type="text" value={personaName} onChange={(e) => setPersonaName(e.target.value)} placeholder={t('mis. Lia')} className="form-control w-full text-xs" maxLength={40} />
          <p className="text-xxs text-muted mt-1">{t('Asisten selalu mengaku sebagai asisten otomatis bila ditanya.')}</p>
        </div>

        <div className="form-group">
          <label className="form-label block mb-1 font-semibold text-xs">{t('Info umum ISP yang boleh dijawab')}</label>
          <textarea value={info} onChange={(e) => setInfo(e.target.value)} rows={4} maxLength={2000} placeholder={t('Jam kantor, cara pasang baru, daftar paket, rekening resmi...')} className="form-control w-full text-xs" />
        </div>

        <div className="grid gap-2" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">{t('Batas pesan per pelanggan per jam')}</label>
            <input type="number" min={1} max={200} value={hourlyLimit} onChange={(e) => setHourlyLimit(Number(e.target.value))} className="form-control w-full text-xs" />
          </div>
          <div className="form-group">
            <label className="form-label block mb-1 font-semibold text-xs">{t('Batas pesan AI per hari (seluruh ISP)')}</label>
            <input type="number" min={10} max={100000} value={dailyLimit} onChange={(e) => setDailyLimit(Number(e.target.value))} className="form-control w-full text-xs" />
          </div>
        </div>

        {message && <p className={`text-xs ${message.ok ? 'text-success' : 'text-danger'}`}>{t(message.text)}</p>}

        <button type="submit" className="btn btn-primary btn-sm w-full" disabled={saving}>
          {saving ? t('Menyimpan...') : t('Simpan Pengaturan Agen AI')}
        </button>
      </form>
    </div>
  );
}
