'use client';
import { useEffect, useState } from 'react';
import { useLanguage } from '@/components/LanguageProvider';
import { afterEffect } from '@/lib/after-effect';

const STATES = {
  online: { color: '#10b981', text: 'Internet tersambung' },
  offline: { color: '#ef4444', text: 'Internet terputus. Periksa listrik modem dan kabelnya.' },
  isolir: { color: '#f59e0b', text: 'Internet diisolir karena tagihan.' },
  paused: { color: '#94a3b8', text: 'Layanan sedang berhenti sementara.' },
  inactive: { color: '#94a3b8', text: 'Layanan tidak aktif.' },
  unknown: { color: '#94a3b8', text: 'Status sambungan belum bisa diperiksa.' },
} as const;

/** The customer's line at a glance, refreshed every minute. */
export default function LineStatus({ token }: { token: string }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState<{ state: keyof typeof STATES; incident: string | null } | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/client/connection', { headers: { Authorization: `Bearer ${token}` } });
        if (res.ok) setStatus(await res.json());
      } catch { /* keeps what is on screen */ }
    };
    const stop = afterEffect(load);
    const timer = setInterval(load, 60_000);
    return () => { stop?.(); clearInterval(timer); };
  }, [token]);

  if (!status) return null;
  const { color, text } = STATES[status.state];
  return (
    <div role="status" className="flex items-center gap-3 p-3 rounded-lg mt-3" style={{ border: `1px solid ${color}`, background: `${color}1f` }}>
      <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: '50%', background: color, flexShrink: 0 }} />
      <div className="text-sm font-semibold">
        {t(text)}
        {status.incident && <div className="text-xs text-muted">{t('Sedang ada gangguan di area Anda:')} {status.incident}</div>}
      </div>
    </div>
  );
}
