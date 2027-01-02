'use client';
import { useEffect, useState } from 'react';
import { useLanguage } from '@/components/LanguageProvider';

/** A ticket photo. With a token it is fetched first: an <img> cannot send one. */
export function TicketPhoto({ src, token }: { src: string; token?: string }) {
  const { t } = useLanguage();
  const [url, setUrl] = useState(token ? '' : src);
  useEffect(() => {
    if (!token) return;
    let made = '';
    let gone = false;
    fetch(src, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => { if (blob && !gone) { made = URL.createObjectURL(blob); setUrl(made); } })
      .catch(() => {});
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [src, token]);
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer">
      {/* eslint-disable-next-line @next/next/no-img-element -- private file, not optimisable */}
      <img src={url} alt={t('Foto tiket')} style={{ maxWidth: '100%', width: 240, borderRadius: 8, display: 'block' }} />
    </a>
  );
}

/** Opens the camera or gallery and hands over the chosen file. */
export function PhotoButton({ onPick, disabled }: { onPick: (file: File) => void; disabled?: boolean }) {
  const { t } = useLanguage();
  return (
    <label className={`btn btn-secondary btn-icon ${disabled ? 'opacity-50' : 'cursor-pointer'}`} title={t('Kirim foto')}>
      <span aria-hidden="true">📷</span>
      <input
        type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={t('Kirim foto')} disabled={disabled}
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onPick(file); }}
      />
    </label>
  );
}
