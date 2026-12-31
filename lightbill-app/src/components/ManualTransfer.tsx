'use client';
import { useLanguage } from '@/components/LanguageProvider';

/** How to pay an ISP that has no online payment. */
export default function ManualTransfer({ isp }: { isp: { name: string; phone: string | null; manualTransferInfo: string | null } }) {
  const { t } = useLanguage();
  return (
    <div className="note-panel text-xs text-muted space-y-1 mt-4">
      <p className="font-bold text-secondary">{t('Cara membayar')}</p>
      {isp.manualTransferInfo ? (
        <>
          <p>{t('🏠 Transfer ke rekening:')}</p>
          <p style={{ whiteSpace: 'pre-line' }}><strong>{isp.manualTransferInfo}</strong></p>
          <p>{t('Setelah transfer, unggah buktinya di Portal Pelanggan atau kirim ke admin lewat WhatsApp.')}</p>
        </>
      ) : (
        <p>{t('Tanyakan cara dan rekening pembayaran ke {isp}. Jangan transfer ke rekening yang tidak dikonfirmasi admin.', { isp: isp.name })}</p>
      )}
      {isp.phone && <p>WhatsApp: <strong>{isp.phone}</strong></p>}
    </div>
  );
}
