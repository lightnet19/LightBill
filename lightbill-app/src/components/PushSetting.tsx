'use client';

import { useEffect, useState } from 'react';
import { useLanguage } from '@/components/LanguageProvider';
import { disablePush, enablePush, pushState, type PushState } from '@/lib/push-client';
import { errorMessage } from '@/lib/errors';

/** "Tell me on this phone" — shown to every member of staff on the home page. */
export default function PushSetting() {
  const { t } = useLanguage();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { pushState().then(setState).catch(() => setState('off')); }, []);

  if (!state) return null;

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      if (state === 'on') { await disablePush(); setState('off'); }
      else setState(await enablePush());
    } catch (err) {
      setError(errorMessage(err) || 'Gagal menyimpan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', padding: '12px 16px', marginBottom: 16 }}>
      <span className="text-sm" style={{ flex: '1 1 200px' }}>
        {state === 'on' ? t('🔔 Notifikasi aktif di perangkat ini.')
          : state === 'denied' ? t('🔕 Notifikasi diblokir. Izinkan dari pengaturan situs di browser.')
          : state === 'unsupported' ? t('🔕 Browser ini belum mendukung notifikasi. Di iPhone, pasang dulu aplikasi ke Layar Utama.')
          : t('🔕 Aktifkan notifikasi agar chat dan tiket sampai walau aplikasi tertutup.')}
        {error && <span className="text-xs text-danger" role="alert" style={{ display: 'block' }}>{t(error)}</span>}
      </span>
      {(state === 'on' || state === 'off') && (
        <button type="button" className={`btn btn-sm ${state === 'on' ? 'btn-ghost' : 'btn-primary'}`} onClick={toggle} disabled={busy}>
          {state === 'on' ? t('Matikan') : t('Aktifkan notifikasi')}
        </button>
      )}
    </div>
  );
}
