'use client';

import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { getToken } from '@/lib/api';

/**
 * Resolve an image URL that may require authentication. Protected API URLs
 * (e.g. /api/finance/receipts/...) are fetched with the staff token and
 * exposed as a blob URL; other URLs are returned unchanged.
 */
export function useAuthorizedImage(src: string | null | undefined): string | null {
  const isProtected = !!src && src.startsWith('/api/');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!src || !isProtected) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    const token = getToken();
    fetch(src, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (cancelled || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setBlobUrl(objectUrl);
      })
      .catch(() => { /* leave placeholder */ });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setBlobUrl(null);
    };
  }, [src, isProtected]);

  if (!src) return null;
  return isProtected ? blobUrl : src;
}

export default function AuthImage({ src, alt, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src?: string | null }) {
  const url = useAuthorizedImage(typeof src === 'string' ? src : null);
  if (!url) {
    return <span className="text-xs text-muted">Memuat gambar…</span>;
  }
  // eslint-disable-next-line @next/next/no-img-element -- blob URLs cannot use next/image
  return <img src={url} alt={alt} {...rest} />;
}
